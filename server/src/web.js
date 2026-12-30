import crypto from 'node:crypto';
import http from 'node:http';
import { parseManualCookieString } from './scut.js';

const AUTH_COOKIE_NAME = 'scut_srv_auth';

export function timingSafeTokenEqual(provided, expected) {
  const a = Buffer.from(String(provided || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCookies(cookieHeader) {
  const out = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON 格式无效'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function renderAuthPageHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>SCUT 成绩推送 · 扫码续期</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f5f5f7; --card: #ffffff; --sub: #f2f2f7; --sep: rgba(60,60,67,0.12);
      --text: #1d1d1f; --muted: rgba(29,29,31,0.62);
      --blue: #007aff; --green: #34c759; --orange: #ff9500; --red: #ff3b30;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #1c1c1e; --card: #2c2c2e; --sub: #242426; --sep: rgba(255,255,255,0.1);
        --text: #f5f5f7; --muted: rgba(235,235,245,0.65); --blue: #0a84ff; --green: #30d158;
      }
    }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body {
      margin: 0; background: var(--bg); color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
      font-size: 14px; line-height: 1.5; padding: 16px 14px 40px;
    }
    .wrap { max-width: 560px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
    .sub { margin: 2px 0 0; font-size: 12.5px; color: var(--muted); }
    .card {
      background: var(--card); border: 1px solid var(--sep); border-radius: 14px;
      padding: 14px 16px; display: flex; flex-direction: column; gap: 12px;
    }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .pill {
      display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px;
      border-radius: 99px; font-size: 12px; font-weight: 600;
    }
    .pill.ok { background: rgba(52,199,89,0.16); color: var(--green); }
    .pill.warn { background: rgba(255,149,0,0.16); color: var(--orange); }
    .pill.busy { background: rgba(0,122,255,0.16); color: var(--blue); }
    .kv { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 10px; }
    .kv div { background: var(--sub); border-radius: 10px; padding: 9px 11px; }
    .kv span { display: block; font-size: 11px; color: var(--muted); }
    .kv strong { font-size: 13.5px; }
    .btns { display: flex; gap: 8px; flex-wrap: wrap; }
    button {
      border: 1px solid var(--sep); border-radius: 10px; padding: 9px 14px;
      background: var(--sub); color: var(--text); font: inherit; font-weight: 600;
      cursor: pointer; flex: 1; min-width: 110px; white-space: nowrap;
    }
    button.primary { background: var(--blue); color: #fff; border-color: transparent; }
    button.danger { color: var(--red); }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .qr-box {
      background: #ffffff; border-radius: 12px; padding: 12px; text-align: center;
      border: 1px solid var(--sep);
    }
    .qr-box img {
      max-width: 100%; height: auto; border-radius: 8px; display: block; margin: 0 auto;
      touch-action: manipulation;
    }
    .qr-box.full img { cursor: crosshair; }
    .hint { font-size: 12px; color: var(--muted); margin: 0; }
    .url-bar {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
      color: var(--muted); background: var(--sub); border-radius: 8px; padding: 6px 9px;
      word-break: break-all; margin: 0;
    }
    .logs { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; display: flex; flex-direction: column; gap: 5px; max-height: 200px; overflow-y: auto; }
    .log-item { border-bottom: 1px solid var(--sep); padding-bottom: 4px; color: var(--muted); }
    .log-item b { color: var(--text); font-weight: 600; }
    textarea {
      width: 100%; min-height: 68px; border-radius: 10px; border: 1px solid var(--sep);
      background: var(--sub); color: var(--text); padding: 8px 10px; font-family: monospace; font-size: 12px;
    }
    details summary { cursor: pointer; font-weight: 600; font-size: 13px; color: var(--muted); }
    .toast {
      position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%);
      background: rgba(29,29,31,0.92); color: #fff; padding: 9px 16px; border-radius: 99px;
      font-size: 12.5px; display: none; z-index: 99; max-width: 90vw; text-align: center;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div>
      <h1>SCUT 成绩云端监控</h1>
      <p class="sub">无密码安全模式 · WebVPN 按需扫码续期 · Bark 实时推送</p>
    </div>

    <section class="card">
      <div class="row">
        <strong id="semName">加载中...</strong>
        <span id="statePill" class="pill warn">检查中</span>
      </div>
      <div class="kv">
        <div><span>当前学期汇总</span><strong id="summaryText">—</strong></div>
        <div><span>下次定时查分</span><strong id="nextCheck">—</strong></div>
      </div>
      <div class="btns">
        <button id="startQrBtn" class="primary" type="button">启动扫码续期</button>
        <button id="pollBtn" type="button">立即查分</button>
        <button id="testBarkBtn" type="button">测试 Bark</button>
      </div>
    </section>

    <section id="qrCard" class="card" hidden>
      <div class="row">
        <strong>WebVPN 扫码登录</strong>
        <span id="qrStatusText" class="hint">准备中...</span>
      </div>
      <p id="qrUrlText" class="url-bar" hidden></p>
      <div id="qrBox" class="qr-box">
        <img id="qrImg" alt="WebVPN 登录二维码" />
      </div>
      <p id="qrTip" class="hint">
        iPhone 可长按二维码保存或识别，也可切换完整页面直接点击“扫码登录”标签。登录成功后服务器会自动关闭浏览器释放内存。
      </p>
      <div class="btns">
        <button id="toggleModeBtn" type="button">切换完整登录页</button>
        <button id="eduSsoBtn" type="button">跳转教务入口</button>
        <button id="reloadQrBtn" type="button">刷新页面</button>
        <button id="stopQrBtn" class="danger" type="button">关闭浏览器</button>
      </div>
    </section>

    <section class="card">
      <div class="row">
        <strong>近期运行日志</strong>
        <button id="clearSessionBtn" class="danger" style="flex:none;min-width:auto;padding:5px 11px;font-size:12px" type="button">清除会话</button>
      </div>
      <div id="logs" class="logs">暂无日志</div>
    </section>

    <section class="card">
      <details>
        <summary>备用方案：手动粘贴 Cookie 导入</summary>
        <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px">
          <p class="hint">若服务器禁用了无头浏览器，可在电脑登录 WebVPN 教务页后，从 DevTools 复制请求头中的 Cookie 粘贴到下方。</p>
          <textarea id="cookieInput" placeholder="_webvpn_key=...; JSESSIONID=..."></textarea>
          <button id="importCookieBtn" class="primary" type="button">校验并导入 Cookie</button>
        </div>
      </details>
    </section>
  </div>
  <div id="toast" class="toast"></div>

  <script>
    const $ = (id) => document.getElementById(id);
    let viewMode = 'auto'; // 'auto' | 'page'
    let qrTimer = null;

    function showToast(msg) {
      const el = $('toast');
      el.textContent = msg;
      el.style.display = 'block';
      clearTimeout(el._t);
      el._t = setTimeout(() => { el.style.display = 'none'; }, 3200);
    }

    function fmtTime(iso) {
      if (!iso) return '未安排';
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }

    async function api(path, opts = {}) {
      const resp = await fetch(path, {
        ...opts,
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || ('HTTP ' + resp.status));
      return data;
    }

    function stopQrPolling() {
      if (qrTimer) { clearInterval(qrTimer); qrTimer = null; }
    }

    async function refreshQrImage() {
      const img = $('qrImg');
      const url = '/api/auth/qr.png?mode=' + viewMode + '&t=' + Date.now();
      const resp = await fetch(url, { cache: 'no-store' });
      if (!resp.ok) return;
      const cropped = resp.headers.get('X-QR-Cropped') === '1';
      $('qrBox').className = 'qr-box' + (cropped ? '' : ' full');
      $('toggleModeBtn').textContent = viewMode === 'page' ? '自动裁切二维码' : '切换完整登录页';
      const blob = await resp.blob();
      const nextUrl = URL.createObjectURL(blob);
      if (img._blobUrl) URL.revokeObjectURL(img._blobUrl);
      img._blobUrl = nextUrl;
      img.src = nextUrl;
    }

    async function refreshState() {
      const data = await api('/api/status');
      const ov = data.overview;
      const qr = data.qr;

      $('semName').textContent = ov.semesterName;
      $('summaryText').textContent = ov.latestCount > 0
        ? (ov.latestCount + ' 门' + (ov.latestSummary ? ' · ' + ov.latestSummary : ''))
        : '尚无已拉取成绩';
      $('nextCheck').textContent = ov.pausedForAuth ? '已暂停（待扫码）' : fmtTime(ov.nextCheckAt);

      const pill = $('statePill');
      if (ov.pollingNow) {
        pill.className = 'pill busy'; pill.textContent = '查分中...';
      } else if (ov.pausedForAuth || !ov.hasSession) {
        pill.className = 'pill warn'; pill.textContent = '需要扫码续期';
      } else {
        pill.className = 'pill ok'; pill.textContent = '运行正常';
      }

      const qrActive = ['starting', 'waiting_scan', 'verifying'].includes(qr.state);
      $('qrCard').hidden = !qrActive;
      $('qrStatusText').textContent = qr.message;
      const urlEl = $('qrUrlText');
      if (qrActive && qr.currentUrl) {
        urlEl.hidden = false;
        urlEl.textContent = '当前页面：' + qr.currentUrl;
      } else {
        urlEl.hidden = true;
      }

      if (qrActive && !qrTimer) {
        await refreshQrImage();
        qrTimer = setInterval(() => {
          void refreshQrImage();
          void refreshState();
        }, 2200);
      } else if (!qrActive && qrTimer) {
        stopQrPolling();
        if (qr.state === 'success') showToast(qr.message);
      }

      const logsEl = $('logs');
      logsEl.innerHTML = ov.recentLogs.length
        ? ov.recentLogs.map((l) => '<div class="log-item"><b>[' + fmtTime(l.time) + ']</b> ' + l.message.replace(/</g, '&lt;') + '</div>').join('')
        : '暂无日志';
    }

    $('startQrBtn').onclick = async () => {
      $('startQrBtn').disabled = true;
      try {
        viewMode = 'auto';
        await api('/api/auth/start', { method: 'POST' });
        await refreshState();
        await refreshQrImage();
      } catch (e) { showToast(e.message); }
      finally { $('startQrBtn').disabled = false; }
    };

    $('stopQrBtn').onclick = async () => {
      await api('/api/auth/stop', { method: 'POST' });
      stopQrPolling();
      await refreshState();
      showToast('已关闭无头浏览器');
    };

    $('reloadQrBtn').onclick = async () => {
      try {
        await api('/api/auth/reload', { method: 'POST' });
        await refreshQrImage();
      } catch (e) { showToast(e.message); }
    };

    $('eduSsoBtn').onclick = async () => {
      try {
        viewMode = 'page';
        await api('/api/auth/edu-sso', { method: 'POST' });
        await refreshState();
        await refreshQrImage();
      } catch (e) { showToast(e.message); }
    };

    $('toggleModeBtn').onclick = async () => {
      viewMode = viewMode === 'page' ? 'auto' : 'page';
      await refreshQrImage();
    };

    $('qrImg').onclick = async (ev) => {
      if (!$('qrBox').classList.contains('full')) return;
      const rect = ev.target.getBoundingClientRect();
      const x = (ev.clientX - rect.left) / rect.width;
      const y = (ev.clientY - rect.top) / rect.height;
      try {
        await api('/api/auth/click', { method: 'POST', body: JSON.stringify({ x, y }) });
        await refreshQrImage();
      } catch (e) { showToast(e.message); }
    };

    $('pollBtn').onclick = async () => {
      $('pollBtn').disabled = true;
      try {
        const r = await api('/api/poll', { method: 'POST' });
        showToast(r.ok ? ('查询成功：共 ' + r.totalCount + ' 门，新增 ' + r.addedCount + ' 门') : (r.error || '查询未完成'));
        await refreshState();
      } catch (e) { showToast(e.message); }
      finally { $('pollBtn').disabled = false; }
    };

    $('testBarkBtn').onclick = async () => {
      try {
        await api('/api/test-bark', { method: 'POST' });
        showToast('测试推送已发送到 Bark');
      } catch (e) { showToast(e.message); }
    };

    $('clearSessionBtn').onclick = async () => {
      if (!confirm('确认清除服务端保存的 WebVPN Cookie 并暂停定时查分？')) return;
      await api('/api/auth/clear', { method: 'POST' });
      await refreshState();
      showToast('会话已清除');
    };

    $('importCookieBtn').onclick = async () => {
      const cookie = $('cookieInput').value.trim();
      if (!cookie) return showToast('请先粘贴 Cookie');
      $('importCookieBtn').disabled = true;
      try {
        const r = await api('/api/auth/import-cookie', { method: 'POST', body: JSON.stringify({ cookie }) });
        $('cookieInput').value = '';
        showToast('导入并验证成功（当前 ' + r.totalCount + ' 门课程）');
        await refreshState();
      } catch (e) { showToast(e.message); }
      finally { $('importCookieBtn').disabled = false; }
    };

    refreshState().catch((e) => showToast(e.message));
  </script>
</body>
</html>`;
}

export function createWebServer({ config, store, poller, qrAuth, bark }) {
  const htmlPage = renderAuthPageHtml();

  function isAuthorized(req, url) {
    const queryToken = url.searchParams.get('token');
    if (queryToken && timingSafeTokenEqual(queryToken, config.accessToken)) {
      return { ok: true, fromQuery: true };
    }
    const headerToken =
      req.headers['x-access-token'] ||
      String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (headerToken && timingSafeTokenEqual(headerToken, config.accessToken)) {
      return { ok: true, fromQuery: false };
    }
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[AUTH_COOKIE_NAME] && timingSafeTokenEqual(cookies[AUTH_COOKIE_NAME], config.accessToken)) {
      return { ok: true, fromQuery: false };
    }
    return { ok: false, fromQuery: false };
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/healthz') {
      return sendJson(res, 200, { ok: true });
    }

    const auth = isAuthorized(req, url);
    if (!auth.ok) {
      if (url.pathname.startsWith('/api/')) {
        return sendJson(res, 401, { error: '未授权访问，请携带有效 ACCESS_TOKEN' });
      }
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('401 Unauthorized — 请通过带 ?token=... 的专属链接访问。');
    }

    // Exchange `?token=...` into HttpOnly cookie and redirect to clean `/auth`
    if (auth.fromQuery && req.method === 'GET' && (url.pathname === '/' || url.pathname === '/auth')) {
      const secureFlag =
        config.publicUrl.startsWith('https://') ||
        req.headers['x-forwarded-proto'] === 'https'
          ? '; Secure'
          : '';
      res.writeHead(302, {
        Location: '/auth',
        'Set-Cookie': `${AUTH_COOKIE_NAME}=${encodeURIComponent(config.accessToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secureFlag}`,
        'Cache-Control': 'no-store'
      });
      return res.end();
    }

    try {
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/auth')) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        return res.end(htmlPage);
      }

      if (req.method === 'GET' && url.pathname === '/api/status') {
        return sendJson(res, 200, {
          overview: poller.getOverview(),
          qr: qrAuth.getStatus()
        });
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/start') {
        const status = await qrAuth.start();
        return sendJson(res, 200, status);
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/stop') {
        await qrAuth.stop();
        return sendJson(res, 200, qrAuth.getStatus());
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/reload') {
        const status = await qrAuth.reloadPage();
        return sendJson(res, 200, status);
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/edu-sso') {
        const status = await qrAuth.navigateToEduEntry();
        return sendJson(res, 200, status);
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/click') {
        const body = await readJsonBody(req);
        const status = await qrAuth.clickAt(Number(body.x || 0), Number(body.y || 0));
        return sendJson(res, 200, status);
      }

      if (req.method === 'GET' && url.pathname === '/api/auth/qr.png') {
        const mode = url.searchParams.get('mode') === 'page' ? 'page' : 'auto';
        const { buffer, cropped } = await qrAuth.captureScreenshot(mode);
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Cache-Control': 'no-store',
          'X-QR-Cropped': cropped ? '1' : '0'
        });
        return res.end(buffer);
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/import-cookie') {
        const body = await readJsonBody(req);
        const cookies = parseManualCookieString(body.cookie);
        if (cookies.length === 0) {
          return sendJson(res, 400, { error: '未能从输入中解析出有效 Cookie' });
        }
        const resPoll = await poller.handleRenewedSession(cookies);
        if (!resPoll.ok) {
          store.clearSession();
          return sendJson(res, 400, { error: resPoll.error || '导入的 Cookie 校验失败' });
        }
        return sendJson(res, 200, resPoll);
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/clear') {
        await qrAuth.stop();
        store.clearSession();
        poller.pausedForAuth = true;
        poller.stop();
        poller.recordLog('info', '已手动清除服务端 Cookie 并暂停定时查分');
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && url.pathname === '/api/poll') {
        const result = await poller.pollOnce({ trigger: 'manual' });
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && url.pathname === '/api/test-bark') {
        if (!bark.isConfigured()) {
          return sendJson(res, 400, { error: '未配置 BARK_URL 环境变量' });
        }
        await bark.sendTest();
        poller.recordLog('success', '已发送 Bark 测试通知');
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      return sendJson(res, 500, { error: err.message || String(err) });
    }
  });
}
