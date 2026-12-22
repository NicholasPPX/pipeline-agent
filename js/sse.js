/* POST + SSE 流式消费：浏览器 EventSource 仅支持 GET，这里用 fetch + ReadableStream 手动逐行解析 */
(function (global) {
  'use strict';

  const auth = global.PipelineAuth;

  async function streamSSE(path, body, handlers) {
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'text/event-stream'
    };
    const token = auth.getToken();
    if (token) headers.Authorization = 'Bearer ' + token;

    const resp = await fetch(auth.apiUrl(path), {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
      cache: 'no-store'
    });

    if (resp.status === 401) {
      auth.onUnauthorized();
      throw new Error('未登录或令牌已过期');
    }
    if (!resp.ok) {
      let msg = '请求失败 (' + resp.status + ')';
      try {
        const err = await resp.json();
        if (err && err.message) msg = err.message;
      } catch (e) { /* 忽略 */ }
      throw new Error(msg);
    }
    if (!resp.body || !resp.body.getReader) {
      throw new Error('当前浏览器不支持流式响应（ReadableStream）');
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let eventName = 'message';
    let dataLines = [];
    let sawDone = false;

    function dispatchEvent() {
      if (!dataLines.length) return;
      const raw = dataLines.join('\n');
      dataLines = [];
      let data;
      try { data = JSON.parse(raw); } catch (e) { return; }
      if (eventName === 'step' && handlers.onStep) handlers.onStep(data);
      else if (eventName === 'done') {
        sawDone = true;
        if (handlers.onDone) handlers.onDone(data);
      }
    }

    function processLine(line) {
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line === '') {
        dispatchEvent();
        eventName = 'message';
        return;
      }
      if (line.charAt(0) === ':') return; // 注释行
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      let val = colon === -1 ? '' : line.slice(colon + 1);
      if (val.charAt(0) === ' ') val = val.slice(1);
      if (field === 'event') eventName = val;
      else if (field === 'data') dataLines.push(val);
    }

    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        buffer += decoder.decode(result.value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf('\n')) !== -1) {
          processLine(buffer.slice(0, nl));
          buffer = buffer.slice(nl + 1);
        }
      }
      buffer += decoder.decode();
      if (buffer.length) {
        processLine(buffer);
        processLine('');
      }
      dispatchEvent();
    } finally {
      try { reader.releaseLock(); } catch (e) { /* 忽略 */ }
    }

    if (!sawDone && handlers.onIncomplete) handlers.onIncomplete();
  }

  global.PipelineSSE = { streamSSE: streamSSE };
})(window);
