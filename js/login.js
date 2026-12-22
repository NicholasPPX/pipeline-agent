/* 登录 / 注册页：调用应用端 /api/v1/auth/register 与 /api/v1/auth/login */
(function () {
  'use strict';

  const auth = window.PipelineAuth;
  const cfg = window.APP_CONFIG;
  const form = document.getElementById('loginForm');
  const usernameEl = document.getElementById('username');
  const passwordEl = document.getElementById('password');
  const errorEl = document.getElementById('loginError');
  const submitBtn = document.getElementById('submitBtn');
  let mode = 'login';

  function showError(msg) {
    errorEl.textContent = msg || '操作失败';
    errorEl.hidden = false;
  }
  function clearError() {
    errorEl.hidden = true;
    errorEl.textContent = '';
  }

  document.querySelectorAll('.login-tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      mode = tab.dataset.mode;
      document.querySelectorAll('.login-tab').forEach(function (t) {
        t.classList.toggle('active', t === tab);
      });
      submitBtn.textContent = mode === 'login' ? '登录' : '注册并登录';
      passwordEl.placeholder = mode === 'login' ? '请输入密码' : '8–64 位，含字母和数字';
      clearError();
    });
  });

  // 已登录则直接进入主页
  if (auth.getToken()) {
    auth.apiJson('/api/v1/auth/me').then(function (user) {
      if (user) location.href = auth.apiUrl('/' + cfg.homePage);
    }).catch(function () { /* 令牌无效时留在本页 */ });
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    clearError();
    const username = usernameEl.value.trim();
    const password = passwordEl.value;
    if (username.length < 4 || username.length > 32) {
      showError('用户名长度需为 4–32 位');
      return;
    }
    if (password.length < 8 || password.length > 64 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      showError('密码需为 8–64 位，且同时包含字母和数字');
      return;
    }
    submitBtn.disabled = true;
    try {
      if (mode === 'register') {
        await auth.apiJson('/api/v1/auth/register', {
          method: 'POST',
          body: { username: username, password: password }
        });
      }
      const res = await auth.apiJson('/api/v1/auth/login', {
        method: 'POST',
        body: { username: username, password: password }
      });
      if (!res || !res.token) throw new Error('登录响应缺少 token');
      auth.setToken(res.token);
      location.href = auth.apiUrl('/' + cfg.homePage);
    } catch (err) {
      showError(err.message || '请求失败');
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
