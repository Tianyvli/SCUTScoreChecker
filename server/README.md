# SCUT 成绩云端推送服务（`server/`）

面向**校外 Linux 云服务器**的轻量级成绩监控推送服务，只保留核心能力：**WebVPN 定时查新成绩 + 过期按需手机扫码续期 + Bark 实时推送**。

## 核心特点

- **不存账号密码**：全程仅依赖 WebVPN 扫码登录获取的会话 Cookie（保存在 `data/session.json`，权限 `0600`）。
- **平时零浏览器开销**：常态下纯 Node.js 原生 HTTP 定时查分，常驻内存仅约 **20–30 MB**；遇到教务 `JSESSIONID` 过期但 `_webvpn_key` 仍有效时，会先走纯 HTTP 静默重握手自动续期，尽量不打扰你。
- **按需扫码续期（手机直达）**：
  - 仅在 WebVPN 登录态真正失效时发送**一次** Bark 通知；若配置了 `PUBLIC_URL`，在 iPhone 上点一下通知即可直接打开受令牌保护的扫码续期页面。
  - 点击“启动扫码续期”才临时拉起无头 Chromium，自动识别并裁切登录二维码（也支持切换完整登录页远程点击），扫码通过教务校验后**立刻关闭浏览器释放内存**（超时 180 秒也会自动关闭）。
- **推送格式与桌面端一致**：
  ```text
  新成绩：数字电子技术Ⅲ
  学期：2025-2026学年 下学期
  • 数字电子技术Ⅲ：95（绩点 4.00 / 3.0 学分）
  当前学期共 15 门，必修均分 91.62 · 加权绩点 3.861（37.0 学分）
  ```
- **100% 复用历史基线**：`data/grade_history.json` 格式与桌面端 `state/grade_history.json` 完全一致；首次部署也可直接启动（第一轮查分自动建基线，不会刷屏推送旧成绩）。

---

## 方式一：Docker 一键部署（推荐）

将整个 `server/` 目录上传到 Linux 服务器（例如 `/opt/scut-score-server`），执行：

```bash
cd /opt/scut-score-server
cp .env.example .env
nano .env   # 填入 BARK_URL、ACCESS_TOKEN、PUBLIC_URL、XNM、XQM
docker compose up -d --build
docker compose logs -f
```

> **国内云服务器构建加速提示**：`Dockerfile` 使用 Debian 系统包安装 `chromium`，避免拉取海外 Playwright 二进制超时；如果服务器 `apt` 较慢，可在 `Dockerfile` 的 `apt-get update` 前替换为清华/阿里云 Debian 源。

---

## 方式二：Linux 裸机 + `systemd` 部署（不用 Docker）

环境要求：Node.js 20+、系统 Chromium 与中文字体。

```bash
# Ubuntu / Debian
sudo apt update && sudo apt install -y chromium fonts-wqy-microhei

cd /opt/scut-score-server
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --omit=dev
cp .env.example .env
nano .env

# 注册开机自启服务
sudo cp scut-score-server.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now scut-score-server
sudo journalctl -u scut-score-server -f
```

---

## 首次激活与日常使用

1. 打开浏览器或手机访问：
   `http(s)://<你的服务器地址>/auth?token=<你的ACCESS_TOKEN>`
   （首次访问会自动把令牌写入 `HttpOnly` Cookie 并跳转为干净的 `/auth` 地址）。
2. 先点 **“测试 Bark”** 确认手机能收到推送。
3. 点 **“启动扫码续期”**：
   - iPhone 单机可**长按二维码保存/识别**，或用另一台设备微信/企业微信扫码；
   - 如果页面需要先点“扫码登录”标签，点下方 **“切换完整登录页”** 后直接点画面对应位置即可远程点击。
4. 扫码完成并校验通过后，浏览器自动关闭，你会立刻收到一条 **“SCUT 扫码续期成功”** 的 Bark 通知，之后服务器便开始按设定间隔后台自动查分。

> **安全建议**：如果长期暴露公网访问，建议配合 Nginx / Caddy 反代启用 HTTPS，并在防火墙中仅放行必要端口，切勿泄露 `ACCESS_TOKEN`。

---

## 本地运行单元测试

```bash
cd server
npm test
```
