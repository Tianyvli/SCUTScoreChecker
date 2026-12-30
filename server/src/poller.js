import {
  AuthRequiredError,
  NetworkError,
  fetchScoresWithSilentRefresh,
  formatSemesterSummaryMetrics
} from './scut.js';

export class ScorePoller {
  constructor({ config, store, bark, log = console.log }) {
    this.config = config;
    this.store = store;
    this.bark = bark;
    this.log = log;
    this.timer = null;
    this.running = false;
    this.pausedForAuth = false;
    this.nextCheckAt = null;
    this.logs = [];
  }

  recordLog(level, message) {
    const entry = { time: new Date().toISOString(), level, message };
    this.logs.push(entry);
    if (this.logs.length > 80) this.logs.shift();
    this.log(`[${level.toUpperCase()}] ${message}`);
  }

  getRenewUrl() {
    if (!this.config.publicUrl) return null;
    return `${this.config.publicUrl}/auth?token=${encodeURIComponent(this.config.accessToken)}`;
  }

  start() {
    if (this.timer) return;
    const session = this.store.loadSession();
    if (session.cookies.length === 0) {
      this.pausedForAuth = true;
      this.nextCheckAt = null;
      this.recordLog('warn', '尚未扫码登录，请打开手机续期页面扫码激活定时查分');
      return;
    }
    this.pausedForAuth = false;
    this._scheduleNext(5000); // Run initial check 5s after startup
  }

  stop() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.nextCheckAt = null;
  }

  _scheduleNext(delayMs = this.config.intervalMinutes * 60 * 1000) {
    if (this.timer) clearTimeout(this.timer);
    if (this.pausedForAuth) {
      this.nextCheckAt = null;
      return;
    }
    this.nextCheckAt = new Date(Date.now() + delayMs).toISOString();
    this.timer = setTimeout(() => {
      void this.pollOnce({ trigger: 'scheduled' });
    }, delayMs);
  }

  async handleRenewedSession(cookies, prefetchedScores = null) {
    this.store.saveSession(cookies);
    const authState = this.store.loadAuthState();
    authState.hadValidSession = true;
    authState.expiryNotified = false;
    authState.lastValidAt = new Date().toISOString();
    authState.lastError = null;
    this.store.saveAuthState(authState);

    this.pausedForAuth = false;

    if (Array.isArray(prefetchedScores)) {
      const outcome = await this._processScores(prefetchedScores, { notifyNew: true });
      if (this.bark.isConfigured()) {
        await this.bark
          .sendRenewSuccess(this.config.semesterName, prefetchedScores.length)
          .catch((e) => this.recordLog('warn', `发送续期成功 Bark 失败：${e.message}`));
      }
      this._scheduleNext();
      return outcome;
    }

    const res = await this.pollOnce({ trigger: 'renew' });
    if (res.ok && this.bark.isConfigured()) {
      await this.bark
        .sendRenewSuccess(this.config.semesterName, res.totalCount)
        .catch((e) => this.recordLog('warn', `发送续期成功 Bark 失败：${e.message}`));
    }
    return res;
  }

  async _processScores(scores, { notifyNew = true } = {}) {
    const { xnm, xqm, semesterName } = this.config;
    const now = new Date().toISOString();
    this.store.saveLatestScores(xnm, xqm, scores);

    const authState = this.store.loadAuthState();
    authState.hadValidSession = true;
    authState.expiryNotified = false;
    authState.lastValidAt = now;
    authState.lastCheckedAt = now;
    authState.lastError = null;
    this.store.saveAuthState(authState);

    const { added, baselineCreated } = this.store.compareAndUpdateHistory(xnm, xqm, scores);
    const summary = formatSemesterSummaryMetrics(scores);

    if (baselineCreated) {
      this.recordLog(
        'info',
        `首次基线建立：${semesterName} 共 ${scores.length} 门${summary ? `（${summary}）` : ''}，不发送初始刷屏通知`
      );
    } else if (added.length > 0) {
      const names = added.map((s) => s.courseName).join('、');
      this.recordLog('success', `发现 ${added.length} 门新成绩（${semesterName}）：${names}`);
      if (notifyNew && this.bark.isConfigured()) {
        try {
          await this.bark.sendNewScores(semesterName, added, scores);
          this.recordLog('success', `已通过 Bark 推送新成绩：${names}`);
        } catch (err) {
          this.recordLog('error', `Bark 新成绩推送失败：${err.message}`);
        }
      }
    } else {
      this.recordLog(
        'info',
        `查询完成：${semesterName} 共 ${scores.length} 门，暂无新增${summary ? `（${summary}）` : ''}`
      );
    }

    return { ok: true, totalCount: scores.length, addedCount: added.length, baselineCreated };
  }

  async pollOnce({ trigger = 'manual' } = {}) {
    if (this.running) {
      return { ok: false, error: '上一轮查询仍在进行中' };
    }
    this.running = true;
    try {
      const session = this.store.loadSession();
      if (!session.cookies.length) {
        this.pausedForAuth = true;
        this.nextCheckAt = null;
        return { ok: false, authExpired: true, error: '尚未扫码登录' };
      }

      const { scores, updatedCookies } = await fetchScoresWithSilentRefresh(
        session.cookies,
        this.config.xnm,
        this.config.xqm
      );

      this.store.saveSession(updatedCookies);
      this.pausedForAuth = false;
      const result = await this._processScores(scores, { notifyNew: true });
      this._scheduleNext();
      return result;
    } catch (err) {
      const authState = this.store.loadAuthState();
      authState.lastCheckedAt = new Date().toISOString();
      authState.lastError = err.message;

      if (err instanceof AuthRequiredError) {
        this.pausedForAuth = true;
        this.nextCheckAt = null;
        this.recordLog('warn', `${err.message}，定时查分已暂停`);

        const shouldNotify = authState.hadValidSession && !authState.expiryNotified;
        authState.hadValidSession = false;
        if (shouldNotify) {
          authState.expiryNotified = true;
          this.store.saveAuthState(authState);
          if (this.bark.isConfigured()) {
            try {
              await this.bark.sendAuthExpired(this.getRenewUrl());
              this.recordLog('warn', '已通过 Bark 发送扫码续期提醒');
            } catch (barkErr) {
              this.recordLog('error', `发送过期提醒 Bark 失败：${barkErr.message}`);
            }
          }
        } else {
          this.store.saveAuthState(authState);
        }
        return { ok: false, authExpired: true, error: err.message };
      }

      this.store.saveAuthState(authState);
      if (err instanceof NetworkError) {
        this.recordLog('warn', `${err.message}（不判定登录失效，下周期重试）`);
      } else {
        this.recordLog('error', `查分异常：${err.message}`);
      }
      if (trigger === 'scheduled' && !this.pausedForAuth) {
        this._scheduleNext();
      }
      return { ok: false, error: err.message };
    } finally {
      this.running = false;
    }
  }

  getOverview() {
    const authState = this.store.loadAuthState();
    const session = this.store.loadSession();
    const latest = this.store.loadLatestScores();
    const scores = Array.isArray(latest.scores) ? latest.scores : [];
    return {
      semesterKey: this.config.semesterKey,
      semesterName: this.config.semesterName,
      intervalMinutes: this.config.intervalMinutes,
      barkConfigured: this.bark.isConfigured(),
      hasSession: session.cookies.length > 0,
      sessionUpdatedAt: session.updatedAt,
      pausedForAuth: this.pausedForAuth,
      pollingNow: this.running,
      nextCheckAt: this.nextCheckAt,
      authState,
      latestCount: scores.length,
      latestUpdatedAt: latest.updatedAt,
      latestSummary: formatSemesterSummaryMetrics(scores),
      recentLogs: this.logs.slice(-20).reverse()
    };
  }
}
