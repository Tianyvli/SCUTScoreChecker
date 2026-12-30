import fs from 'node:fs';
import path from 'node:path';
import { scoreIdentityKey } from './scut.js';
import { semesterKey } from './config.js';

function writeAtomicJson(filePath, data, mode = 0o600) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode });
  fs.renameSync(tmp, filePath);
}

function readJsonOr(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export class ServerStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.sessionFile = path.join(dataDir, 'session.json');
    this.historyFile = path.join(dataDir, 'grade_history.json');
    this.stateFile = path.join(dataDir, 'auth_state.json');
    this.latestScoresFile = path.join(dataDir, 'latest_scores.json');
  }

  /**
   * Stored cookies format:
   * { updatedAt: ISO, cookies: [{ name, value, domain, path, expires, httpOnly, secure }] }
   */
  loadSession() {
    const data = readJsonOr(this.sessionFile, null);
    if (!data || !Array.isArray(data.cookies)) {
      return { updatedAt: null, cookies: [] };
    }
    return data;
  }

  saveSession(cookies) {
    const payload = {
      updatedAt: new Date().toISOString(),
      cookies
    };
    writeAtomicJson(this.sessionFile, payload, 0o600);
    return payload;
  }

  clearSession() {
    if (fs.existsSync(this.sessionFile)) {
      fs.unlinkSync(this.sessionFile);
    }
  }

  loadAuthState() {
    const raw = readJsonOr(this.stateFile, {});
    return {
      hadValidSession: Boolean(raw.hadValidSession),
      expiryNotified: Boolean(raw.expiryNotified),
      lastValidAt: raw.lastValidAt || null,
      lastCheckedAt: raw.lastCheckedAt || null,
      lastError: raw.lastError || null
    };
  }

  saveAuthState(state) {
    writeAtomicJson(this.stateFile, state, 0o600);
  }

  loadLatestScores() {
    return readJsonOr(this.latestScoresFile, { updatedAt: null, semesterKey: null, scores: [] });
  }

  saveLatestScores(xnm, xqm, scores) {
    writeAtomicJson(
      this.latestScoresFile,
      {
        updatedAt: new Date().toISOString(),
        semesterKey: semesterKey(xnm, xqm),
        scores
      },
      0o600
    );
  }

  /**
   * 100% compatible with desktop app `grade_history.json`:
   * { "2025-12": ["2025|12|课程名|成绩", ...] }
   * First non-empty poll establishes baseline and returns [] (no initial spam).
   * Subsequent polls return strictly newly added/changed ScoreItems.
   */
  compareAndUpdateHistory(xnm, xqm, scores) {
    if (!Array.isArray(scores) || scores.length === 0) {
      return { added: [], baselineCreated: false };
    }
    const history = readJsonOr(this.historyFile, {});
    const key = semesterKey(xnm, xqm);
    const currentSet = new Set(scores.map((s) => scoreIdentityKey(s)));
    const sortedCurrent = Array.from(currentSet).sort();

    const prevList = Array.isArray(history[key]) ? history[key] : [];
    if (prevList.length === 0) {
      history[key] = sortedCurrent;
      writeAtomicJson(this.historyFile, history, 0o600);
      return { added: [], baselineCreated: true };
    }

    const prevSet = new Set(prevList);
    const addedKeys = new Set();
    for (const k of currentSet) {
      if (!prevSet.has(k)) addedKeys.add(k);
    }

    const changed = addedKeys.size > 0 || prevSet.size !== currentSet.size;
    if (changed) {
      history[key] = sortedCurrent;
      writeAtomicJson(this.historyFile, history, 0o600);
    }

    const added = scores.filter((item) => addedKeys.has(scoreIdentityKey(item)));
    return { added, baselineCreated: false };
  }
}
