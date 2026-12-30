import path from 'node:path';
import { BarkNotifier } from './bark.js';
import { SERVER_ROOT, loadConfig, loadDotEnv } from './config.js';
import { ScorePoller } from './poller.js';
import { QrAuthManager } from './qr-auth.js';
import { ServerStore } from './store.js';
import { createWebServer } from './web.js';

loadDotEnv(path.join(SERVER_ROOT, '.env'));

const config = loadConfig();
const store = new ServerStore(config.dataDir);
const bark = new BarkNotifier({
  barkUrl: config.barkUrl,
  barkGroup: config.barkGroup,
  barkSound: config.barkSound
});

const poller = new ScorePoller({ config, store, bark });
const qrAuth = new QrAuthManager({
  config,
  onRenewed: async (cookies, scores) => {
    await poller.handleRenewedSession(cookies, scores);
  }
});

const server = createWebServer({ config, store, poller, qrAuth, bark });

server.listen(config.port, config.host, () => {
  console.log('=======================================================');
  console.log('SCUT 成绩云端推送服务已启动（WebVPN 无密码扫码续期 + Bark）');
  console.log(`监控学期：${config.semesterName} (${config.semesterKey})`);
  console.log(`轮询间隔：每 ${config.intervalMinutes} 分钟`);
  console.log(`Bark 推送：${bark.isConfigured() ? '已配置' : '未配置（请设置 BARK_URL）'}`);
  console.log(`监听地址：http://${config.host}:${config.port}`);
  if (config.tokenGenerated) {
    console.log(`自动生成访问令牌（已保存至 ${path.join(config.dataDir, 'access-token.txt')}）：${config.accessToken}`);
  }
  const base = config.publicUrl || `http://<你的服务器IP>:${config.port}`;
  console.log(`扫码续期页：${base}/auth?token=${config.accessToken}`);
  console.log('=======================================================');
  poller.start();
});

async function shutdown(signal) {
  console.log(`[SYS] 收到 ${signal}，正在清理浏览器并退出...`);
  poller.stop();
  await qrAuth.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
