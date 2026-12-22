/* 主应用：对话流程 · 处理步骤 · 参数卡片 · 重新计算 */
(function () {
  'use strict';

  const { AGENTS, ORDER } = window.PipelineAgents;
  const NLU = window.PipelineNLU;
  const Models = window.PipelineModels;

  /* ---------------- 工具 ---------------- */
  const $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function uid() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function fmt(v, digits) {
    if (typeof v !== 'number' || isNaN(v)) return String(v);
    if (Math.abs(v) >= 1e7 || (Math.abs(v) < 1e-4 && v !== 0)) return v.toExponential(2);
    return v.toFixed(digits === undefined ? 3 : digits);
  }

  const CATEGORY = {
    internal_corrosion: '内腐蚀速率预测',
    external_corrosion: '外腐蚀速率预测',
    hydrogen_fracture: '输氢管道断裂驱动力预测',
    weld_fracture: '焊接接头断裂韧性预测'
  };

  const ICONS = {
    droplet: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.7 6.4 9.3a8 8 0 1 0 11.2 0z"/></svg>',
    layers: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg>',
    zap: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
    flame: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12l5 5L20 6"/></svg>',
    alert: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 6v8M12 18v.5"/></svg>',
    x: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    minus: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 12h12"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 4v5h-5"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'
  };

  /* ---------------- 状态 ---------------- */
  const state = { sessions: [], currentId: null, busy: false };

  function newSession() {
    const s = {
      id: uid(), title: '新对话', messages: [], renderedHtml: null,
      agentId: null, values: {}, computed: null, result: null, confidence: 0
    };
    state.sessions.unshift(s);
    state.currentId = s.id;
    return s;
  }
  function cur() {
    return state.sessions.filter(function (s) { return s.id === state.currentId; })[0];
  }

  // 切换会话前保存当前对话区内容
  function snapshot() {
    const s = cur();
    if (s) s.renderedHtml = msgEl().innerHTML;
  }
  function restoreSession() {
    const s = cur();
    msgEl().innerHTML = '';
    if (s && s.renderedHtml) msgEl().innerHTML = s.renderedHtml;
    else renderWelcome();
  }

  /* ---------------- 侧边栏 ---------------- */
  function renderSidebar() {
    const list = $('sessionList');
    list.innerHTML = state.sessions.map(function (s) {
      return '<div class="session-item' + (s.id === state.currentId ? ' active' : '') + '" data-sid="' + s.id + '">' +
        '<span class="session-dot"></span><span>' + esc(s.title) + '</span></div>';
    }).join('');

    const s = cur();
    $('agentList').innerHTML = ORDER.map(function (id) {
      const a = AGENTS[id];
      const active = s && s.agentId === id;
      return '<div class="agent-card' + (active ? ' active' : '') + '" title="' + esc(a.description) + '">' +
        '<div class="agent-icon" style="background:' + a.color + '">' + ICONS[a.icon] + '</div>' +
        '<div class="agent-meta"><div class="agent-name">' + esc(a.short) +
        (active ? '<span class="agent-state">已选中</span>' : '') + '</div>' +
        '<div class="agent-io">' + a.io + ' · ' + esc(a.outputName) + '</div></div></div>';
    }).join('');

    $('chatTitle').textContent = s ? s.title : '新对话';
    $('chatSubtitle').textContent = s && s.agentId
      ? '当前智能体：' + AGENTS[s.agentId].name + '（' + AGENTS[s.agentId].io + '）'
      : '用自然语言描述您要评估的工况';
    const chip = $('activeAgentChip');
    if (s && s.agentId) {
      chip.hidden = false;
      $('activeAgentName').textContent = AGENTS[s.agentId].name;
    } else {
      chip.hidden = true;
    }
  }

  /* ---------------- 对话渲染 ---------------- */
  function msgEl() { return $('messages'); }

  function scrollBottom() {
    const m = msgEl();
    m.scrollTop = m.scrollHeight;
  }

  function stepsHtml(steps) {
    const done = steps.filter(function (s) { return s.status === 'done' || s.status === 'warn'; }).length;
    const running = steps.some(function (s) { return s.status === 'running'; });
    const summary = running
      ? steps.filter(function (s) { return s.status === 'running'; })[0].name
      : '已完成 ' + done + '/' + steps.length + ' 步';
    return '<div class="steps-head"><span class="steps-title">处理步骤</span>' +
      '<span class="steps-summary">' + esc(summary) + '</span>' +
      '<span class="steps-toggle">' + ICONS.chevron + '</span></div>' +
      '<div class="steps-body">' + steps.map(function (s) {
        const icon = s.status === 'done' ? ICONS.check
          : (s.status === 'warn' ? ICONS.alert : (s.status === 'fail' ? ICONS.x : (s.status === 'skip' ? ICONS.minus : '')));
        return '<div class="step ' + s.status + '"><div class="step-icon">' + icon + '</div>' +
          '<div class="step-main"><div class="step-name">' + esc(s.name) +
          (s.time ? '<span class="step-time">' + s.time + '</span>' : '') + '</div>' +
          (s.detail ? '<div class="step-detail">' + s.detail + '</div>' : '') + '</div></div>';
      }).join('') + '</div>';
  }

  function renderSteps(container, steps) {
    container.className = 'steps expanded';
    container.innerHTML = stepsHtml(steps);
  }

  function resultHtml(res) {
    const metrics = res.outputs.map(function (o) {
      return '<div class="result-metric"><div class="result-metric-label">' + esc(o.name) + '</div>' +
        '<div><span class="result-metric-value">' + fmt(o.value, o.digits) + '</span>' +
        (o.unit && o.unit !== '—' ? '<span class="result-metric-unit">' + esc(o.unit) + '</span>' : '') + '</div>' +
        (o.hint ? '<div class="result-metric-hint">' + esc(o.hint) + '</div>' : '') + '</div>';
    }).join('');

    const derived = (res.derived || []).map(function (d) {
      return '<div class="derived-item"><div class="derived-name">' + esc(d.name) + '</div>' +
        '<div class="derived-value">' + esc(d.value) + (d.unit && d.unit !== '—' ? ' ' + esc(d.unit) : '') + '</div>' +
        (d.note ? '<div class="derived-note">' + esc(d.note) + '</div>' : '') + '</div>';
    }).join('');

    const foot = res.implicit && res.implicit.length
      ? '未显式进入机理式的输入（由神经网络隐式学习）：' + esc(res.implicit.join('、'))
      : '';

    return '<div class="result-card">' +
      '<div class="result-head"><span class="result-head-title">' + esc(res.agentName) + ' · 预测结果</span>' +
      '<span class="result-head-mech">' + esc(res.mechanism) + '</span></div>' +
      '<div class="result-main">' + metrics + '</div>' +
      '<div class="result-level"><span class="level-badge" style="background:' + res.level.color + '1a;color:' + res.level.color + '">' +
      esc(res.level.label) + '</span><span>' + esc(res.level.desc) + '</span></div>' +
      (derived ? '<div class="result-derived">' + derived + '</div>' : '') +
      '<div class="result-chart"><div class="chart-title">' + esc(chartTitle(res)) + '</div>' + chartSvg(res) + '</div>' +
      (foot ? '<div class="result-foot">' + foot + '</div>' : '') +
      '</div>';
  }

  function chartTitle(res) {
    if (res.chart.type === 'factors') return '修正因子贡献（>1 加速腐蚀，<1 抑制腐蚀）';
    if (res.chart.type === 'paris') return '裂纹扩展速率曲线 da/dN = C·(ΔK)^m';
    return 'J-R 阻力曲线 J(Δa) = 截距 + 斜率·Δa';
  }

  function chartSvg(res) {
    if (res.chart.type === 'factors') return factorChart(res);
    if (res.chart.type === 'paris') return parisChart(res.chart);
    return jrChart(res.chart);
  }

  function factorChart(res) {
    const items = res.factors.map(function (f) {
      return { name: f.name, value: f.value, lg: Math.log(Math.max(f.value, 1e-6)) / Math.LN10 };
    }).sort(function (a, b) { return Math.abs(b.lg) - Math.abs(a.lg); }).slice(0, 8);

    const rowH = 24, top = 8, W = 640, mid = 380, k = 70, labelX = 190;
    const H = top + items.length * rowH + 6;
    const rows = items.map(function (it, i) {
      const y = top + i * rowH;
      const len = Math.max(2, Math.min(Math.abs(it.lg), 2.4) * k);
      const pos = it.lg >= 0;
      const color = Math.abs(it.lg) < 0.005 ? '#9aa3b2' : (pos ? '#f97316' : '#3b6cf6');
      const x = pos ? mid : mid - len;
      return '<text x="' + labelX + '" y="' + (y + 15) + '" text-anchor="end" font-size="12" fill="#5a6270">' + esc(it.name) + '</text>' +
        '<rect x="' + x + '" y="' + (y + 5) + '" width="' + len + '" height="12" rx="3" fill="' + color + '"/>' +
        '<text x="' + (W - 6) + '" y="' + (y + 15) + '" text-anchor="end" font-size="12" font-family="monospace" fill="#1a1d24">' +
        it.value.toFixed(3) + '</text>';
    }).join('');

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:640px;display:block">' +
      '<line x1="' + mid + '" y1="2" x2="' + mid + '" y2="' + (H - 4) + '" stroke="#d3d7de" stroke-dasharray="3 3"/>' +
      rows + '</svg>';
  }

  function parisChart(c) {
    const W = 640, H = 210, L = 52, R = 16, T = 10, B = 32;
    const xs = [], ys = [];
    for (let dk = 5; dk <= 80; dk += 2.5) {
      xs.push(dk);
      ys.push(Math.log10(c.C * Math.pow(dk, c.m)));
    }
    const ymin = Math.floor(Math.min.apply(null, ys));
    const ymax = Math.ceil(Math.max.apply(null, ys));
    const px = function (v) { return L + (v - 5) / 75 * (W - L - R); };
    const py = function (v) { return T + (ymax - v) / (ymax - ymin) * (H - T - B); };
    const pts = xs.map(function (x, i) { return px(x).toFixed(1) + ',' + py(ys[i]).toFixed(1); }).join(' ');
    let grid = '';
    for (let g = ymin; g <= ymax; g++) {
      grid += '<line x1="' + L + '" y1="' + py(g) + '" x2="' + (W - R) + '" y2="' + py(g) + '" stroke="#eef0f3"/>' +
        '<text x="' + (L - 6) + '" y="' + (py(g) + 4) + '" text-anchor="end" font-size="10.5" fill="#8b93a1">1e' + g + '</text>';
    }
    [20, 40, 60, 80].forEach(function (x) {
      grid += '<text x="' + px(x) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="10.5" fill="#8b93a1">' + x + '</text>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:640px;display:block">' + grid +
      '<polyline points="' + pts + '" fill="none" stroke="#8b5cf6" stroke-width="2.2"/>' +
      '<text x="' + (W / 2) + '" y="' + (H - 1) + '" text-anchor="middle" font-size="10.5" fill="#5a6270">ΔK (MPa√m)</text>' +
      '<text x="12" y="' + (H / 2) + '" font-size="10.5" fill="#5a6270" transform="rotate(-90 12 ' + (H / 2) + ')" text-anchor="middle">da/dN (mm/cycle)</text>' +
      '</svg>';
  }

  function jrChart(c) {
    const W = 640, H = 200, L = 52, R = 16, T = 10, B = 32;
    const maxA = 1.0; // mm
    const jMax = c.intercept + c.slope * (maxA / 1000);
    const px = function (a) { return L + a / maxA * (W - L - R); };
    const py = function (j) { return T + (1 - j / jMax) * (H - T - B); };
    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const j = jMax * i / 4;
      grid += '<line x1="' + L + '" y1="' + py(j) + '" x2="' + (W - R) + '" y2="' + py(j) + '" stroke="#eef0f3"/>' +
        '<text x="' + (L - 6) + '" y="' + (py(j) + 4) + '" text-anchor="end" font-size="10.5" fill="#8b93a1">' + j.toFixed(0) + '</text>';
    }
    [0, 0.25, 0.5, 0.75, 1].forEach(function (a) {
      grid += '<text x="' + px(a) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="10.5" fill="#8b93a1">' + a + '</text>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:640px;display:block">' + grid +
      '<line x1="' + px(0) + '" y1="' + py(c.intercept) + '" x2="' + px(maxA) + '" y2="' + py(jMax) + '" stroke="#f59e0b" stroke-width="2.2"/>' +
      '<circle cx="' + px(0) + '" cy="' + py(c.intercept) + '" r="3.5" fill="#f59e0b"/>' +
      '<text x="' + (px(0) + 8) + '" y="' + (py(c.intercept) - 8) + '" font-size="11" fill="#1a1d24">J_ic = ' + c.intercept.toFixed(1) + '</text>' +
      '<text x="' + (W / 2) + '" y="' + (H - 1) + '" text-anchor="middle" font-size="10.5" fill="#5a6270">Δa (mm)</text>' +
      '<text x="12" y="' + (H / 2) + '" font-size="10.5" fill="#5a6270" transform="rotate(-90 12 ' + (H / 2) + ')" text-anchor="middle">J (kJ/m²)</text>' +
      '</svg>';
  }

  function appendUserMessage(text) {
    const s = cur();
    const row = document.createElement('div');
    row.className = 'msg-row user';
    row.innerHTML = '<div class="msg-body"><div class="bubble">' + esc(text) + '</div></div>';
    msgEl().appendChild(row);
    s.messages.push({ role: 'user', text: text });
    scrollBottom();
  }

  function createAssistantShell() {
    const row = document.createElement('div');
    row.className = 'msg-row assistant';
    row.innerHTML = '<div class="msg-avatar">AI</div><div class="msg-body">' +
      '<div class="steps expanded"></div><div class="msg-text"></div><div class="msg-extra"></div></div>';
    msgEl().appendChild(row);
    scrollBottom();
    return {
      row: row,
      stepsEl: row.querySelector('.steps'),
      textEl: row.querySelector('.msg-text'),
      extraEl: row.querySelector('.msg-extra')
    };
  }

  function renderWelcome() {
    const s = cur();
    if (s.messages.length) return;
    const cards = ORDER.map(function (id) {
      const a = AGENTS[id];
      const q = SAMPLE_Q[id];
      return '<div class="welcome-card" data-q="' + esc(q) + '">' +
        '<div class="welcome-card-head"><span class="agent-icon" style="background:' + a.color + ';width:22px;height:22px;border-radius:7px">' +
        ICONS[a.icon].replace('width="17" height="17"', 'width="13" height="13"') + '</span>' + esc(a.name) + '</div>' +
        '<div class="welcome-card-text">' + esc(q) + '</div></div>';
    }).join('');
    msgEl().innerHTML = '<div class="welcome">' +
      '<img class="welcome-logo" src="assets/pipechina-logo.png" alt="国家管网 PipeChina">' +
      '<div class="welcome-title">管道服役安全智能预测</div>' +
      '<div class="welcome-sub">用自然语言提问，系统自动识别问题类别、选择智能体，并把所需参数列在右侧卡片上</div>' +
      '<div class="welcome-grid">' + cards + '</div></div>';
  }

  const SAMPLE_Q = {
    internal_corrosion: '温度65℃、CO₂分压0.5MPa、pH5.2、含水率45%的内腐蚀速率是多少？',
    external_corrosion: '埋地管道外腐蚀评估：土壤电阻率25Ω·m、土壤pH6.0、涂层3PE、涂层厚度500μm、CP电位-0.95V',
    hydrogen_fracture: '输氢管道氢脆评估，钢级X70、氢分压12MPa、温度25℃、运行压力8MPa、壁厚14.6mm',
    weld_fracture: '环焊缝断裂评定：焊接方法GMAW、热输入1.6kJ/cm、预热温度120℃、扩散氢4mL/100g、缺陷深度3mm'
  };

  /* ---------------- 参数面板 ---------------- */
  function paramRowHtml(p, item) {
    const val = item ? item.value : '';
    const has = val !== '' && val !== null && val !== undefined;
    const src = item ? item.source : null;
    let input;
    if (p.type === 'enum') {
      const opts = p.options.map(function (o) {
        const v = typeof o === 'string' ? o : o.value;
        const l = typeof o === 'string' ? o : o.label;
        return '<option value="' + esc(v) + '"' + (has && val === v ? ' selected' : '') + '>' + esc(l) + '</option>';
      }).join('');
      input = '<select class="param-select" data-key="' + p.key + '"><option value="">待选择</option>' + opts + '</select>';
    } else {
      input = '<input class="param-input" type="text" inputmode="decimal" data-key="' + p.key + '" value="' +
        (has ? esc(val) : '') + '" placeholder="待填写" title="' + esc(p.desc || '') + '">';
    }
    let flag = '';
    if (!has) flag = '<span class="param-flag">缺失</span>';
    else if (src === 'user') flag = '<span class="param-flag user">已改</span>';
    else if (src === 'default') flag = '<span class="param-flag src">推荐值</span>';
    else flag = '<span class="param-flag src">已解析</span>';

    return '<div class="param-row' + (has ? '' : ' missing') + '" data-row="' + p.key + '">' +
      '<div class="param-label"><span class="param-name" title="' + esc(p.desc || p.name) + '">' + esc(p.name) + '</span>' +
      '<span class="param-symbol">' + esc(p.symbol) + '</span>' + flag + '</div>' +
      '<div class="param-input-wrap">' + input + '</div>' +
      '<div class="param-unit" title="' + esc(p.unit) + '">' + esc(p.unit) + '</div>' +
      '<div class="param-row-msg" hidden></div></div>';
  }

  function renderPanel() {
    const s = cur();
    const empty = $('panelEmpty'), content = $('panelContent');
    if (!s || !s.agentId) {
      empty.hidden = false; content.hidden = true; content.innerHTML = '';
      return;
    }
    empty.hidden = true; content.hidden = false;
    const a = AGENTS[s.agentId];
    const v = NLU.validate(s.agentId, s.values);
    const pct = Math.round(v.filled / v.total * 100);

    const groups = a.groups.map(function (g) {
      const ps = a.params.filter(function (p) { return p.group === g; });
      const filledN = ps.filter(function (p) {
        const it = s.values[p.key];
        return it && it.value !== '' && it.value !== null && it.value !== undefined;
      }).length;
      return '<div class="param-group"><div class="param-group-head"><span>' + esc(g) + '</span>' +
        '<span class="param-group-count">' + filledN + '/' + ps.length + '</span></div>' +
        ps.map(function (p) { return paramRowHtml(p, s.values[p.key]); }).join('') + '</div>';
    }).join('');

    content.innerHTML =
      '<div class="agent-banner">' +
      '<div class="agent-banner-top">' +
      '<div class="agent-banner-icon" style="background:' + a.color + '">' + ICONS[a.icon] + '</div>' +
      '<div><div class="agent-banner-name">' + esc(a.name) + '</div>' +
      '<div class="agent-banner-model">' + esc(a.modelName) + ' · ' + a.io + '</div></div>' +
      '<div class="agent-banner-right"><div class="conf-label">路由置信度</div>' +
      '<div class="conf-value">' + Math.round((s.confidence || 0) * 100) + '%</div></div></div>' +
      '<div class="agent-banner-desc">' + esc(a.description) + '</div>' +
      '<div class="agent-banner-mech">机理：' + esc(a.mechanism) + '　输出：' + esc(a.outputName) + '</div>' +
      '<div class="progress-row"><div class="progress-bar"><div class="progress-fill' + (v.filled === v.total ? ' complete' : '') +
      '" style="width:' + pct + '%"></div></div><div class="progress-text" id="progressText">' + v.filled + ' / ' + v.total + '</div></div>' +
      '</div>' +
      groups +
      '<div class="panel-result" id="panelResult"' + (s.result ? '' : ' hidden') + '>' + panelResultHtml(s) + '</div>' +
      '<div class="panel-actions">' +
      '<button class="btn-recalc" id="recalcBtn">' + ICONS.refresh + '<span>重新计算</span></button>' +
      '<button class="btn-ghost" id="fillDefaultBtn" title="用推荐值补全所有缺失参数">补全缺失</button>' +
      '<button class="btn-ghost" id="clearParamsBtn" title="清空全部参数值">清空</button>' +
      '</div>';

    markInvalidRows();
  }

  function panelResultHtml(s) {
    if (!s.result) return '';
    const r = s.result;
    return '<div class="panel-result-head">最新计算结果</div><div class="panel-result-body">' +
      r.outputs.map(function (o) {
        return '<div><div class="panel-metric-label">' + esc(o.name) + '</div>' +
          '<div><span class="panel-metric-value">' + fmt(o.value, o.digits) + '</span>' +
          (o.unit && o.unit !== '—' ? '<span class="panel-metric-unit">' + esc(o.unit) + '</span>' : '') + '</div></div>';
      }).join('') + '</div>' +
      '<div class="panel-result-level"><span class="level-badge" style="background:' + r.level.color + '1a;color:' + r.level.color + '">' +
      esc(r.level.label) + '</span></div>';
  }

  function markInvalidRows() {
    const s = cur();
    if (!s || !s.agentId) return;
    const a = AGENTS[s.agentId];
    const v = NLU.validate(s.agentId, s.values);
    const bad = {};
    v.outOfRange.forEach(function (x) { bad[x.param.key] = x.msg; });
    v.badType.forEach(function (x) { bad[x.param.key] = x.msg; });

    a.params.forEach(function (p) {
      const row = document.querySelector('.param-row[data-row="' + p.key + '"]');
      if (!row) return;
      const msg = row.querySelector('.param-row-msg');
      if (bad[p.key]) {
        row.classList.add('invalid');
        msg.hidden = false;
        msg.textContent = bad[p.key];
      } else {
        row.classList.remove('invalid');
        msg.hidden = true;
        msg.textContent = '';
      }
    });
  }

  function updateProgress() {
    const s = cur();
    if (!s || !s.agentId) return;
    const v = NLU.validate(s.agentId, s.values);
    const fill = document.querySelector('.progress-fill');
    const text = $('progressText');
    if (fill) {
      fill.style.width = Math.round(v.filled / v.total * 100) + '%';
      fill.classList.toggle('complete', v.filled === v.total);
    }
    if (text) text.textContent = v.filled + ' / ' + v.total;
  }

  /* ---------------- 核心流程：提问 ---------------- */
  async function handleAsk(text) {
    if (state.busy || !text.trim()) return;
    state.busy = true;
    $('sendBtn').disabled = true;

    let s = cur();
    if (s.messages.length === 0) {
      msgEl().innerHTML = '';
      s.title = text.trim().slice(0, 18) + (text.trim().length > 18 ? '…' : '');
    }
    appendUserMessage(text);
    renderSidebar();

    // 对话中直接要求重新计算（且没有带新参数）
    if (s.agentId && NLU.detectRecalcIntent(text) &&
        Object.keys(NLU.extractParams(text, s.agentId).values).length === 0) {
      await handleRecalc(true);
      state.busy = false;
      $('sendBtn').disabled = false;
      return;
    }

    const shell = createAssistantShell();
    const steps = [
      { name: '意图识别 · 解析问题类别', status: 'running' },
      { name: '智能体路由 · 选择智能体', status: 'pending' },
      { name: '参数抽取 · 从提问中提取参数', status: 'pending' },
      { name: '参数校验 · 完整性与取值范围', status: 'pending' },
      { name: '模型推理 · 调用预测模型', status: 'pending' },
      { name: '结果生成 · 输出预测结论', status: 'pending' }
    ];
    renderSteps(shell.stepsEl, steps);

    const step = async function (i, fn) {
      steps[i].status = 'running';
      renderSteps(shell.stepsEl, steps);
      const t0 = performance.now();
      await sleep(260 + Math.random() * 200);
      const out = fn();
      steps[i].status = out.status || 'done';
      steps[i].detail = out.detail || '';
      steps[i].time = Math.round(performance.now() - t0) + ' ms';
      renderSteps(shell.stepsEl, steps);
      scrollBottom();
      return out;
    };

    // 1 意图识别（已填写参数时锁定当前智能体，避免误切丢失参数）
    const lock = !!s.agentId && Object.keys(s.values).length > 0;
    const cls = NLU.classify(text, s.agentId, lock);
    await step(0, function () {
      if (!cls.agentId) {
        return { status: 'warn', detail: '未识别到明确的工况类别，命中特征不足（最高得分 ' + cls.scores[0].score + '）' };
      }
      const tags = cls.evidence.slice(0, 8).map(function (e) {
        return '<span class="tag hit">' + esc(e.k) + ' +' + e.w + '</span>';
      }).join('');
      return {
        detail: '问题类别：<span class="tag agent">' + esc(CATEGORY[cls.agentId]) + '</span>' +
          '置信度 <b>' + Math.round(cls.confidence * 100) + '%</b><br>' + (tags || '无显著特征词')
      };
    });

    // 2 路由
    if (!cls.agentId) {
      steps[1].status = 'skip';
      steps[1].detail = '无法确定目标智能体';
      for (let i = 2; i < steps.length; i++) { steps[i].status = 'skip'; steps[i].detail = '前置步骤未完成'; }
      renderSteps(shell.stepsEl, steps);
      shell.textEl.innerHTML = '<p>没能判断出您要评估的工况类型。请补充关键信息，例如：</p>' +
        '<div class="missing-chips">' + ORDER.map(function (id) {
          return '<span class="missing-chip" style="cursor:pointer" data-q="' + esc(SAMPLE_Q[id]) + '">' + esc(AGENTS[id].name) + '</span>';
        }).join('') + '</div>';
      state.busy = false; $('sendBtn').disabled = false;
      return;
    }

    const switched = s.agentId && s.agentId !== cls.agentId;
    await step(1, function () {
      const scoreTags = cls.scores.map(function (x) {
        return '<span class="tag' + (x.id === cls.agentId ? ' agent' : '') + '">' + esc(AGENTS[x.id].short) + ' ' + x.score + '</span>';
      }).join('');
      return {
        status: cls.ambiguous ? 'warn' : 'done',
        detail: '选中 <span class="tag agent">' + esc(AGENTS[cls.agentId].name) + '</span>' +
          (switched ? '（已从「' + esc(AGENTS[s.agentId].short) + '」切换，参数已重置）' : '') +
          (cls.keptContext ? '（沿用当前智能体，识别为参数补充）' : '') +
          (cls.ambiguous ? '　<b>提示：候选得分接近，建议确认</b>' : '') + '<br>候选得分：' + scoreTags
      };
    });

    if (switched || !s.agentId) {
      s.agentId = cls.agentId;
      s.values = {};
      s.result = null;
      s.computed = null;
    }
    s.confidence = cls.confidence;
    renderSidebar();
    renderSuggestions();

    // 3 参数抽取
    const ex = NLU.extractParams(text, s.agentId);
    await step(2, function () {
      const agent = AGENTS[s.agentId];
      const hit = ex.details.map(function (d) {
        const p = agent.params.filter(function (x) { return x.key === d.key; })[0];
        return '<span class="tag' + (d.outOfRange ? ' bad' : ' hit') + '">' + esc(d.name) + ' = ' + esc(d.value) +
          (p && p.unit !== '—' ? ' ' + esc(p.unit) : '') + '</span>';
      }).join('');
      const missN = agent.params.length - Object.keys(ex.values).length;
      return {
        status: missN > 0 ? 'warn' : 'done',
        detail: '抽取到 <b>' + ex.details.length + '</b> / ' + agent.params.length + ' 项参数' +
          (missN > 0 ? '，<b>' + missN + '</b> 项未在提问中给出' : '') + (hit ? '<br>' + hit : '')
      };
    });

    // 合并参数
    Object.keys(ex.values).forEach(function (k) {
      s.values[k] = { value: ex.values[k].value, source: 'nlu' };
    });
    renderPanel();
    renderSuggestions();

    // 沿用当前智能体但提问里的参数属于其他智能体 → 给出提示，避免误切
    let foreignHtml = '';
    if (cls.keptContext && ex.details.length === 0) {
      const foreign = [];
      ORDER.forEach(function (id) {
        if (id === s.agentId) return;
        const e2 = NLU.extractParams(text, id);
        if (e2.details.length) foreign.push({ id: id, names: e2.details.map(function (x) { return x.name; }) });
      });
      if (foreign.length) {
        foreignHtml = '<div class="notice info"><div class="notice-title">参数不属于当前智能体</div>' +
          '<div>' + foreign.map(function (f) {
            return '「' + esc(f.names.join('、')) + '」属于 <b>' + esc(AGENTS[f.id].name) + '</b>';
          }).join('；') + '。当前会话已锁定为「' + esc(AGENTS[s.agentId].name) + '」，参数未做改动。</div>' +
          '<div style="margin-top:4px">如需切换，请直接说「切换到' + esc(AGENTS[foreign[0].id].name) + '」。</div></div>';
      }
    }

    // 4 校验
    const v = NLU.validate(s.agentId, s.values);
    await step(3, function () {
      const parts = [];
      parts.push('已填 <b>' + v.filled + '</b> / ' + v.total);
      if (v.missing.length) {
        parts.push('缺失 <b>' + v.missing.length + '</b> 项：' + v.missing.slice(0, 10).map(function (p) {
          return '<span class="tag miss">' + esc(p.name) + '</span>';
        }).join('') + (v.missing.length > 10 ? ' 等' : ''));
      }
      if (v.outOfRange.length) {
        parts.push('越界 <b>' + v.outOfRange.length + '</b> 项：' + v.outOfRange.map(function (x) {
          return '<span class="tag bad">' + esc(x.param.name) + ' ' + x.value + '</span>';
        }).join(''));
      }
      if (ex.warnings.length) {
        parts.push('<span class="tag bad">' + esc(ex.warnings[0]) + '</span>');
      }
      return { status: v.ok ? 'done' : 'warn', detail: parts.join('<br>') };
    });

    if (!v.ok) {
      steps[4].status = 'skip';
      steps[4].detail = '参数不完整或越界，暂不调用模型';
      steps[5].status = 'skip';
      steps[5].detail = '等待参数补全';
      renderSteps(shell.stepsEl, steps);

      const agent = AGENTS[s.agentId];
      shell.textEl.innerHTML = '<p>已为您选择 <b>' + esc(agent.name) + '</b>，参数卡片已生成在右侧。</p>' +
        '<p>该模型需要 <b>' + agent.params.length + '</b> 项参数，提问中提供了 <b>' + v.filled + '</b> 项，' +
        '其余 <b>' + (agent.params.length - v.filled) + '</b> 项需要补充（卡片上已高亮标出）。</p>';
      shell.extraEl.innerHTML = foreignHtml +
        '<div class="notice"><div class="notice-title">待补充参数</div>' +
        '<div class="missing-chips">' + v.missing.map(function (p) {
          return '<span class="missing-chip">' + esc(p.name) + (p.unit !== '—' ? '（' + esc(p.unit) + '）' : '') + '</span>';
        }).join('') + '</div>' +
        (v.outOfRange.length ? '<div style="margin-top:8px">越界项：' + v.outOfRange.map(function (x) {
          return esc(x.param.name) + ' = ' + x.value + ' ' + esc(x.param.unit) + '（' + esc(x.msg) + '）';
        }).join('；') + '</div>' : '') +
        '</div>' +
        '<div class="msg-actions">' +
        '<button class="btn primary" data-act="fill">用推荐值补全缺失项</button>' +
        '<button class="btn" data-act="focus">在右侧卡片填写</button>' +
        '</div>';
      s.messages.push({ role: 'assistant' });
      state.busy = false; $('sendBtn').disabled = false;
      scrollBottom();
      return;
    }

    // 5 推理
    await step(4, function () {
      return { detail: '调用 <span class="tag agent">' + esc(AGENTS[s.agentId].modelName) + '</span>，输入 ' +
        AGENTS[s.agentId].params.length + ' 维特征向量 → 输出 ' + AGENTS[s.agentId].io.split('→ ')[1] + ' 维' };
    });

    const res = Models.run(s.agentId, plainValues(s));
    s.result = res;
    s.computed = JSON.parse(JSON.stringify(s.values));
    await step(5, function () {
      return { detail: res.outputs.map(function (o) {
        return '<span class="tag hit">' + esc(o.name) + ' = ' + fmt(o.value, o.digits) + ' ' + esc(o.unit) + '</span>';
      }).join('') };
    });

    shell.textEl.innerHTML = '<p>计算完成。' + esc(AGENTS[s.agentId].name) + ' 的预测结果如下：</p>';
    shell.extraEl.innerHTML = foreignHtml + resultHtml(res);
    renderPanel();
    s.messages.push({ role: 'assistant' });

    state.busy = false;
    $('sendBtn').disabled = false;
    scrollBottom();
  }

  function plainValues(s) {
    const out = {};
    Object.keys(s.values).forEach(function (k) { out[k] = s.values[k].value; });
    return out;
  }

  /* ---------------- 重新计算 ---------------- */
  async function handleRecalc(alreadyAsked) {
    if (state.busy && !alreadyAsked) return;
    const s = cur();
    if (!s || !s.agentId) return;
    const agent = AGENTS[s.agentId];
    const v = NLU.validate(s.agentId, s.values);

    if (!v.ok) {
      const shell = createAssistantShell();
      shell.stepsEl.remove();
      shell.textEl.innerHTML = '<p>参数还不能满足计算要求：</p>';
      shell.extraEl.innerHTML = '<div class="notice"><div class="notice-title">请先处理以下问题</div>' +
        (v.missing.length ? '<div>缺失 <b>' + v.missing.length + '</b> 项</div><div class="missing-chips">' +
          v.missing.map(function (p) { return '<span class="missing-chip">' + esc(p.name) + '</span>'; }).join('') + '</div>' : '') +
        (v.outOfRange.length ? '<div style="margin-top:6px">越界：' + v.outOfRange.map(function (x) {
          return esc(x.param.name) + ' = ' + x.value + '（' + esc(x.msg) + '）';
        }).join('；') + '</div>' : '') +
        (v.badType.length ? '<div style="margin-top:6px">格式错误：' + v.badType.map(function (x) {
          return esc(x.param.name) + '（' + esc(x.msg) + '）';
        }).join('；') + '</div>' : '') +
        '</div><div class="msg-actions"><button class="btn primary" data-act="fill">用推荐值补全缺失项</button></div>';
      scrollBottom();
      return;
    }

    state.busy = true;
    // 变更对比
    const changed = [];
    agent.params.forEach(function (p) {
      const now = s.values[p.key] ? String(s.values[p.key].value) : '';
      const old = s.computed && s.computed[p.key] ? String(s.computed[p.key].value) : null;
      if (old === null) { if (now !== '') changed.push({ p: p, from: '（空）', to: now }); }
      else if (old !== now) changed.push({ p: p, from: old, to: now });
    });

    const label = !s.computed
      ? '按卡片参数计算 · 共 ' + v.filled + ' 项'
      : (changed.length ? '重新计算 · 已修改 ' + changed.length + ' 项参数' : '重新计算 · 参数未变化');
    if (!alreadyAsked) appendUserMessage(label);

    const shell = createAssistantShell();
    const steps = [
      { name: '参数变更 · 对比上次计算', status: 'running' },
      { name: '参数校验 · 完整性与取值范围', status: 'pending' },
      { name: '模型推理 · 调用预测模型', status: 'pending' },
      { name: '结果生成 · 输出预测结论', status: 'pending' }
    ];
    renderSteps(shell.stepsEl, steps);

    const step = async function (i, fn) {
      steps[i].status = 'running';
      renderSteps(shell.stepsEl, steps);
      const t0 = performance.now();
      await sleep(240 + Math.random() * 180);
      const out = fn();
      steps[i].status = out.status || 'done';
      steps[i].detail = out.detail || '';
      steps[i].time = Math.round(performance.now() - t0) + ' ms';
      renderSteps(shell.stepsEl, steps);
      scrollBottom();
    };

    await step(0, function () {
      if (!s.computed) return { detail: '首次按卡片参数计算，共 <b>' + v.filled + '</b> 项参数' };
      if (!changed.length) return { detail: '与上次计算相比参数没有变化' };
      return {
        detail: changed.map(function (c) {
          return '<span class="tag miss">' + esc(c.p.name) + '：' + esc(c.from) + ' → ' + esc(c.to) +
            (c.p.unit !== '—' ? ' ' + esc(c.p.unit) : '') + '</span>';
        }).join('')
      };
    });

    await step(1, function () {
      return { detail: '已填 <b>' + v.filled + '</b> / ' + v.total + '，全部通过范围校验' };
    });

    await step(2, function () {
      return { detail: '调用 <span class="tag agent">' + esc(agent.modelName) + '</span>，输入 ' +
        agent.params.length + ' 维特征向量' };
    });

    const res = Models.run(s.agentId, plainValues(s));
    const prev = s.result;
    s.result = res;
    s.computed = JSON.parse(JSON.stringify(s.values));

    await step(3, function () {
      const tags = res.outputs.map(function (o) {
        let delta = '';
        if (prev) {
          const po = prev.outputs.filter(function (x) { return x.key === o.key; })[0];
          if (po && po.value !== 0) {
            const d = (o.value - po.value) / Math.abs(po.value) * 100;
            delta = '（' + (d >= 0 ? '+' : '') + d.toFixed(1) + '%）';
          }
        }
        return '<span class="tag hit">' + esc(o.name) + ' = ' + fmt(o.value, o.digits) + ' ' + esc(o.unit) + delta + '</span>';
      }).join('');
      return { detail: tags };
    });

    shell.textEl.innerHTML = '<p>已按最新参数重新计算' + (changed.length ? '（修改了 ' + changed.length + ' 项）' : '') + '：</p>';
    shell.extraEl.innerHTML = resultHtml(res);
    renderPanel();
    s.messages.push({ role: 'assistant' });

    state.busy = false;
    scrollBottom();
  }

  function fillDefaults() {
    const s = cur();
    if (!s || !s.agentId) return;
    let n = 0;
    AGENTS[s.agentId].params.forEach(function (p) {
      const it = s.values[p.key];
      const has = it && it.value !== '' && it.value !== null && it.value !== undefined;
      if (!has) { s.values[p.key] = { value: p.example, source: 'default' }; n++; }
    });
    renderPanel();
    return n;
  }

  /* ---------------- 事件绑定 ---------------- */
  function bind() {
    const input = $('input');
    function autoSize() {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 140) + 'px';
    }
    input.addEventListener('input', autoSize);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const t = input.value;
        input.value = ''; autoSize();
        handleAsk(t);
      }
    });
    $('sendBtn').addEventListener('click', function () {
      const t = input.value;
      input.value = ''; autoSize();
      handleAsk(t);
    });

    $('newChatBtn').addEventListener('click', function () {
      snapshot();
      newSession();
      restoreSession();
      renderSidebar(); renderPanel(); renderSuggestions();
    });

    $('sessionList').addEventListener('click', function (e) {
      const item = e.target.closest('.session-item');
      if (!item || item.dataset.sid === state.currentId) return;
      snapshot();
      state.currentId = item.dataset.sid;
      restoreSession();
      renderSidebar(); renderPanel(); renderSuggestions();
    });

    $('togglePanelBtn').addEventListener('click', function () {
      $('app').classList.toggle('panel-collapsed');
    });

    // 欢迎卡片 / 追问 chips
    msgEl().addEventListener('click', function (e) {
      const card = e.target.closest('[data-q]');
      if (card) { handleAsk(card.dataset.q); return; }
      const act = e.target.closest('[data-act]');
      if (act) {
        if (act.dataset.act === 'fill') {
          const n = fillDefaults();
          appendUserMessage('用推荐值补全缺失参数');
          const shell = createAssistantShell();
          shell.stepsEl.remove();
          shell.textEl.innerHTML = '<p>已用推荐值补全 <b>' + n + '</b> 项参数（卡片上标注为「推荐值」）。请核对后点击卡片下方的「重新计算」。</p>';
          scrollBottom();
        } else if (act.dataset.act === 'focus') {
          const el = document.querySelector('.param-row.missing .param-input, .param-row.missing .param-select');
          if (el) { el.focus(); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        }
      }
    });

    // 建议问题
    $('suggestions').addEventListener('click', function (e) {
      const chip = e.target.closest('.sug-chip');
      if (chip) handleAsk(chip.dataset.q);
    });

    // 参数输入
    $('panelContent').addEventListener('input', function (e) {
      const el = e.target;
      const key = el.dataset && el.dataset.key;
      if (!key) return;
      const s = cur();
      const p = AGENTS[s.agentId].params.filter(function (x) { return x.key === key; })[0];
      const raw = el.value.trim();
      let value = raw;
      if (p.type === 'number' && raw !== '') {
        const n = parseFloat(raw);
        value = isNaN(n) ? raw : n;
      }
      s.values[key] = { value: value, source: 'user' };

      const row = el.closest('.param-row');
      const has = raw !== '';
      row.classList.toggle('missing', !has);
      const flag = row.querySelector('.param-flag');
      if (flag) {
        flag.className = 'param-flag' + (has ? ' user' : '');
        flag.textContent = has ? '已改' : '缺失';
      }
      markInvalidRows();
      updateProgress();
    });

    $('panelContent').addEventListener('click', function (e) {
      if (e.target.closest('#recalcBtn')) { handleRecalc(); return; }
      if (e.target.closest('#fillDefaultBtn')) {
        const n = fillDefaults();
        if (n === 0) {
          const shell = createAssistantShell();
          shell.stepsEl.remove();
          shell.textEl.innerHTML = '<p>没有缺失参数，可以直接点击「重新计算」。</p>';
          scrollBottom();
        }
        return;
      }
      if (e.target.closest('#clearParamsBtn')) {
        const s = cur();
        s.values = {}; s.result = null; s.computed = null;
        renderPanel();
      }
    });

    // 步骤折叠
    msgEl().addEventListener('click', function (e) {
      const head = e.target.closest('.steps-head');
      if (head) head.parentElement.classList.toggle('expanded');
    });
  }

  function renderSuggestions() {
    const s = cur();
    let qs;
    if (s && s.agentId) {
      const a = AGENTS[s.agentId];
      const missing = a.params.filter(function (p) {
        const it = s.values[p.key];
        return !it || it.value === '' || it.value === null || it.value === undefined;
      });
      const sample = function (p) {
        if (p.type === 'enum') {
          const o = p.options.filter(function (x) { return (typeof x === 'string' ? x : x.value) === p.example; })[0];
          return typeof o === 'string' ? o : (o ? o.syn[0] : p.example);
        }
        return p.name + p.example + (p.unit !== '—' ? p.unit : '');
      };
      qs = [];
      if (missing.length) {
        qs.push('补充参数：' + missing.slice(0, 3).map(sample).join('、'));
      }
      const first = a.params[0];
      qs.push('把' + first.name + '改成' + (first.type === 'number'
        ? (first.example + (first.unit !== '—' ? first.unit : '')) : sample(first)) + '，重新计算');
      qs.push('切换到' + AGENTS[ORDER.filter(function (id) { return id !== s.agentId; })[0]].name);
    } else {
      qs = [SAMPLE_Q.internal_corrosion, SAMPLE_Q.external_corrosion, SAMPLE_Q.hydrogen_fracture, SAMPLE_Q.weld_fracture];
    }
    $('suggestions').innerHTML = qs.map(function (q) {
      return '<button class="sug-chip" data-q="' + esc(q) + '">' + esc(q.length > 34 ? q.slice(0, 34) + '…' : q) + '</button>';
    }).join('');
  }

  /* ---------------- 启动 ---------------- */
  newSession();
  bind();
  renderSidebar();
  renderPanel();
  renderWelcome();
  renderSuggestions();

  // 演示模式：index.html?demo=internal_corrosion 或 #demo=external_corrosion
  const demoMatch = /[?&#]demo=([a-z_]+)/.exec(location.search + location.hash);
  if (demoMatch && SAMPLE_Q[demoMatch[1]]) {
    setTimeout(function () { handleAsk(SAMPLE_Q[demoMatch[1]]); }, 400);
  }

  window.__proto = { handleAsk: handleAsk, handleRecalc: handleRecalc, fillDefaults: fillDefaults, state: state };
})();
