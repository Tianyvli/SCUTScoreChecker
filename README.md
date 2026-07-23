# SCUT 成绩定时查询

面向 Windows 10/11 x64 的轻量桌面应用。应用会自动检测当前网络，在校园网内直连教务系统，在其他网络使用 WebVPN；两种登录都在应用内 WebView2 窗口完成，并复用对应会话查询华南理工大学教务成绩。发现新成绩时可发送 PushPlus 微信提醒和 Windows 桌面通知。

## 网络路由

- 校园网直连：`http://jw2018.jw.scut.edu.cn`
- 校外网络：`https://webvpn.scut.edu.cn/`
- 启动、登录、立即查询和每次定时查询前都会重新检测网络。
- 两个入口都可用时优先使用校园网直连。
- 网络暂时不可用不会判定 Cookie 失效，定时器会在下一周期重试。
- 网络切换到尚未登录的入口时会暂停定时查询，并发送一次桌面和 PushPlus 提醒。

校园网与 WebVPN 在专用 WebView2 配置目录中分别保留登录状态，成绩历史则按学期共用，避免切换入口后重复推送。

## 环境

- .NET Framework 4.8
- Microsoft Edge WebView2 Evergreen Runtime
- Windows 10/11 x64

应用不捆绑 Python、Node.js、Playwright 或 WebView2 Runtime。PushPlus token 按当前产品设置以明文保存到配置文件，并始终显示在界面中。教务与 WebVPN Cookie 只保存在 `%LOCALAPPDATA%\SCUTScoreChecker\WebView2` 的专用浏览器配置中。

## 开发运行

```powershell
dotnet restore SCUTScoreChecker.sln
dotnet run --project src\SCUTScoreChecker\SCUTScoreChecker.csproj -c Debug -p:Platform=x64
```

主窗口关闭后会最小化到系统托盘；只有托盘菜单中的“退出”会结束程序。校园网 SSO 和 WebVPN 扫码登录始终在应用自己的登录窗口中完成，只有“如何获取 token”帮助链接会使用系统默认浏览器。

## 测试

```powershell
dotnet test SCUTScoreChecker.sln -c Debug -p:Platform=x64
python tests\ui_visual_test.py
```

UI 检查直接读取 `src\SCUTScoreChecker\www\index.html`，无需启动本地静态服务器。脚本检查 320、768、1180 和 1440 像素宽度下的溢出与控制台错误。

发布前还应手工验证：

- 校园网内自动选择“校园网直连”，应用内完成 SSO 登录、查询并在重启后恢复会话。
- 切换到手机热点或校外网络后自动选择 WebVPN，应用内完成扫码登录和查询。
- 在两种网络间切换时只提醒一次重新登录，且同一学期成绩不会重复推送。
- 关闭主窗口后托盘和定时查询继续运行，显式退出后停止。

## 发布

真实登录、查询、PushPlus、托盘和定时任务手工验收通过后执行：

```powershell
.\build.ps1
```

发布目录为 `dist\SCUTScoreChecker`。脚本会先运行 Release 测试，只保留 x64 WebView2 loader，并检查完整目录不超过 10 MB。最终压缩包可由发布目录生成：

```powershell
Compress-Archive -Path dist\SCUTScoreChecker\* -DestinationPath dist\SCUTScoreChecker-win-x64.zip -Force
```

## 数据兼容

- 配置：`%APPDATA%\SCUTScoreChecker\config.json`
- 成绩历史：`%APPDATA%\SCUTScoreChecker\grade_history.json`
- 分入口会话状态元数据：`%APPDATA%\SCUTScoreChecker\auth_state.json`
- 日志：`%APPDATA%\SCUTScoreChecker\app.log`
- PushPlus token：明文配置字段 `%APPDATA%\SCUTScoreChecker\config.json -> pushplus_token`

旧版 `auth_state.json` 顶层 WebVPN 状态会自动迁移到 `webvpn` 节点。首次升级还会从旧 Windows 凭据 `TargetName=SCUTScoreChecker`、`UserName=pushplus_token` 读取 token 并迁移到明文配置。升级不会删除配置、历史、旧凭据或 WebView2 会话。
