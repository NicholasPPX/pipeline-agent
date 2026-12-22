/* 前端配置：只对接应用端，默认同源；不包含也不暴露任何模型侧地址 */
(function (global) {
  'use strict';

  function normalizeBase(url) {
    return url ? String(url).replace(/\/+$/, '') : '';
  }

  const queryBase = new URLSearchParams(location.search).get('apiBase');
  const storedBase = null;
  try { storedBase = localStorage.getItem('pipeline_api_base'); } catch (e) { /* 忽略隐私模式 */ }

  global.APP_CONFIG = {
    // 默认同源 ''；可通过 ?apiBase=https://app-host 或 localStorage.pipeline_api_base 覆盖
    baseUrl: normalizeBase(queryBase || storedBase || ''),
    tokenKey: 'pipeline_auth_token',
    loginPage: 'login.html',
    homePage: 'index.html'
  };
})(window);
