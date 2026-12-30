# SCUT 成绩助手（SCUT-Score-Assistant）

华南理工大学（SCUT）本科教务成绩监控与学业分析工具，包含两套可独立使用、历史基线互通的形态：

1. **Windows 桌面端（Tauri v2 + Rust + React）**：采用 **Apple macOS Sequoia（HIG）** 设计语言，编译产物为约 **9.6 MB 纯绿色单文件 `.exe`**，零外部 DLL 依赖，无需安装 Node.js 或 .NET 运行时。
2. **Linux 云端轻量推送版（[`server/`](./server/README.md)）**：面向校外 Linux 云服务器，仅保留 **WebVPN 定时查新成绩 + 过期按需手机扫码续期 + Bark 实时推送**，不存账号密码，平时纯 Node.js 原生 HTTP 轮询（空闲零浏览器内存占用）。

---

## 桌面端核心特性（v2.0.0）

- **双网络路由与智能登录闭环**：
  - 自动探测**校园网直连**（`jw2018.jw.scut.edu.cn`）与**校外 WebVPN**（`webvpn.scut.edu.cn`），同时可达时优先校园网直连；也支持在界面手动锁定网络路线。
  - 应用内嵌 WebView2 官方登录窗，**不保存账号密码**，完整兼容统一身份认证、企业微信/微信扫码与验证码。
  - **高速直查 + 静默续期 + 自动续跑**：优先复用会话 Cookie 由 Rust 异步直连查询；会话失效时自动尝试隐藏窗口静默续期；手动查分需要交互登录时自动弹出登录窗，认证通过后**自动关窗、聚焦主界面并续跑查询**；后台定时轮询遇失效或网络切换则静默暂停并按路线仅提醒一次。
  - 支持一键**切换账号**与**退出登录**（彻底清理浏览器会话与本地成绩缓存，防止串号）。
- **核心指标自由切换 & 全视图排序**：
  - 支持 **必修均分 / 全部均分 / 必修 GPA / 全部 GPA** 四种核心统计口径一键切换，并在总览、多学期成绩档案、学业分析折线图与交互式模拟器间全局联动。
  - 监控总览、成绩档案与学业分析全部表格均支持点击表头或排序下拉框按**成绩、绩点、学分、课程名称**升/降序排列。
- **进阶学业分析与多学期档案**：
  - **监控总览**：当前监控学期、定时状态与下次倒计时、网络路线一键重测、新出分高亮标注。
  - **成绩档案（二级学期目录）**：持久化本地多学期成绩，**重启秒开不空白**；支持一键同步全部学期、课程检索排序、课程性质筛选、展开课程详情（代码/类别/开课学院/教师/学位课/备注），以及导出 **Excel 兼容 CSV（UTF-8 BOM）**、**Markdown** 或复制纯文本。
  - **学业分析**：跨学期指标趋势折线图、成绩分段分布柱状图、课程性质学分构成，以及支持按课程性质/复选框/自定义模拟分数实时预览变化的 **成绩与 GPA 模拟器**。
- **后台常驻与多渠道推送**：
  - 原生 Windows 系统托盘常驻（菜单含打开窗口 / 立即查询 / 开关定时 / 退出），设置中可切换关闭行为（最小化到托盘或直接退出）、启动后最小化与**开机自动启动**。
  - 支持 **Windows 桌面通知**、**PushPlus 微信推送**、**Bark（iOS）** 以及 **自定义 Webhook（自动识别企业微信 / 钉钉 / 飞书 / 通用 JSON）**，推送汇总同步展示 `必修均分 XX.XX · 加权绩点 X.XXX（XX.X 学分）`，所有密钥均支持掩码防截屏与一键测试。
- **Apple macOS 浅/深双主题 & 智能双模式存储**：
  - 浅色 / 深色 / 跟随系统三主题即时切换，同步联动 Windows 原生标题栏明暗；左侧导航栏支持收起为极简图标栏（`Ctrl+B` / `Ctrl+\`）并持久化记忆。
  - **单文件独立模式（默认）**：单个 `SCUT-Score-Assistant.exe` 放桌面直接双击即可运行，配置与缓存存于 `%LOCALAPPDATA%\SCUT-Score-Assistant\`，不弄乱桌面，并自动非破坏性迁移旧版 `%APPDATA%\SCUTScoreChecker` 的配置与成绩历史以防重复推送。
  - **绿色便携模式**：在 `.exe` 同级目录放置 `config.json` 或新建空文件 `portable.flag`，所有配置、成绩档案与登录态均保存在同级目录，便于整文件夹迁移。

---

## Linux 云端推送版（`server/`）

适合部署在 7×24 小时运行的校外 Linux 云服务器（支持 Docker Compose 与 `systemd` 裸机部署）：

- 仅依赖 Node.js 20+ 与按需拉起的无头 Chromium（仅扫码时启动、校验通过后自动关闭释放内存）。
- 通过 `https://xsjw2018-jw.webvpn.scut.edu.cn/sso/driotlogin` 自动完成 WebVPN → 教务单点登录并识别教务首页 `index_initMenu.html`，`JSESSIONID` 过期时先尝试纯 HTTP 静默重握手。
- 与桌面端共享 `grade_history.json` 格式，详细部署说明见 [`server/README.md`](./server/README.md)。

---

## 本地开发与编译

环境要求：Node.js 20+、Rust 工具链、Visual Studio C++ Build Tools（Windows）。

```powershell
# 安装前端依赖
npm install

# 启动开发模式
npm run tauri:dev

# 运行 Rust 单元测试
cargo test --manifest-path src-tauri/Cargo.toml

# 运行云端服务端单元测试
npm --prefix server test

# 编译绿色单文件 exe（产物位于 src-tauri/target/release/SCUT-Score-Assistant.exe）
npm run tauri:build
```

## 隐私与安全

- 本工具仅请求华南理工大学教务系统与用户自行配置的推送服务，**不上传成绩到任何第三方服务器、不保存或记录统一身份认证密码**。
- 桌面端登录 Cookie 仅保存在本机隔离的 WebView2 数据目录中，点击“退出”或“切换账号”时会彻底清除全部浏览数据；云端服务端 Cookie 仅存于本地 `server/data/session.json`（`0600` 权限），续期页受独立 `ACCESS_TOKEN` 保护。
