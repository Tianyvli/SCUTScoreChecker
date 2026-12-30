import { formatSemesterSummaryMetrics } from './scut.js';

export function normalizeBarkEndpoint(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('未配置 BARK_URL');
  }
  if (/^https?:\/\//i.test(trimmed)) {
    new URL(trimmed);
    return trimmed;
  }
  return `https://api.day.app/${trimmed}`;
}

export function buildNewScoresBarkPayload(semesterName, newScores, allScores) {
  const names = newScores.map((s) => s.courseName).join('、');
  const title = `新成绩：${names}`;
  const lines = [`学期：${semesterName}`];
  for (const s of newScores) {
    lines.push(`• ${s.courseName}：${s.score}（绩点 ${s.gradePoint || '-'} / ${s.credit || '-'} 学分）`);
  }
  const summaryMetrics = formatSemesterSummaryMetrics(allScores);
  if (summaryMetrics) {
    lines.push(`当前学期共 ${allScores.length} 门，${summaryMetrics}`);
  }
  return { title, body: lines.join('\n') };
}

export class BarkNotifier {
  constructor({ barkUrl, barkGroup = 'SCUT成绩助手', barkSound = '' }, fetchImpl = fetch) {
    this.barkUrl = barkUrl;
    this.barkGroup = barkGroup;
    this.barkSound = barkSound;
    this.fetchImpl = fetchImpl;
  }

  isConfigured() {
    return Boolean(String(this.barkUrl || '').trim());
  }

  async send({ title, body, url = null, level = null }) {
    const endpoint = normalizeBarkEndpoint(this.barkUrl);
    const payload = {
      title,
      body,
      group: this.barkGroup || 'SCUT成绩助手'
    };
    if (this.barkSound) payload.sound = this.barkSound;
    if (url) payload.url = url;
    if (level) payload.level = level;

    const resp = await this.fetchImpl(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(12000),
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload)
    });

    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`Bark HTTP ${resp.status}: ${text.slice(0, 120)}`);
    }
    try {
      const parsed = JSON.parse(text);
      if (parsed.code !== undefined && parsed.code !== 200) {
        throw new Error(`Bark 返回错误：${parsed.message || text}`);
      }
      return parsed;
    } catch (err) {
      if (err.message.startsWith('Bark 返回错误')) throw err;
      return { code: 200, message: 'ok' };
    }
  }

  async sendNewScores(semesterName, newScores, allScores) {
    const { title, body } = buildNewScoresBarkPayload(semesterName, newScores, allScores);
    return this.send({ title, body, level: 'timeSensitive' });
  }

  async sendAuthExpired(renewUrl) {
    const body = renewUrl
      ? 'WebVPN 定时查分已暂停，点击本通知即可打开手机扫码页面完成续期。'
      : 'WebVPN 定时查分已暂停，请打开服务端扫码续期页面重新扫码登录。';
    return this.send({
      title: 'SCUT 登录态已失效，请扫码续期',
      body,
      url: renewUrl || null,
      level: 'timeSensitive'
    });
  }

  async sendRenewSuccess(semesterName, count) {
    return this.send({
      title: 'SCUT 扫码续期成功',
      body: `已验证 ${semesterName}（当前 ${count} 门课程），后台定时查分已自动恢复。`
    });
  }

  async sendTest() {
    return this.send({
      title: 'SCUT 成绩服务端 · 测试推送',
      body: 'Bark 推送配置正常，发现新成绩或需要扫码续期时将第一时间提醒你。'
    });
  }
}
