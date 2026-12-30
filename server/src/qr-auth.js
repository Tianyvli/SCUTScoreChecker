import fs from 'node:fs';
import { WEBVPN, fetchScoresHttp, isGradePageUrl, looksLikeLogin } from './scut.js';

const VIEWPORT = { width: 1120, height: 760 };
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const SYSTEM_CHROMIUM_CANDIDATES = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];

function isUbuntuSnapStub(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 100 * 1024) return false;
    const head = fs.readFileSync(filePath, 'utf8').slice(0, 400);
    return head.includes('snap');
  } catch {
    return false;
  }
}

export function resolveChromiumExecutable(configuredPath = '') {
  if (configuredPath && fs.existsSync(configuredPath)) {
    return configuredPath;
  }
  for (const candidate of SYSTEM_CHROMIUM_CANDIDATES) {
    if (fs.existsSync(candidate) && !isUbuntuSnapStub(candidate)) return candidate;
  }
  return undefined;
}

export class QrAuthManager {
  constructor({ config, onRenewed, log = console.log }) {
    this.config = config;
    this.onRenewed = onRenewed;
    this.log = log;
    this.browser = null;
    this.context = null;
    this.page = null;
    this.watchTimer = null;
    this.deadlineTimer = null;
    this.hopAttempt = 0;
    this.lastHopAt = 0;
    this.gradeProbeFails = 0;
    this.gradePageOpened = false;
    this.autoTabClicked = false;
    this.probing = false;
    this.status = {
      state: 'idle', // idle | starting | waiting_scan | verifying | success | error
      message: '未启动扫码会话（空闲零内存占用）',
      currentUrl: '',
      qrDetected: false,
      startedAt: null,
      expiresAt: null,
      viewport: VIEWPORT
    };
  }

  getStatus() {
    return { ...this.status };
  }

  async start() {
    if (!this.config.enableBrowser) {
      throw new Error('当前实例已设置 ENABLE_BROWSER=false，请使用页面底部手动导入 Cookie');
    }

    if (this.browser && ['starting', 'waiting_scan', 'verifying'].includes(this.status.state)) {
      this._refreshDeadline();
      return this.getStatus();
    }

    await this.stop('正在重新启动扫码会话...');

    this.status = {
      state: 'starting',
      message: '正在按需启动无头浏览器并加载 WebVPN 登录页...',
      currentUrl: WEBVPN.loginUrl,
      qrDetected: false,
      startedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + this.config.authTimeoutSec * 1000).toISOString(),
      viewport: VIEWPORT
    };
    this.hopAttempt = 0;
    this.lastHopAt = 0;
    this.gradeProbeFails = 0;
    this.gradePageOpened = false;
    this.autoTabClicked = false;

    try {
      const { chromium } = await import('playwright-core');
      const executablePath = resolveChromiumExecutable(this.config.chromiumPath);
      this.browser = await chromium.launch({
        headless: true,
        executablePath,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-extensions',
          '--disable-background-networking',
          '--no-first-run',
          '--lang=zh-CN'
        ]
      });

      this.context = await this.browser.newContext({
        viewport: VIEWPORT,
        locale: 'zh-CN',
        timezoneId: 'Asia/Shanghai',
        userAgent: USER_AGENT
      });
      // Follow popup tabs opened by WebVPN portal resource cards (`target="_blank"`)
      this.context.on('page', (newPage) => {
        this.page = newPage;
        newPage.setViewportSize(VIEWPORT).catch(() => {});
      });
      this.page = await this.context.newPage();

      await this.page.goto(WEBVPN.loginUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });
      await this.page.waitForTimeout(1000);
      await this._tryActivateQrTab();

      this.status.state = 'waiting_scan';
      this.status.message = '请使用微信 / 企业微信扫描下方二维码登录 WebVPN';
      this.status.currentUrl = this.page.url();
      this.log(`[QR] 无头浏览器已启动，等待扫码（超时 ${this.config.authTimeoutSec}s）`);

      this._refreshDeadline();
      this._startWatcher();
      return this.getStatus();
    } catch (err) {
      const msg = `启动扫码浏览器失败：${err.message || err}`;
      this.log(`[QR] ${msg}`);
      await this.stop();
      this.status.state = 'error';
      this.status.message = msg;
      throw new Error(msg);
    }
  }

  _refreshDeadline() {
    if (this.deadlineTimer) clearTimeout(this.deadlineTimer);
    const ms = this.config.authTimeoutSec * 1000;
    this.status.expiresAt = new Date(Date.now() + ms).toISOString();
    this.deadlineTimer = setTimeout(() => {
      this.log('[QR] 扫码会话超时，自动关闭浏览器释放内存');
      void this.stop('扫码超时已自动关闭浏览器，如需登录请重新点击启动');
    }, ms);
  }

  async _tryActivateQrTab() {
    if (!this.page || this.autoTabClicked) return;
    this.autoTabClicked = true;
    try {
      // If a QR element is already visible, do not click tabs unnecessarily
      const existing = await this._findQrBoundingBox();
      if (existing) {
        this.status.qrDetected = true;
        return;
      }
      // Try common SCUT WebVPN / CAS QR login tab triggers
      const selectors = [
        'text=/扫码登录|二维码登录|微信登录|企业微信/',
        '[class*="qr" i][role="tab"]',
        '[id*="qr" i]',
        'a:has-text("扫码")',
        'button:has-text("扫码")',
        'li:has-text("扫码")'
      ];
      for (const sel of selectors) {
        const loc = this.page.locator(sel).first();
        if (await loc.isVisible({ timeout: 350 }).catch(() => false)) {
          await loc.click({ timeout: 1500 }).catch(() => {});
          await this.page.waitForTimeout(800);
          break;
        }
      }
    } catch {
      // Best-effort tab activation; user can always click via full-page remote view
    }
  }

  async _findQrBoundingBox() {
    if (!this.page) return null;

    const evaluateCandidates = async (frame) => {
      return frame
        .evaluate(() => {
          const results = [];
          const nodes = document.querySelectorAll('canvas, img, svg');
          for (const el of nodes) {
            const rect = el.getBoundingClientRect();
            if (rect.width < 110 || rect.height < 110 || rect.width > 460 || rect.height > 460) {
              continue;
            }
            const ratio = rect.width / rect.height;
            if (ratio < 0.8 || ratio > 1.25) continue;

            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
              continue;
            }

            const sig = [
              el.id,
              el.className?.toString?.() || '',
              el.getAttribute('alt') || '',
              el.getAttribute('src') || '',
              el.parentElement?.id || '',
              el.parentElement?.className?.toString?.() || ''
            ]
              .join(' ')
              .toLowerCase();

            let score = 10;
            if (/qr|qrcode|ewm|scan|weixin|wechat|wework|wwlogin|code/.test(sig)) score += 60;
            if (el.tagName === 'CANVAS') score += 25;
            if (el.tagName === 'IMG' && /^data:image\//.test(el.getAttribute('src') || '')) score += 20;
            if (rect.width >= 150 && rect.width <= 320) score += 15;

            results.push({
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height,
              score
            });
          }
          results.sort((a, b) => b.score - a.score);
          return results[0] || null;
        })
        .catch(() => null);
    };

    let best = null;
    for (const frame of this.page.frames()) {
      const candidate = await evaluateCandidates(frame);
      if (!candidate) continue;

      let absBox = { ...candidate };
      if (frame !== this.page.mainFrame()) {
        try {
          const frameEl = await frame.frameElement();
          const frameRect = await frameEl.boundingBox();
          if (!frameRect) continue;
          absBox.x += frameRect.x;
          absBox.y += frameRect.y;
          // Boost score for WeCom/WeChat/QR iframes
          if (/weixin|wechat|wwlogin|qr/i.test(frame.url())) {
            absBox.score += 35;
          }
        } catch {
          continue;
        }
      }

      if (!best || absBox.score > best.score) {
        best = absBox;
      }
    }

    if (!best || best.score < 35) return null;
    const pad = 16;
    const x = Math.max(0, Math.floor(best.x - pad));
    const y = Math.max(0, Math.floor(best.y - pad));
    const width = Math.min(VIEWPORT.width - x, Math.ceil(best.width + pad * 2));
    const height = Math.min(VIEWPORT.height - y, Math.ceil(best.height + pad * 2));
    return { x, y, width, height };
  }

  async captureScreenshot(mode = 'auto') {
    if (!this.page) {
      throw new Error('扫码浏览器未运行');
    }
    this._refreshDeadline();

    if (mode !== 'page') {
      const box = await this._findQrBoundingBox();
      if (box) {
        this.status.qrDetected = true;
        const buffer = await this.page.screenshot({ type: 'png', clip: box });
        return { buffer, cropped: true, box };
      }
    }

    this.status.qrDetected = false;
    const buffer = await this.page.screenshot({ type: 'png' });
    return { buffer, cropped: false, box: null };
  }

  async clickAt(normX, normY) {
    if (!this.page) throw new Error('扫码浏览器未运行');
    this._refreshDeadline();
    const x = Math.max(0, Math.min(VIEWPORT.width - 1, Math.round(normX * VIEWPORT.width)));
    const y = Math.max(0, Math.min(VIEWPORT.height - 1, Math.round(normY * VIEWPORT.height)));
    await this.page.mouse.click(x, y);
    await this.page.waitForTimeout(550);
    this.status.currentUrl = this.page.url();
    return this.getStatus();
  }

  async reloadPage() {
    if (!this.page) throw new Error('扫码浏览器未运行');
    this._refreshDeadline();
    this.autoTabClicked = false;
    await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
    await this.page.waitForTimeout(900);
    await this._tryActivateQrTab();
    this.status.currentUrl = this.page.url();
    return this.getStatus();
  }

  async navigateToEduEntry() {
    if (!this.page) throw new Error('扫码浏览器未运行');
    this._refreshDeadline();
    this.autoTabClicked = false;
    this.status.state = 'verifying';
    this.status.message = '正在通过统一认证单点入口 (/sso/driotlogin) 打开教务系统...';
    await this.page
      .goto(WEBVPN.eduSsoUrl, { waitUntil: 'domcontentloaded', timeout: 20000 })
      .catch(() => {});
    await this.page.waitForTimeout(1200);
    this.status.currentUrl = this.page.url();
    if (looksLikeLogin(this.status.currentUrl, '')) {
      await this._tryActivateQrTab();
      this.status.state = 'waiting_scan';
      this.status.message = '教务单点入口要求统一认证，请扫码确认登录';
    }
    return this.getStatus();
  }

  async _findWebVpnEduLink() {
    if (!this.page) return null;
    try {
      return await this.page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href]'));
        for (const a of links) {
          const href = a.href || '';
          if (/xsjw2018-jw\.webvpn\.scut\.edu\.cn/i.test(href)) {
            return href;
          }
        }
        return null;
      });
    } catch {
      return null;
    }
  }

  _startWatcher() {
    if (this.watchTimer) clearInterval(this.watchTimer);
    this.watchTimer = setInterval(() => {
      void this._tickWatch();
    }, 1200);
  }

  async _tickWatch() {
    if (!this.page || !this.context || this.probing) return;
    this.probing = true;
    try {
      const currentUrl = this.page.url();
      this.status.currentUrl = currentUrl;

      const cookies = await this.context.cookies();
      const hasVpnKey = cookies.some((c) => c.name === '_webvpn_key' && c.value);

      // 1. Once landed on any authenticated xsjw2018 /jwglxt/ page (including index_initMenu.html),
      //    immediately verify the grade query API with collected cookies!
      if (isGradePageUrl(currentUrl)) {
        this.status.state = 'verifying';
        this.status.message = '已进入教务系统，正在校验成绩接口 Cookie...';
        try {
          const { scores, updatedCookies } = await fetchScoresHttp(
            cookies,
            this.config.xnm,
            this.config.xqm
          );
          this.log(`[QR] 教务 Cookie 校验通过（当前学期 ${scores.length} 门课），立即关闭浏览器`);
          await this.stop();
          this.status.state = 'success';
          this.status.message = `扫码续期成功（已同步 ${scores.length} 门课程），浏览器已关闭`;
          if (this.onRenewed) {
            await this.onRenewed(updatedCookies, scores);
          }
        } catch (err) {
          this.gradeProbeFails += 1;
          this.log(`[QR] 教务页已打开，等待成绩接口就绪（第 ${this.gradeProbeFails} 次）：${err.message || err}`);
          // If index_initMenu.html requires opening the grade query menu once before POST works, do it once
          if (
            this.gradeProbeFails === 2 &&
            !this.gradePageOpened &&
            !currentUrl.toLowerCase().includes('cjcx_cxdgxscj')
          ) {
            this.gradePageOpened = true;
            this.log(`[QR] 尝试在已认证教务会话内打开成绩查询页预热：${WEBVPN.gradePageUrl}`);
            await this.page
              .goto(WEBVPN.gradePageUrl, { waitUntil: 'domcontentloaded', timeout: 20000 })
              .catch(() => {});
          }
        }
        return;
      }

      // 2. Right after WebVPN QR login succeeds (sitting on webvpn.scut.edu.cn portal),
      //    perform ordered one-shot SSO handoff via SCUT's verified `/sso/driotlogin` endpoint.
      if (hasVpnKey && !looksLikeLogin(currentUrl, '')) {
        let currentHost = '';
        try {
          currentHost = new URL(currentUrl).hostname.toLowerCase();
        } catch {}

        if (currentHost === 'webvpn.scut.edu.cn' && this.hopAttempt < 3) {
          const now = Date.now();
          if (this.lastHopAt > 0 && now - this.lastHopAt < 4000) return;
          this.lastHopAt = now;
          this.hopAttempt += 1;

          this.status.state = 'verifying';
          if (this.hopAttempt === 1) {
            this.status.message = 'WebVPN 已登录，正在通过教务单点入口 (/sso/driotlogin) 自动跳转...';
            this.log(`[QR] 检测到 _webvpn_key，跳转教务单点入口：${WEBVPN.eduSsoUrl}`);
            await this.page
              .goto(WEBVPN.eduSsoUrl, { waitUntil: 'domcontentloaded', timeout: 20000 })
              .catch(() => {});
          } else if (this.hopAttempt === 2) {
            const portalLink = await this._findWebVpnEduLink();
            const target = portalLink || WEBVPN.eduRootUrl;
            this.status.message = '正在尝试教务根入口跳转...';
            this.log(`[QR] 尝试教务根入口：${target}`);
            await this.page
              .goto(target, { waitUntil: 'domcontentloaded', timeout: 20000 })
              .catch(() => {});
          } else {
            this.status.message = '正在尝试教务主页 (index_initMenu.html)...';
            this.log(`[QR] 尝试教务主页：${WEBVPN.eduHomeUrl}`);
            await this.page
              .goto(WEBVPN.eduHomeUrl, { waitUntil: 'domcontentloaded', timeout: 20000 })
              .catch(() => {});
          }
          return;
        }
      }

      // 3. If CAS prompts for a second scan on sso.scut.edu.cn after WebVPN login, auto-focus its QR tab
      if (
        hasVpnKey &&
        (currentUrl.toLowerCase().includes('cas/login') || currentUrl.toLowerCase().includes('cas//login'))
      ) {
        if (this.status.state !== 'waiting_scan') {
          this.autoTabClicked = false;
          await this._tryActivateQrTab();
          this.status.state = 'waiting_scan';
          this.status.message = '教务统一认证页面已打开，请扫码确认进入教务系统';
        }
        return;
      }

      // 4. If ZFSOFT redirected to login_slogin.html after SSO attempt, try `/sso/driotlogin` once;
      //    if still on login_slogin.html, stop auto-jumping so user can inspect or click manually.
      if (hasVpnKey && currentUrl.toLowerCase().includes('login_slogin')) {
        if (this.hopAttempt < 2) {
          const now = Date.now();
          if (now - this.lastHopAt >= 3000) {
            this.lastHopAt = now;
            this.hopAttempt = 2;
            this.status.state = 'verifying';
            this.status.message = '正在通过统一认证单点登录 (/sso/driotlogin) 进入教务系统...';
            this.log(`[QR] 教务退回 login_slogin，自动跳转统一认证入口：${WEBVPN.eduSsoUrl}`);
            await this.page
              .goto(WEBVPN.eduSsoUrl, { waitUntil: 'domcontentloaded', timeout: 20000 })
              .catch(() => {});
            return;
          }
        } else {
          this.status.state = 'waiting_scan';
          this.status.message = '已停在教务登录页，可点“跳转教务入口”或在完整页手动点击';
        }
      }
    } finally {
      this.probing = false;
    }
  }

  async stop(message = '未启动扫码会话（空闲零内存占用）') {
    if (this.watchTimer) {
      clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
    if (this.deadlineTimer) {
      clearTimeout(this.deadlineTimer);
      this.deadlineTimer = null;
    }
    const browser = this.browser;
    this.browser = null;
    this.context = null;
    this.page = null;
    if (browser) {
      await browser.close().catch(() => {});
    }
    this.status.state = 'idle';
    this.status.message = message;
    this.status.qrDetected = false;
    this.status.expiresAt = null;
  }
}
