/* 登录态与鉴权：所有业务请求统一带 Authorization: Bearer <token> */
(function (global) {
  'use strict';

  const cfg = global.APP_CONFIG;

  function getToken() {
    try { return localStorage.getItem(cfg.tokenKey) || ''; } catch (e) { return ''; }
  }

  function setToken(token) {
    try { localStorage.setItem(cfg.tokenKey, token || ''); } catch (e) { /* 忽略 */ }
  }

  function clearToken() {
    try { localStorage.removeItem(cfg.tokenKey); } catch (e) { /* 忽略 */ }
  }

  function apiUrl(path) {
    return cfg.baseUrl + path;
  }

  function onUnauthorized() {
    clearToken();
    if (location.pathname.endsWith('/' + cfg.loginPage) || location.pathname === '/' + cfg.loginPage) return;
    location.href = apiUrl('/' + cfg.loginPage);
  }

  async function apiJson(path, options) {
    const opts = Object.assign({ method: 'GET' }, options || {});
    const headers = Object.assign({ 'Accept': 'application/json' }, opts.headers || {});
    const token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    opts.headers = headers;
    const resp = await fetch(apiUrl(path), opts);
    if (resp.status === 401) onUnauthorized();
    let data = null;
    try { data = await resp.json(); } catch (e) { /* 空响应 */ }
    if (!resp.ok) {
      const err = new Error((data && data.message) || '请求失败 (' + resp.status + ')');
      err.status = resp.status;
      err.code = data && data.code;
      err.fields = data && data.fields;
      throw err;
    }
    return data;
  }

  async function checkSession() {
    if (!getToken()) {
      onUnauthorized();
      return null;
    }
    try {
      return await apiJson('/api/v1/auth/me');
    } catch (e) {
      if (e.status === 401) onUnauthorized();
      return null;
    }
  }

  global.PipelineAuth = {
    getToken: getToken,
    setToken: setToken,
    clearToken: clearToken,
    onUnauthorized: onUnauthorized,
    apiUrl: apiUrl,
    apiJson: apiJson,
    checkSession: checkSession
  };
})(window);
