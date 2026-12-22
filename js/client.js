/* 应用端 API 客户端：把模型侧原始 step/done 映射为原型展示（复用 agents.js / models.js 元数据） */
(function (global) {
  'use strict';

  const AGENTS = global.PipelineAgents.AGENTS;
  const MODELS = global.PipelineModels;
  const SSE = global.PipelineSSE;
  const auth = global.PipelineAuth;

  const CHAT_STEP_NAMES = [
    '意图识别 · 解析问题类别',
    '智能体路由 · 选择智能体',
    '参数抽取 · 从提问中提取参数',
    '参数校验 · 完整性与取值范围',
    '模型推理 · 调用预测模型',
    '结果生成 · 输出预测结论'
  ];
  const RECALC_STEP_NAMES = [
    '参数变更 · 对比上次计算',
    '参数校验 · 完整性与取值范围',
    '模型推理 · 调用预测模型',
    '结果生成 · 输出预测结论'
  ];

  const CHAT_PATH = '/api/v1/chat/stream';
  const RECALC_PATH = '/api/v1/recalculate/stream';

  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(v, digits) {
    if (typeof v !== 'number' || isNaN(v)) return String(v);
    if (Math.abs(v) >= 1e7 || (Math.abs(v) < 1e-4 && v !== 0)) return v.toExponential(2);
    return v.toFixed(digits === undefined ? 3 : digits);
  }
  function tag(text, cls) {
    return '<span class="tag' + (cls ? ' ' + cls : '') + '">' + esc(text) + '</span>';
  }
  function elapsedText(ms) {
    if (typeof ms !== 'number' || ms <= 0) return '';
    return ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms) + ' ms';
  }
  function paramMeta(agentId, key) {
    const a = AGENTS[agentId];
    if (!a) return { name: key, unit: '—' };
    const p = a.params.filter(function (x) { return x.key === key; })[0];
    return p ? { name: p.name, unit: p.unit } : { name: key, unit: '—' };
  }
  function agentName(id) {
    return AGENTS[id] ? AGENTS[id].name : (id || '—');
  }
  function agentShort(id) {
    return AGENTS[id] ? AGENTS[id].short : (id || '—');
  }
  function validationDetail(payload, agentId) {
    const p = payload || {};
    const parts = [];
    parts.push('已填 <b>' + (p.filled || 0) + '</b> / ' + (p.total || 0));
    if (p.missing && p.missing.length) {
      parts.push('缺失 <b>' + p.missing.length + '</b> 项：' + p.missing.slice(0, 10).map(function (k) {
        return tag(paramMeta(agentId, k).name, 'miss');
      }).join('') + (p.missing.length > 10 ? ' 等' : ''));
    }
    if (p.outOfRange && p.outOfRange.length) {
      parts.push('越界 <b>' + p.outOfRange.length + '</b> 项：' + p.outOfRange.map(function (x) {
        return tag(paramMeta(agentId, x.key).name + ' ' + x.value, 'bad');
      }).join(''));
    }
    if (p.badType && p.badType.length) {
      parts.push('格式错误 <b>' + p.badType.length + '</b> 项：' + p.badType.map(function (x) {
        return tag(paramMeta(agentId, x.key).name + ' ' + x.value, 'bad');
      }).join(''));
    }
    if (p.warnings && p.warnings.length) {
      parts.push('<span class="tag bad">' + esc(p.warnings[0]) + '</span>');
    }
    return parts.join('<br>');
  }
  function resultDetail(agentId, payload) {
    const meta = MODELS.OUTPUT_META[agentId] || {};
    return (payload.outputs || []).map(function (o) {
      const m = meta[o.key] || { name: o.key, unit: '—' };
      return tag(m.name + ' = ' + fmt(o.value, m.digits) + (m.unit !== '—' ? ' ' + m.unit : ''), 'hit');
    }).join('');
  }

  function stepDetail(kind, index, step, agentId) {
    const p = step.payload || {};
    let html = '';
    if (kind === 'chat') {
      if (index === 0) {
        const conf = typeof p.confidence === 'number' ? Math.round(p.confidence * 100) + '%' : '—';
        const ev = (p.evidence || []).slice(0, 8).map(function (e) {
          return tag(e.text + ' +' + e.weight, 'hit');
        }).join('');
        html = '问题类别：<span class="tag agent">' + esc(p.category || '未识别') + '</span> 置信度 <b>' +
          conf + '</b>' + (ev ? '<br>' + ev : '');
      } else if (index === 1) {
        const scores = (p.scores || []).map(function (x) {
          return tag(agentShort(x.agentId) + ' ' + x.score, x.agentId === p.agentId ? 'agent' : '');
        }).join('');
        html = '选中 <span class="tag agent">' + esc(agentName(p.agentId)) + '</span>' +
          (p.switched ? '（已切换智能体）' : '') +
          (p.keptContext ? '（沿用当前智能体）' : '') +
          (p.ambiguous ? '　<b>提示：候选得分接近，建议确认</b>' : '') +
          (scores ? '<br>候选得分：' + scores : '');
      } else if (index === 2) {
        const a = AGENTS[agentId];
        const hits = (p.extracted || []).map(function (x) {
          const pm = paramMeta(agentId, x.key);
          return tag(pm.name + ' = ' + x.value + (pm.unit !== '—' ? ' ' + pm.unit : ''), 'hit');
        }).join('');
        const total = (a && a.params.length) || (p.extracted || []).length;
        html = '抽取到 <b>' + (p.extracted || []).length + '</b> / ' + total + ' 项参数' +
          ((p.warnings && p.warnings.length) ? '<br><span class="tag bad">' + esc(p.warnings[0]) + '</span>' : '') +
          (hits ? '<br>' + hits : '');
      } else if (index === 3) {
        html = validationDetail(p, agentId);
      } else if (index === 4) {
        const a = AGENTS[agentId];
        html = '模型推理完成' + (a ? '（' + esc(a.modelName) + '，' + a.io + '）' : '');
      } else if (index === 5) {
        html = resultDetail(agentId, p);
      }
    } else {
      if (index === 0) {
        html = p.first
          ? '首次按卡片参数计算，共 <b>' + (p.total || 0) + '</b> 项参数'
          : ((p.changedCount ? '与上次计算相比修改了 <b>' + p.changedCount + '</b> 项参数' : '与上次计算相比参数没有变化') +
            '（共 ' + (p.total || 0) + ' 项）');
      } else if (index === 1) {
        html = validationDetail(p, agentId);
      } else if (index === 2) {
        const a = AGENTS[agentId];
        html = '模型推理完成' + (a ? '（' + esc(a.modelName) + '，' + a.io + '）' : '');
      } else if (index === 3) {
        html = resultDetail(agentId, p);
      }
    }
    if (step.status === 'fail') {
      const err = step.error || p.error || '步骤执行失败';
      html = '<span class="tag bad">' + esc(err) + '</span>' + (html ? '<br>' + html : '');
    }
    return html;
  }

  function toStepUI(kind, rawStep, agentId) {
    const names = kind === 'chat' ? CHAT_STEP_NAMES : RECALC_STEP_NAMES;
    const index = rawStep.index;
    const status = rawStep.status || 'done';
    const emptyPayload = !rawStep.payload || !Object.keys(rawStep.payload).length;
    return {
      name: names[index] || ('步骤 ' + index),
      status: status,
      time: elapsedText(rawStep.elapsedMs),
      detail: status === 'running' ? ''
        : (status === 'skip' && emptyPayload ? '前置步骤未完成' : stepDetail(kind, index, rawStep, agentId))
    };
  }

  function sessionSnapshot(s) {
    return {
      id: s.id,
      agentId: s.agentId,
      values: s.values || {},
      confidence: s.confidence || 0,
      computed: s.computed || null
    };
  }

  async function chat(message, session, onStep, onDone, onError) {
    return SSE.streamSSE(CHAT_PATH, { message: message, session: sessionSnapshot(session) }, {
      onStep: onStep,
      onDone: onDone,
      onIncomplete: function () {
        if (onError) onError(new Error('SSE 流意外结束，未收到 done 事件'));
      }
    }).catch(function (e) { if (onError) onError(e); });
  }

  async function recalculate(session, onStep, onDone, onError) {
    return SSE.streamSSE(RECALC_PATH, { session: sessionSnapshot(session) }, {
      onStep: onStep,
      onDone: onDone,
      onIncomplete: function () {
        if (onError) onError(new Error('SSE 流意外结束，未收到 done 事件'));
      }
    }).catch(function (e) { if (onError) onError(e); });
  }

  global.PipelineClient = {
    CHAT_STEP_NAMES: CHAT_STEP_NAMES,
    RECALC_STEP_NAMES: RECALC_STEP_NAMES,
    toStepUI: toStepUI,
    sessionSnapshot: sessionSnapshot,
    chat: chat,
    recalculate: recalculate,
    resultView: function (agentId, payload) { return MODELS.resultView(agentId, payload); },
    validationDetail: validationDetail
  };
})(window);
