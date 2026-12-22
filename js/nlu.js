/* 自然语言解析引擎
 * 1) 意图识别：关键词加权打分 → 问题类别 → 选择智能体
 * 2) 参数抽取：别名 + 数值 + 单位 的模式匹配
 */
(function (global) {
  'use strict';

  const { AGENTS, ORDER, isShared } = global.PipelineAgents;

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function isAscii(s) {
    return /^[\x00-\x7F]+$/.test(s);
  }

  // 别名 → 正则片段。纯 ASCII 别名加前后边界，避免误命中（后边界允许数字，便于 "pH5.2" 这类写法）
  function aliasPattern(alias) {
    const esc = escapeRe(alias);
    return isAscii(alias) ? '(?<![A-Za-z0-9])' + esc + '(?![A-Za-z])' : esc;
  }

  // 文本规范化：全角 → 半角，统一常见写法
  function normalize(text) {
    return String(text)
      .replace(/[！-～]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
      })
      .replace(/　/g, ' ')
      .replace(/，/g, ',')
      .replace(/、/g, ',')
      .replace(/；/g, ',')
      .replace(/：/g, ':');
  }

  /* ---------------- 意图识别 ---------------- */
  function classify(rawText, contextAgentId, lockContext) {
    const text = normalize(rawText).toLowerCase();
    const scores = [];
    const evidence = {};
    const strongHits = {};

    ORDER.forEach(function (id) {
      const agent = AGENTS[id];
      let score = 0;
      let strong = 0;
      const hits = [];
      const kw = agent.keywords;

      kw.strong.forEach(function (k) {
        if (text.indexOf(k.toLowerCase()) !== -1) { score += 6; strong++; hits.push({ k: k, w: 6, t: '强特征' }); }
      });
      kw.medium.forEach(function (k) {
        if (text.indexOf(k.toLowerCase()) !== -1) { score += 3; hits.push({ k: k, w: 3, t: '领域特征' }); }
      });
      kw.weak.forEach(function (k) {
        if (text.indexOf(k.toLowerCase()) !== -1) { score += 1; hits.push({ k: k, w: 1, t: '弱特征' }); }
      });

      // 参数名命中：独有参数权重高，共享参数权重低
      agent.params.forEach(function (p) {
        const aliases = p.aliases.slice().sort(function (a, b) { return b.length - a.length; });
        for (let i = 0; i < aliases.length; i++) {
          if (text.indexOf(aliases[i].toLowerCase()) !== -1) {
            const w = isShared(p.key) ? 1 : 2.5;
            score += w;
            hits.push({ k: p.name + '（参数）', w: w, t: isShared(p.key) ? '共享参数' : '专有参数' });
            break;
          }
        }
      });

      // 上下文延续：当前已选智能体时小幅加分
      if (contextAgentId && contextAgentId === id) { score += 1.5; hits.push({ k: '上下文延续', w: 1.5, t: '上下文' }); }

      evidence[id] = hits;
      strongHits[id] = strong;
      scores.push({ id: id, score: Math.round(score * 10) / 10 });
    });

    scores.sort(function (a, b) { return b.score - a.score; });
    let best = scores[0];
    let second = scores[1];
    let keptContext = false;
    let forced = false;

    // 上下文延续：若没有其他智能体命中强特征词，则沿用当前智能体（用于追问补参、改参）
    // lockContext：当前会话已填写参数时，仅在出现强特征词或明确切换指令时才允许切换，避免误切丢失参数
    const switchIntent = /切换到|换成|改用|换个智能体|换一个|改查|换成用/.test(text);
    const anyStrong = ORDER.some(function (id) { return strongHits[id] > 0; });
    if (contextAgentId && lockContext && !anyStrong && !switchIntent) {
      best = scores.filter(function (x) { return x.id === contextAgentId; })[0];
      second = scores.filter(function (x) { return x.id !== contextAgentId; })[0];
      keptContext = true;
      forced = true;
    } else if (contextAgentId) {
      const ctx = scores.filter(function (x) { return x.id === contextAgentId; })[0];
      if (ctx && strongHits[best.id] === 0 && ctx.score >= best.score - 3) {
        if (best.id !== contextAgentId) {
          second = scores.filter(function (x) { return x.id !== contextAgentId; })[0];
        }
        best = ctx;
        keptContext = true;
      }
    }

    let confidence = 0;
    if (forced) {
      confidence = 0.78;
    } else if (best.score < 2.5) {
      confidence = 0;
    } else if (second.score === 0) {
      confidence = 0.97;
    } else {
      confidence = 0.55 + 0.42 * (best.score - second.score) / (best.score + second.score);
    }
    if (keptContext) confidence = Math.min(confidence, 0.82);
    confidence = Math.max(0, Math.min(0.98, Math.round(confidence * 100) / 100));

    return {
      agentId: (forced || best.score >= 2.5) ? best.id : null,
      confidence: confidence,
      scores: scores,
      evidence: evidence[best.id] || [],
      keptContext: keptContext,
      ambiguous: best.score >= 2.5 && second.score > 0 && (best.score - second.score) < 2.5 && !keptContext
    };
  }

  /* ---------------- 参数抽取 ---------------- */
  const NUM = '(-?\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?)';
  const LINK = '\\s*(?:调整为|调整成|修改为|修改成|改成|改为|调成|调为|提高到|降低到|升到|降到|变为|变成|等于|设为|取|为|是|=|:|约|大概|大约)?\\s*';

  function enumTokens(p) {
    const tokens = [];
    p.options.forEach(function (o) {
      if (typeof o === 'string') {
        tokens.push({ token: o, value: o });
      } else {
        (o.syn || [o.value]).forEach(function (s) { tokens.push({ token: s, value: o.value }); });
      }
    });
    // 长 token 优先，避免 'X70' 被 'X7' 抢先
    tokens.sort(function (a, b) { return b.token.length - a.token.length; });
    return tokens;
  }

  function extractParams(rawText, agentId) {
    const agent = AGENTS[agentId];
    const text = normalize(rawText);
    const lower = text.toLowerCase();
    const candidates = [];
    const warnings = [];

    agent.params.forEach(function (p) {
      const aliases = p.aliases.slice().sort(function (a, b) { return b.length - a.length; });
      const aRe = aliases.map(function (a) {
        // 下标写法归一：CO₂ / CO2 都能命中
        return aliasPattern(a.toLowerCase());
      }).join('|');

      if (p.type === 'enum') {
        const tokens = enumTokens(p);
        const tRe = tokens.map(function (t) { return escapeRe(t.token); }).join('|');
        const re = new RegExp('(' + aRe + ')' + LINK + '(' + tRe + ')', 'gi');
        let m;
        while ((m = re.exec(lower)) !== null) {
          const tok = m[2];
          const hit = tokens.filter(function (t) { return t.token.toLowerCase() === tok.toLowerCase(); })[0];
          candidates.push({
            key: p.key, start: m.index, end: m.index + m[0].length,
            value: hit ? hit.value : tok, matched: m[1], raw: m[0]
          });
        }
      } else {
        const uRe = (p.unitAliases && p.unitAliases.length)
          ? '\\s*(' + p.unitAliases.map(escapeRe).join('|') + ')?'
          : '';
        const re = new RegExp('(' + aRe + ')' + LINK + NUM + uRe, 'gi');
        let m;
        while ((m = re.exec(lower)) !== null) {
          const value = parseFloat(m[2]);
          let unit = m[3] || '';
          let unitOk = true;
          // 数值后紧跟了单位但不在允许列表 → 记为单位存疑
          const after = lower.slice(m.index + m[0].length);
          const trailing = /^([a-zA-ZΩμ%°][a-zA-Z0-9Ωμ/·^²√.]*)/.exec(after);
          if (!unit && trailing) {
            unitOk = false;
            unit = trailing[1];
          }
          candidates.push({
            key: p.key, start: m.index, end: m.index + m[0].length,
            value: value, matched: m[1], raw: m[0], unit: unit, unitOk: unitOk
          });
        }
      }
    });

    // 贪心占用：按起点升序、长度降序，重叠者丢弃
    candidates.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return (b.end - b.start) - (a.end - a.start);
    });
    const accepted = [];
    candidates.forEach(function (c) {
      const overlap = accepted.some(function (a) { return c.start < a.end && a.start < c.end; });
      if (!overlap) accepted.push(c);
    });

    const values = {};
    const details = [];
    accepted.forEach(function (c) {
      if (values[c.key] !== undefined) return; // 同参数多次命中取首次
      const p = agent.params.filter(function (x) { return x.key === c.key; })[0];
      const item = { key: c.key, name: p.name, value: c.value, matched: c.matched, raw: c.raw };
      if (c.unitOk === false) {
        item.unitWarning = '单位「' + c.unit + '」与标准单位 ' + p.unit + ' 不一致，请确认';
        warnings.push(p.name + '：识别到单位「' + c.unit + '」，标准单位为 ' + p.unit);
      }
      if (p.type === 'number') {
        const v = c.value;
        if (v < p.range[0] || v > p.range[1]) {
          item.outOfRange = true;
          warnings.push(p.name + ' = ' + v + ' ' + p.unit + ' 超出模型训练范围 [' + p.range[0] + ', ' + p.range[1] + ']');
        }
      }
      values[c.key] = item;
      details.push(item);
    });

    return { values: values, details: details, warnings: warnings };
  }

  /* ---------------- 校验 ---------------- */
  function validate(agentId, values) {
    const agent = AGENTS[agentId];
    const missing = [];
    const outOfRange = [];
    const badType = [];
    let filled = 0;

    agent.params.forEach(function (p) {
      const item = values[p.key];
      const raw = item ? item.value : '';
      if (raw === '' || raw === null || raw === undefined) {
        missing.push(p);
        return;
      }
      if (p.type === 'number') {
        const v = typeof raw === 'number' ? raw : parseFloat(raw);
        if (isNaN(v)) { badType.push({ param: p, msg: '不是有效数值' }); return; }
        if (v < p.range[0] || v > p.range[1]) {
          outOfRange.push({ param: p, value: v, msg: '超出 [' + p.range[0] + ', ' + p.range[1] + '] ' + p.unit });
          return;
        }
      } else {
        const ok = p.options.some(function (o) {
          return (typeof o === 'string' ? o : o.value) === raw;
        });
        if (!ok) { badType.push({ param: p, msg: '不在可选范围内' }); return; }
      }
      filled++;
    });

    return {
      filled: filled,
      total: agent.params.length,
      missing: missing,
      outOfRange: outOfRange,
      badType: badType,
      ok: missing.length === 0 && outOfRange.length === 0 && badType.length === 0
    };
  }

  /* ---------------- 重新计算意图 ---------------- */
  function detectRecalcIntent(text) {
    return /重新计算|重新算|重算|再算一次|再算一遍|算一下|开始计算|可以算了|计算吧/.test(text);
  }

  global.PipelineNLU = {
    normalize: normalize,
    classify: classify,
    extractParams: extractParams,
    validate: validate,
    detectRecalcIntent: detectRecalcIntent
  };
})(window);
