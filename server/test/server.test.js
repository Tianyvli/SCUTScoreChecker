import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { BarkNotifier, buildNewScoresBarkPayload, normalizeBarkEndpoint } from '../src/bark.js';
import { loadConfig } from '../src/config.js';
import { ScorePoller } from '../src/poller.js';
import {
  WEBVPN,
  buildCookieHeaderForUrl,
  fetchScoresWithSilentRefresh,
  formatSemesterSummaryMetrics,
  isGradePageUrl,
  looksLikeLogin,
  mergeSetCookies,
  parseGradeJson,
  parseManualCookieString,
  scoreIdentityKey
} from '../src/scut.js';
import { ServerStore } from '../src/store.js';
import { createWebServer, timingSafeTokenEqual } from '../src/web.js';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'scut-srv-test-'));
}

test('parses ZFSOFT JSON and formats required-score + weighted GPA summary', () => {
  const raw = JSON.stringify({
    items: [
      {
        xnm: '2025',
        xqmmc: '2',
        kcmc: '微积分II',
        cj: '95',
        bfzcj: '95.00',
        jd: '4.00',
        xf: '5.0',
        kcxzmc: '必修课'
      },
      {
        xnm: '2025',
        xqmmc: '2',
        kcmc: '人工智能课程设计',
        cj: '良好',
        bfzcj: '85.00',
        jd: '3.70',
        xf: '1.0',
        kcxzmc: '必修课'
      },
      {
        xnm: '2025',
        xqmmc: '2',
        kcmc: '国家安全教育',
        cj: '通过',
        bfzcj: '80.00',
        jd: '3.00',
        xf: '1.0',
        kcxzmc: '第二课堂'
      }
    ]
  });

  const scores = parseGradeJson(raw, '2025', '12');
  assert.equal(scores.length, 3);
  assert.equal(scoreIdentityKey(scores[0]), '2025|12|微积分II|95');
  assert.equal(scores[1].percentageScore, 85);

  // Required weighted score = (5*95 + 1*85) / 6 = 93.33
  // Overall weighted GPA = (5*4.0 + 1*3.7 + 1*3.0) / 7 = 3.814
  const summary = formatSemesterSummaryMetrics(scores);
  assert.equal(summary, '必修均分 93.33 · 加权绩点 3.814（7.0 学分）');

  // Non-required semester falls back cleanly to 全部均分
  const electiveOnly = formatSemesterSummaryMetrics([scores[2]]);
  assert.equal(electiveOnly, '全部均分 80.00 · 加权绩点 3.000（1.0 学分）');

  const barkPayload = buildNewScoresBarkPayload('2025-2026学年 下学期', [scores[0]], scores);
  assert.equal(barkPayload.title, '新成绩：微积分II');
  assert.match(barkPayload.body, /必修均分 93\.33 · 加权绩点 3\.814（7\.0 学分）/);
});

test('cookie jar matches parent domain and host cookies & merges Set-Cookie', () => {
  const cookies = parseManualCookieString('_webvpn_key=vpn123; JSESSIONID=old_sid');
  const header = buildCookieHeaderForUrl(cookies, WEBVPN.gradeQueryUrl);
  assert.match(header, /_webvpn_key=vpn123/);
  assert.match(header, /JSESSIONID=old_sid/);

  const merged = mergeSetCookies(
    cookies,
    ['JSESSIONID=fresh_sid; Path=/; HttpOnly'],
    WEBVPN.gradePageUrl
  );
  const nextHeader = buildCookieHeaderForUrl(merged, WEBVPN.gradeQueryUrl);
  assert.match(nextHeader, /JSESSIONID=fresh_sid/);
  assert.match(nextHeader, /_webvpn_key=vpn123/);
});

test('fetchScoresWithSilentRefresh silently re-mints JSESSIONID via gradePageUrl before failing', async () => {
  let postCalls = 0;
  const mockFetch = async (url, init) => {
    const cookie = init?.headers?.Cookie || '';
    if (init?.method === 'POST') {
      postCalls += 1;
      if (cookie.includes('JSESSIONID=fresh_sid')) {
        return new Response(
          JSON.stringify({
            items: [
              { kcmc: '数字电子技术Ⅲ', cj: '95', bfzcj: '95', jd: '4.00', xf: '3.0', kcxzmc: '必修课' }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      // First POST sees expired JSESSIONID (empty ZFSOFT response)
      return new Response('', { status: 200, headers: { 'content-type': 'text/plain' } });
    }

    // Silent GET to eduSsoUrl redirects to index_initMenu.html and mints fresh JSESSIONID
    if (url === WEBVPN.eduSsoUrl) {
      assert.match(cookie, /_webvpn_key=valid_vpn_key/);
      return new Response('', {
        status: 302,
        headers: {
          location: WEBVPN.eduHomeUrl,
          'set-cookie': 'JSESSIONID=fresh_sid; Path=/; HttpOnly'
        }
      });
    }
    assert.equal(url, WEBVPN.eduHomeUrl);
    return new Response('<html><title>华南理工大学教学管理信息平台</title><script>var loginType="sso";</script></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' }
    });
  };

  assert.equal(
    isGradePageUrl('https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/xtgl/index_initMenu.html?jsdm=xs&_t=1797434989989&echarts=1'),
    true
  );
  assert.equal(
    isGradePageUrl('https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/xtgl/login_slogin.html'),
    false
  );
  assert.equal(
    looksLikeLogin('https://sso-443.webvpn.scut.edu.cn/cas//login?service=foo', ''),
    true
  );
  assert.equal(
    looksLikeLogin(
      'https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/xtgl/index_initMenu.html?jsdm=xs&_t=1797434989989&echarts=1',
      '<script>var isLogin=true;</script>'
    ),
    false
  );

  const initialCookies = parseManualCookieString('_webvpn_key=valid_vpn_key; JSESSIONID=expired');
  const { scores, updatedCookies } = await fetchScoresWithSilentRefresh(
    initialCookies,
    '2025',
    '12',
    mockFetch
  );
  assert.equal(postCalls, 2);
  assert.equal(scores.length, 1);
  assert.equal(scores[0].courseName, '数字电子技术Ⅲ');
  assert.match(buildCookieHeaderForUrl(updatedCookies, WEBVPN.gradeQueryUrl), /JSESSIONID=fresh_sid/);
});

test('ServerStore grade_history baselines first poll and detects only new scores', () => {
  const dir = makeTempDir();
  try {
    const store = new ServerStore(dir);
    const s1 = { xnm: '2025', xqm: '12', courseName: '微积分II', score: '95', gradePoint: '4.0', credit: '5.0' };
    const s2 = { xnm: '2025', xqm: '12', courseName: '机器学习', score: '93', gradePoint: '4.0', credit: '3.0' };

    const r1 = store.compareAndUpdateHistory('2025', '12', [s1]);
    assert.equal(r1.baselineCreated, true);
    assert.equal(r1.added.length, 0);

    const r2 = store.compareAndUpdateHistory('2025', '12', [s1]);
    assert.equal(r2.baselineCreated, false);
    assert.equal(r2.added.length, 0);

    const r3 = store.compareAndUpdateHistory('2025', '12', [s1, s2]);
    assert.equal(r3.added.length, 1);
    assert.equal(r3.added[0].courseName, '机器学习');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BarkNotifier normalizes key/URL and includes clickable renew URL on auth expiry', async () => {
  assert.equal(normalizeBarkEndpoint('MyKey123'), 'https://api.day.app/MyKey123');
  assert.equal(normalizeBarkEndpoint('https://bark.my.com/key/'), 'https://bark.my.com/key');

  const sent = [];
  const notifier = new BarkNotifier(
    { barkUrl: 'MyKey123', barkGroup: 'SCUT成绩助手', barkSound: 'bell' },
    async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ code: 200, message: 'success' }), { status: 200 });
    }
  );

  await notifier.sendAuthExpired('https://score.example.com/auth?token=abc');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.day.app/MyKey123');
  assert.equal(sent[0].body.url, 'https://score.example.com/auth?token=abc');
  assert.equal(sent[0].body.sound, 'bell');
  assert.equal(sent[0].body.level, 'timeSensitive');
});

test('ScorePoller sends Bark expiry alert at most once and resumes after renewal', async () => {
  const dir = makeTempDir();
  try {
    const config = loadConfig(
      {
        DATA_DIR: dir,
        XNM: '2025',
        XQM: '12',
        BARK_URL: 'DemoKey',
        ACCESS_TOKEN: 'poller_test_token_999',
        PUBLIC_URL: 'https://score.example.com'
      },
      dir
    );
    const store = new ServerStore(dir);
    const barkEvents = [];
    const bark = new BarkNotifier(config, async (_u, init) => {
      barkEvents.push(JSON.parse(init.body));
      return new Response('{"code":200}', { status: 200 });
    });

    const poller = new ScorePoller({ config, store, bark, log: () => {} });
    const initial = [
      { xnm: '2025', xqm: '12', courseName: '微积分II', score: '95', percentageScore: 95, gradePoint: '4.0', credit: '5.0', courseNature: '必修课' }
    ];
    await poller.handleRenewedSession(parseManualCookieString('_webvpn_key=ok; JSESSIONID=s1'), initial);
    // Renewal confirmation sent, baseline created without spamming initial grade
    assert.equal(barkEvents.length, 1);
    assert.match(barkEvents[0].title, /续期成功/);

    // Subsequent renewal with 1 new course pushes the exact new course
    const updated = [
      ...initial,
      { xnm: '2025', xqm: '12', courseName: '数字电子技术Ⅲ', score: '95', percentageScore: 95, gradePoint: '4.0', credit: '3.0', courseNature: '必修课' }
    ];
    await poller.handleRenewedSession(parseManualCookieString('_webvpn_key=ok; JSESSIONID=s2'), updated);
    const scorePush = barkEvents.find((e) => e.title === '新成绩：数字电子技术Ⅲ');
    assert.ok(scorePush);
    assert.match(scorePush.body, /必修均分 95\.00 · 加权绩点 4\.000（8\.0 学分）/);
    poller.stop();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Web server enforces ACCESS_TOKEN, exchanges query token to HttpOnly cookie, and exposes /healthz', async () => {
  const dir = makeTempDir();
  const config = loadConfig(
    {
      DATA_DIR: dir,
      XNM: '2025',
      XQM: '12',
      BARK_URL: 'DemoKey',
      ACCESS_TOKEN: 'super_secret_token_12345',
      PUBLIC_URL: 'https://score.example.com',
      PORT: '0'
    },
    dir
  );
  const store = new ServerStore(dir);
  const bark = new BarkNotifier(config, async () => new Response('{"code":200}', { status: 200 }));
  const poller = new ScorePoller({ config, store, bark, log: () => {} });
  const fakeQr = { getStatus: () => ({ state: 'idle', message: '空闲' }), stop: async () => {} };
  const server = createWebServer({ config, store, poller, qrAuth: fakeQr, bark });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. /healthz is open
    const h = await fetch(`${base}/healthz`);
    assert.equal(h.status, 200);
    assert.deepEqual(await h.json(), { ok: true });

    // 2. Unauthenticated access is blocked
    assert.equal((await fetch(`${base}/auth`)).status, 401);
    assert.equal((await fetch(`${base}/api/status`)).status, 401);
    assert.equal((await fetch(`${base}/auth?token=wrong`)).status, 401);
    assert.equal(timingSafeTokenEqual('abc', 'abd'), false);

    // 3. Valid ?token=... redirects 302 to clean /auth with HttpOnly cookie
    const rAuth = await fetch(`${base}/auth?token=${config.accessToken}`, { redirect: 'manual' });
    assert.equal(rAuth.status, 302);
    assert.equal(rAuth.headers.get('location'), '/auth');
    const setCookie = rAuth.headers.get('set-cookie') || '';
    assert.match(setCookie, /scut_srv_auth=/);
    assert.match(setCookie, /HttpOnly/);
    const cookiePair = setCookie.split(';')[0];

    // 4. Cookie grants access to /auth and /api/status
    const pageResp = await fetch(`${base}/auth`, { headers: { Cookie: cookiePair } });
    assert.equal(pageResp.status, 200);
    assert.match(await pageResp.text(), /SCUT 成绩云端监控/);

    const statusResp = await fetch(`${base}/api/status`, { headers: { Cookie: cookiePair } });
    assert.equal(statusResp.status, 200);
    const statusJson = await statusResp.json();
    assert.equal(statusJson.overview.semesterKey, '2025-12');
    assert.equal(statusJson.qr.state, 'idle');
  } finally {
    poller.stop();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
