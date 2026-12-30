import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..');

export function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

export function currentAcademicYear(now = new Date()) {
  const shanghai = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }));
  const y = shanghai.getFullYear();
  const m = shanghai.getMonth() + 1;
  return m >= 9 ? String(y) : String(y - 1);
}

export function defaultSemesterXqm(now = new Date()) {
  const shanghai = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }));
  const m = shanghai.getMonth() + 1;
  return m >= 2 && m <= 8 ? '12' : '3';
}

export function semesterLabel(xnm, xqm) {
  const y = Number(xnm);
  const yearPart = Number.isFinite(y) && y > 1900 ? `${y}-${y + 1}学年` : `${xnm}学年`;
  const termPart = xqm === '3' ? '上学期' : xqm === '12' ? '下学期' : xqm === '16' ? '短学期' : xqm;
  return `${yearPart} ${termPart}`;
}

export function semesterKey(xnm, xqm) {
  return `${String(xnm).trim()}-${String(xqm).trim()}`;
}

function ensureAccessToken(dataDir, envToken) {
  const trimmed = (envToken || '').trim();
  if (trimmed.length >= 8) {
    return { token: trimmed, generated: false };
  }
  const tokenFile = path.join(dataDir, 'access-token.txt');
  if (fs.existsSync(tokenFile)) {
    const saved = fs.readFileSync(tokenFile, 'utf8').trim();
    if (saved.length >= 8) {
      return { token: saved, generated: false };
    }
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const generated = crypto.randomBytes(18).toString('hex');
  fs.writeFileSync(tokenFile, `${generated}\n`, { mode: 0o600 });
  return { token: generated, generated: true };
}

export function loadConfig(env = process.env, rootDir = SERVER_ROOT) {
  const dataDir = path.resolve(rootDir, env.DATA_DIR || './data');
  fs.mkdirSync(dataDir, { recursive: true });

  const xnm = (env.XNM || currentAcademicYear()).trim();
  const xqm = (env.XQM || defaultSemesterXqm()).trim();
  if (!/^\d{4}$/.test(xnm)) {
    throw new Error(`无效学年 XNM="${xnm}"（应为 4 位数字，如 2025）`);
  }
  if (!['3', '12', '16'].includes(xqm)) {
    throw new Error(`无效学期 XQM="${xqm}"（应为 3=上学期 / 12=下学期 / 16=短学期）`);
  }

  const intervalMinutes = Number(env.INTERVAL_MINUTES || 15);
  if (!Number.isFinite(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 1440) {
    throw new Error(`无效轮询间隔 INTERVAL_MINUTES="${env.INTERVAL_MINUTES}"（须在 5–1440 之间）`);
  }

  const port = Number(env.PORT || 8788);
  const host = (env.HOST || '0.0.0.0').trim();
  const publicUrl = (env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const barkUrl = (env.BARK_URL || '').trim();
  const barkGroup = (env.BARK_GROUP || 'SCUT成绩助手').trim();
  const barkSound = (env.BARK_SOUND || '').trim();
  const authTimeoutSec = Math.max(60, Math.min(600, Number(env.AUTH_TIMEOUT_SEC || 180)));
  const enableBrowser = (env.ENABLE_BROWSER || 'true').toLowerCase() !== 'false';
  const chromiumPath = (env.CHROMIUM_PATH || '').trim();

  const { token: accessToken, generated: tokenGenerated } = ensureAccessToken(
    dataDir,
    env.ACCESS_TOKEN
  );

  return {
    dataDir,
    xnm,
    xqm,
    semesterKey: semesterKey(xnm, xqm),
    semesterName: semesterLabel(xnm, xqm),
    intervalMinutes,
    port,
    host,
    publicUrl,
    barkUrl,
    barkGroup,
    barkSound,
    accessToken,
    tokenGenerated,
    authTimeoutSec,
    enableBrowser,
    chromiumPath
  };
}
