export const WEBVPN = {
  loginUrl: 'https://webvpn.scut.edu.cn/',
  eduSsoUrl: 'https://xsjw2018-jw.webvpn.scut.edu.cn/sso/driotlogin',
  eduRootUrl: 'https://xsjw2018-jw.webvpn.scut.edu.cn/',
  eduHomeUrl: 'https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/xtgl/index_initMenu.html?jsdm=xs',
  gradePageUrl:
    'https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005&layout=default',
  gradeQueryUrl:
    'https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005',
  gradeOrigin: 'https://xsjw2018-jw.webvpn.scut.edu.cn'
};

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

export class AuthRequiredError extends Error {
  constructor(message = 'WebVPN 登录态已失效') {
    super(message);
    this.name = 'AuthRequiredError';
  }
}

export class NetworkError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NetworkError';
  }
}

export function scoreIdentityKey(item) {
  return [
    String(item.xnm ?? '').trim(),
    String(item.xqm ?? '').trim(),
    String(item.courseName ?? '').trim(),
    String(item.score ?? '').trim()
  ].join('|');
}

export function normalizeXqm(raw) {
  const s = String(raw ?? '').trim();
  if (['1', '3', '上', '上学期', '第一学期'].includes(s)) return '3';
  if (['2', '12', '下', '下学期', '第二学期'].includes(s)) return '12';
  if (['16', '短', '短学期', '第三学期'].includes(s)) return '16';
  return s;
}

export function parseNumericCredit(item) {
  const n = Number(String(item.credit ?? '').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseNumericGp(item) {
  const s = String(item.gradePoint ?? '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function parseNumericScore(item) {
  if (typeof item.percentageScore === 'number' && Number.isFinite(item.percentageScore)) {
    return item.percentageScore;
  }
  const trimmed = String(item.score ?? '').trim();
  const n = Number(trimmed);
  if (trimmed !== '' && Number.isFinite(n)) return n;
  switch (trimmed) {
    case '优秀':
    case '优':
      return 95;
    case '良好':
    case '良':
      return 85;
    case '中等':
    case '中':
      return 75;
    case '通过':
      return 80;
    case '及格':
    case '合格':
      return 65;
    case '不及格':
    case '不合格':
    case '不通过':
      return 0;
    default:
      return null;
  }
}

export function computeWeightedGpa(scores) {
  let sumW = 0;
  let sumC = 0;
  for (const s of scores) {
    const c = parseNumericCredit(s);
    const gp = parseNumericGp(s);
    if (c !== null && gp !== null) {
      sumW += c * gp;
      sumC += c;
    }
  }
  return sumC > 0 ? { gpa: sumW / sumC, credits: sumC } : null;
}

export function computeWeightedScore(scores, requiredOnly = false) {
  let sumW = 0;
  let sumC = 0;
  for (const s of scores) {
    if (requiredOnly && !String(s.courseNature ?? '').includes('必修')) {
      continue;
    }
    const c = parseNumericCredit(s);
    const sc = parseNumericScore(s);
    if (c !== null && sc !== null) {
      sumW += c * sc;
      sumC += c;
    }
  }
  return sumC > 0 ? { average: sumW / sumC, credits: sumC } : null;
}

export function formatSemesterSummaryMetrics(scores) {
  const req = computeWeightedScore(scores, true);
  const all = computeWeightedScore(scores, false);
  const gpa = computeWeightedGpa(scores);

  const scorePart = req
    ? `必修均分 ${req.average.toFixed(2)}`
    : all
      ? `全部均分 ${all.average.toFixed(2)}`
      : null;

  if (scorePart && gpa) {
    return `${scorePart} · 加权绩点 ${gpa.gpa.toFixed(3)}（${gpa.credits.toFixed(1)} 学分）`;
  }
  if (scorePart) return scorePart;
  if (gpa) return `加权绩点 ${gpa.gpa.toFixed(3)}（${gpa.credits.toFixed(1)} 学分）`;
  return '';
}

export function looksLikeLogin(url, text = '') {
  const lowerUrl = String(url || '').toLowerCase();
  const snippet = String(text).slice(0, 2000).toLowerCase();
  const combined = `${lowerUrl} ${snippet}`;
  return (
    combined.includes('cas/login') ||
    combined.includes('cas//login') ||
    combined.includes('login_slogin') ||
    combined.includes('users/sign_in') ||
    combined.includes('扫码登录') ||
    combined.includes('统一身份认证') ||
    combined.includes('会话已失效') ||
    combined.includes('请重新登录') ||
    (lowerUrl.includes('login') &&
      !lowerUrl.includes('cjcx') &&
      !lowerUrl.includes('index_initmenu'))
  );
}

export function isGradePageUrl(urlStr) {
  try {
    const parsed = new URL(urlStr);
    const expected = new URL(WEBVPN.gradeOrigin);
    if (
      parsed.protocol !== expected.protocol ||
      parsed.host.toLowerCase() !== expected.host.toLowerCase()
    ) {
      return false;
    }
    const lower = urlStr.toLowerCase();
    if (
      lower.includes('login_slogin') ||
      lower.includes('cas/login') ||
      lower.includes('cas//login')
    ) {
      return false;
    }
    return (
      lower.includes('cjcx_cxdgxscj') ||
      lower.includes('xtgl/index_initmenu') ||
      lower.includes('/jwglxt/')
    );
  } catch {
    return false;
  }
}

export function parseGradeJson(raw, fallbackXnm, fallbackXqm) {
  let root;
  try {
    root = JSON.parse(raw);
  } catch {
    throw new Error('成绩接口返回格式无效');
  }
  if (!root || typeof root !== 'object' || Array.isArray(root)) {
    throw new Error('成绩接口返回根对象无效');
  }
  if (root.items == null) return [];
  if (!Array.isArray(root.items)) {
    throw new Error('成绩 items 字段不是列表');
  }

  const out = [];
  for (const item of root.items) {
    if (!item || typeof item !== 'object') continue;
    const str = (k) => (item[k] == null ? '' : String(item[k]).trim());
    const courseName = str('kcmc');
    const score = str('cj');
    if (!courseName && !score) continue;

    let xnm = str('xnm');
    if (!/^\d{4}$/.test(xnm)) {
      const xnmmc = str('xnmmc');
      const m = /^(\d{4})/.exec(xnmmc);
      xnm = m ? m[1] : String(fallbackXnm);
    }

    let xqm = str('xqm');
    if (!['3', '12', '16'].includes(xqm)) {
      const fromMc = normalizeXqm(str('xqmmc') || xqm);
      xqm = ['3', '12', '16'].includes(fromMc) ? fromMc : String(fallbackXqm);
    }

    const bfz = Number(str('bfzcj'));
    const numCj = Number(score);
    const percentageScore =
      str('bfzcj') !== '' && Number.isFinite(bfz)
        ? bfz
        : score !== '' && Number.isFinite(numCj)
          ? numCj
          : null;

    out.push({
      xnm,
      xqm,
      courseName,
      score,
      percentageScore,
      gradePoint: str('jd'),
      credit: str('xf'),
      courseCode: str('kch') || str('kch_id'),
      courseNature: str('kcxzmc'),
      courseCategory: str('kclbmc'),
      examNature: str('ksxz'),
      department: str('kkbmmc')
    });
  }
  return out;
}

/**
 * Matches cookies from a saved cookie list against a target URL (domain + path matching).
 */
export function buildCookieHeaderForUrl(cookies, targetUrl) {
  let host;
  let pathname;
  try {
    const u = new URL(targetUrl);
    host = u.hostname.toLowerCase();
    pathname = u.pathname || '/';
  } catch {
    return '';
  }

  const nowSec = Date.now() / 1000;
  const matched = new Map();

  for (const c of cookies || []) {
    if (!c || !c.name || !c.value) continue;
    if (typeof c.expires === 'number' && c.expires > 0 && c.expires < nowSec) continue;

    const domain = String(c.domain || '').toLowerCase();
    const cleanDomain = domain.startsWith('.') ? domain.slice(1) : domain;
    const domainOk =
      !cleanDomain ||
      host === cleanDomain ||
      (domain.startsWith('.') && host.endsWith(`.${cleanDomain}`)) ||
      host.endsWith(`.${cleanDomain}`);
    if (!domainOk) continue;

    const cookiePath = c.path || '/';
    if (!pathname.startsWith(cookiePath)) continue;

    // Prefer host-exact cookies over parent domain cookies with the same name
    const existing = matched.get(c.name);
    if (!existing || (host === cleanDomain && existing.domain !== host)) {
      matched.set(c.name, { value: c.value, domain: cleanDomain });
    }
  }

  return Array.from(matched.entries())
    .map(([name, info]) => `${name}=${info.value}`)
    .join('; ');
}

export function parseManualCookieString(rawHeader) {
  const out = [];
  for (const part of String(rawHeader || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!name || !value) continue;
    const domain =
      name === '_webvpn_key' || name === 'webvpn_username'
        ? '.webvpn.scut.edu.cn'
        : 'xsjw2018-jw.webvpn.scut.edu.cn';
    out.push({ name, value, domain, path: '/' });
  }
  return out;
}

export function mergeSetCookies(existingCookies, setCookieHeaders, responseUrl) {
  const host = new URL(responseUrl).hostname.toLowerCase();
  const map = new Map();
  for (const c of existingCookies || []) {
    map.set(`${c.domain || ''}|${c.path || '/'}|${c.name}`, { ...c });
  }

  for (const header of setCookieHeaders || []) {
    const parts = String(header).split(';').map((s) => s.trim());
    if (!parts[0]) continue;
    const eq = parts[0].indexOf('=');
    if (eq <= 0) continue;
    const name = parts[0].slice(0, eq).trim();
    const value = parts[0].slice(eq + 1).trim();

    let domain = host;
    let cookiePath = '/';
    let expires = -1;

    for (const attr of parts.slice(1)) {
      const [ak, ...av] = attr.split('=');
      const key = ak.trim().toLowerCase();
      const val = av.join('=').trim();
      if (key === 'domain' && val) domain = val.toLowerCase();
      else if (key === 'path' && val) cookiePath = val;
      else if (key === 'max-age') {
        const sec = Number(val);
        if (Number.isFinite(sec)) expires = Date.now() / 1000 + sec;
      } else if (key === 'expires') {
        const ms = Date.parse(val);
        if (!Number.isNaN(ms)) expires = ms / 1000;
      }
    }

    const slot = `${domain}|${cookiePath}|${name}`;
    if (!value) {
      map.delete(slot);
    } else {
      map.set(slot, { name, value, domain, path: cookiePath, expires });
    }
  }

  return Array.from(map.values());
}

function getSetCookies(headers) {
  if (typeof headers.getSetCookie === 'function') {
    return headers.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

/**
 * Pure-HTTP silent session handshake: if `_webvpn_key` is still valid while教务 `JSESSIONID` expired,
 * following redirects from `gradePageUrl` silently mints a fresh `JSESSIONID` without spawning Chromium.
 */
export async function trySilentHttpRefresh(cookies, fetchImpl = fetch) {
  const hasVpnKey = (cookies || []).some(
    (c) => c.name === '_webvpn_key' && String(c.value || '').trim().length > 0
  );
  if (!hasVpnKey) return null;

  const entryUrls = [WEBVPN.eduSsoUrl, WEBVPN.eduHomeUrl, WEBVPN.gradePageUrl];

  for (const startUrl of entryUrls) {
    let jar = [...cookies];
    let url = startUrl;

    for (let hop = 0; hop < 10; hop += 1) {
      const cookieHeader = buildCookieHeaderForUrl(jar, url);
      let resp;
      try {
        resp = await fetchImpl(url, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(12000),
          headers: {
            Cookie: cookieHeader,
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
          }
        });
      } catch {
        break;
      }

      jar = mergeSetCookies(jar, getSetCookies(resp.headers), url);

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) break;
        url = new URL(loc, url).toString();
        if (url.toLowerCase().includes('login_slogin')) break;
        continue;
      }

      if (isGradePageUrl(url) && resp.status === 200) {
        const html = await resp.text();
        if (!looksLikeLogin(url, html)) {
          return jar;
        }
      }
      break;
    }
  }

  return null;
}

export async function fetchScoresHttp(cookies, xnm, xqm, fetchImpl = fetch) {
  const cookieHeader = buildCookieHeaderForUrl(cookies, WEBVPN.gradeQueryUrl);
  if (!cookieHeader) {
    throw new AuthRequiredError('尚未导入有效的 WebVPN 会话 Cookie');
  }

  const form = new URLSearchParams({
    xnm: String(xnm),
    xqm: String(xqm),
    _search: 'false',
    nd: String(Date.now()),
    'queryModel.showCount': '200',
    'queryModel.currentPage': '1',
    'queryModel.sortName': '',
    'queryModel.sortOrder': 'asc',
    time: '0'
  });

  let resp;
  try {
    resp = await fetchImpl(WEBVPN.gradeQueryUrl, {
      method: 'POST',
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
      headers: {
        Cookie: cookieHeader,
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Referer: WEBVPN.gradePageUrl,
        'User-Agent': USER_AGENT
      },
      body: form.toString()
    });
  } catch (err) {
    throw new NetworkError(`请求 WebVPN 教务接口失败：${err.message || err}`);
  }

  const text = await resp.text();
  const finalUrl = resp.url || WEBVPN.gradeQueryUrl;
  const contentType = (resp.headers.get('content-type') || '').toLowerCase();

  if (
    [401, 403, 901].includes(resp.status) ||
    text.trim() === '' ||
    looksLikeLogin(finalUrl, text)
  ) {
    throw new AuthRequiredError('WebVPN 登录态已失效或需要重新扫码');
  }

  try {
    const updatedCookies = mergeSetCookies(cookies, getSetCookies(resp.headers), finalUrl);
    const scores = parseGradeJson(text, xnm, xqm);
    return { scores, updatedCookies };
  } catch (err) {
    if (
      contentType.includes('text/html') ||
      text.trimStart().startsWith('<') ||
      text.trim().toLowerCase() === 'null'
    ) {
      throw new AuthRequiredError('教务系统返回了登录页或会话已失效');
    }
    throw new Error(`解析成绩 JSON 失败：${err.message}`);
  }
}

export async function fetchScoresWithSilentRefresh(cookies, xnm, xqm, fetchImpl = fetch) {
  try {
    return await fetchScoresHttp(cookies, xnm, xqm, fetchImpl);
  } catch (err) {
    if (!(err instanceof AuthRequiredError)) throw err;
    const refreshed = await trySilentHttpRefresh(cookies, fetchImpl);
    if (!refreshed) throw err;
    return await fetchScoresHttp(refreshed, xnm, xqm, fetchImpl);
  }
}
