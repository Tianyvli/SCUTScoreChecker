using Microsoft.Web.WebView2.Core;
using SCUTScoreChecker.Models;
using SCUTScoreChecker.Services;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

namespace SCUTScoreChecker
{
    public partial class MainWindow : Window
    {
        private readonly ConfigStore _configStore = new ConfigStore();
        private readonly CredentialStore _credentials = new CredentialStore();
        private readonly AuthMetadataStore _authMetadata = new AuthMetadataStore();
        private readonly GradeHistory _history = new GradeHistory();
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly DispatcherTimer _timer = new DispatcherTimer();
        private readonly List<NotificationResult> _notifications = new List<NotificationResult>();
        private readonly List<ScoreItem> _scores = new List<ScoreItem>();
        private LoginWindow _loginWindow;
        private AuthWebViewService _auth;
        private Notifier _notifier;
        private Forms.NotifyIcon _tray;
        private Forms.ToolStripMenuItem _timerMenu;
        private bool _uiReady, _querying, _reallyQuit;
        private DateTime? _checkedAt, _nextCheck;

        public AppConfig Config { get; private set; }

        public MainWindow()
        {
            InitializeComponent();
            Config = _configStore.Load();
            if (string.IsNullOrWhiteSpace(Config.PushPlusToken))
            {
                Config.PushPlusToken = _credentials.GetPushPlusToken()?.Trim() ?? "";
                if (!string.IsNullOrWhiteSpace(Config.PushPlusToken)) _configStore.Save(Config);
            }
            Closing += OnClosing;
            _timer.Tick += async (_, __) => await QueryAsync();
        }

        public async Task InitializeAsync()
        {
            Opacity = 0; ShowInTaskbar = false; Show();
            var environment = await CoreWebView2Environment.CreateAsync(null, Paths.WebViewProfile);
            await MainWebView.EnsureCoreWebView2Async(environment);
            MainWebView.CoreWebView2.Settings.AreDevToolsEnabled = false;
            MainWebView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            MainWebView.CoreWebView2.NavigationStarting += (_, args) =>
            {
                if (!AuthWebViewService.IsExpectedOrigin(args.Uri, "https://app.scutscore.local")) args.Cancel = true;
            };
            MainWebView.CoreWebView2.WebMessageReceived += OnMainWebMessageReceived;
            MainWebView.CoreWebView2.NavigationCompleted += async (_, __) => { _uiReady = true; await SendStateAsync(); };
            var webRoot = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "www");
            MainWebView.CoreWebView2.SetVirtualHostNameToFolderMapping("app.scutscore.local", webRoot, CoreWebView2HostResourceAccessKind.DenyCors);
            MainWebView.CoreWebView2.Navigate("https://app.scutscore.local/index.html");

            _loginWindow = new LoginWindow { Owner = this };
            _auth = new AuthWebViewService(_loginWindow, () => Config, _authMetadata);
            await _auth.InitializeAsync(environment);
            _auth.SessionChanged += async (_, __) => await SendStateAsync();
            _auth.AuthenticationRequired += async (_, args) => await HandleAuthenticationRequiredAsync(args);
            _auth.LoginValidated += async (_, result) => await ProcessScoresAsync(result.Config, result.Scores);
            _notifier = new Notifier(() => Config.PushPlusToken, ShowDesktopNotification, new System.Net.Http.HttpClient { Timeout = TimeSpan.FromSeconds(12) }, true);
            BuildTray();

            Hide(); Opacity = 1; ShowInTaskbar = true;
            await _auth.ValidateSessionAsync();
        }

        private async void OnMainWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!AuthWebViewService.IsExpectedOrigin(e.Source, "https://app.scutscore.local")) return;
            try
            {
                var message = _json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                var type = message.TryGetValue("type", out var rawType) ? Convert.ToString(rawType) : "";
                var payload = message.TryGetValue("payload", out var rawPayload) ? rawPayload as Dictionary<string, object> : null;
                switch (type)
                {
                    case "ready": _uiReady = true; await SendStateAsync(); break;
                    case "saveConfig": SaveConfig(payload); await SendStateAsync("配置已保存"); break;
                    case "login": SaveConfig(payload); await _auth.ShowLoginAsync(); break;
                    case "query": SaveConfig(payload); await QueryAsync(); break;
                    case "toggleScheduler": SaveConfig(payload); ToggleScheduler(); await SendStateAsync(); break;
                    case "testPush": SaveConfig(payload); await TestPushAsync(); break;
                    case "clearLogin": await _auth.ClearSessionAsync(); PauseScheduler(); await SendStateAsync("登录状态已清除"); break;
                    case "redetect": await _auth.RedetectSessionAsync(); await SendStateAsync(); break;
                    case "openTokenHelp": Process.Start(new ProcessStartInfo("https://www.pushplus.plus/push1.html") { UseShellExecute = true }); break;
                }
            }
            catch (Exception ex) { AppLog.Error("主界面命令执行失败", ex); await SendStateAsync(ex.Message, true); }
        }

        private void SaveConfig(Dictionary<string, object> payload)
        {
            if (payload == null) return;
            var data = payload.TryGetValue("config", out var rawConfig) ? rawConfig as Dictionary<string, object> : payload;
            var previousSemester = Config.SemesterKey;
            Config = AppConfig.FromDictionary(data);
            if (payload.TryGetValue("pushplus_token", out var token)) Config.PushPlusToken = Convert.ToString(token)?.Trim() ?? "";
            _configStore.Save(Config);
            if (!string.Equals(previousSemester, Config.SemesterKey, StringComparison.Ordinal))
            {
                _scores.Clear();
                _checkedAt = null;
                _notifications.Clear();
                AppLog.Info("切换查询学期：" + Config.SemesterName);
            }
            if (_timer.IsEnabled) ScheduleNext();
        }

        private async Task QueryAsync()
        {
            if (_querying) { await SendStateAsync("上一项查询仍在进行"); return; }
            _querying = true; await SendStateAsync();
            var queryConfig = Config;
            try { await ProcessScoresAsync(queryConfig, await _auth.FetchScoresAsync(queryConfig)); }
            catch (SessionExpiredException) { PauseScheduler(); }
            catch (NetworkUnavailableException ex)
            {
                AppLog.Error("网络暂时不可用", ex);
                await SendStateAsync(ex.Message + "，定时查询将在下一周期重试", true);
            }
            catch (Exception ex) { AppLog.Error("成绩查询失败", ex); await SendStateAsync("查询失败：" + ex.Message, true); }
            finally { _querying = false; if (_timer.IsEnabled) ScheduleNext(); await SendStateAsync(); }
        }

        private async Task ProcessScoresAsync(AppConfig queryConfig, IReadOnlyList<ScoreItem> scores)
        {
            if (!string.Equals(queryConfig.SemesterKey, Config.SemesterKey, StringComparison.Ordinal))
            {
                AppLog.Info("配置已变更，忽略旧学期查询结果：" + queryConfig.SemesterName);
                await SendStateAsync("学期配置已变更，已忽略旧查询结果");
                return;
            }
            _scores.Clear(); _scores.AddRange(scores); _checkedAt = DateTime.Now;
            var added = _history.CompareAndUpdate(queryConfig, scores);
            AppLog.Info($"查询完成：{queryConfig.SemesterName}，{scores.Count} 门课程");
            _notifications.Clear();
            if (added.Count > 0) _notifications.AddRange(await _notifier.SendNewScoresAsync(queryConfig, added, scores));
            await SendStateAsync(added.Count > 0 ? $"检测到 {added.Count} 门新成绩" : null);
        }

        private async Task HandleAuthenticationRequiredAsync(AuthenticationRequiredEventArgs args)
        {
            PauseScheduler(); _notifications.Clear();
            _notifications.AddRange(await _notifier.SendAuthenticationRequiredAsync(args.Title, args.Message));
            await SendStateAsync(args.Message, true);
        }

        private async Task TestPushAsync()
        {
            var result = await _notifier.SendTestAsync(); _notifications.Clear(); _notifications.Add(result);
            await SendStateAsync(result.Message, !result.Ok);
        }

        private void ToggleScheduler()
        {
            if (_timer.IsEnabled) PauseScheduler();
            else
            {
                if (_auth.State != SessionState.Ready) throw new InvalidOperationException("请先登录并完成一次查询");
                _timer.Interval = TimeSpan.FromMinutes(Config.IntervalMinutes); _timer.Start(); ScheduleNext(); _ = QueryAsync();
            }
            UpdateTrayMenu();
        }
        private void PauseScheduler() { _timer.Stop(); _nextCheck = null; UpdateTrayMenu(); }
        private void ScheduleNext() { _timer.Interval = TimeSpan.FromMinutes(Config.IntervalMinutes); _nextCheck = DateTime.Now.Add(_timer.Interval); }

        private async Task SendStateAsync(string toast = null, bool toastError = false)
        {
            if (!_uiReady || MainWebView.CoreWebView2 == null ||
                !AuthWebViewService.IsExpectedOrigin(MainWebView.Source?.AbsoluteUri, "https://app.scutscore.local")) return;
            var state = new Dictionary<string, object>
            {
                ["config"] = Config.ToDictionary(),
                ["academic_years"] = AppConfig.AcademicYears(DateTime.Now).Select(x => new Dictionary<string, object>{{"value",x.Value},{"label",x.Label}}).ToArray(),
                ["pushplus_configured"] = !string.IsNullOrWhiteSpace(Config.PushPlusToken),
                ["pushplus_token"] = Config.PushPlusToken,
                ["session"] = new Dictionary<string, object>{{"state",_auth?.State.ToString().ToLowerInvariant() ?? "unknown"},{"message",_auth?.Message ?? "正在启动"}},
                ["connection"] = new Dictionary<string, object>
                {
                    {"mode",_auth?.ConnectionMode.ToString().ToLowerInvariant() ?? "unknown"},
                    {"label",_auth?.ConnectionLabel ?? "正在检测"},
                    {"detecting",_auth?.IsDetecting ?? false},
                    {"detected_at",_auth?.LastDetectedAt?.ToString("o")},
                    {"login_button",_auth?.LoginButtonLabel ?? "检测后登录"},
                },
                ["scheduler"] = new Dictionary<string, object>{{"active",_timer.IsEnabled},{"next_check",_nextCheck?.ToString("o")}},
                ["querying"] = _querying,
                ["checked_at"] = _checkedAt?.ToString("o"),
                ["scores"] = _scores.Select(x => x.ToDictionary()).ToArray(),
                ["notifications"] = _notifications.Select(x => x.ToDictionary()).ToArray(),
                ["diagnostics"] = new Dictionary<string, object>{{"log_path",Paths.LogFile},{"recent_logs",AppLog.Snapshot()}},
                ["toast"] = toast,
                ["toast_error"] = toastError,
            };
            MainWebView.CoreWebView2.PostWebMessageAsJson(_json.Serialize(state));
            await Task.CompletedTask;
        }

        private void BuildTray()
        {
            var appIcon = System.Drawing.Icon.ExtractAssociatedIcon(Process.GetCurrentProcess().MainModule.FileName) ?? SystemIcons.Information;
            _tray = new Forms.NotifyIcon { Visible = true, Text = "SCUT 成绩查询", Icon = appIcon };
            var menu = new Forms.ContextMenuStrip();
            menu.Items.Add("打开窗口", null, (_, __) => ShowWindow());
            menu.Items.Add("立即查询", null, async (_, __) => await QueryAsync());
            _timerMenu = new Forms.ToolStripMenuItem("开始定时", null, (_, __) => ToggleScheduler()); menu.Items.Add(_timerMenu);
            menu.Items.Add(new Forms.ToolStripSeparator());
            menu.Items.Add("退出", null, (_, __) => Quit());
            _tray.ContextMenuStrip = menu; _tray.DoubleClick += (_, __) => ShowWindow();
        }
        private void UpdateTrayMenu() { if (_timerMenu != null) _timerMenu.Text = _timer.IsEnabled ? "暂停定时" : "开始定时"; }
        private void ShowWindow() { Show(); WindowState = WindowState.Normal; Activate(); }
        private void ShowDesktopNotification(string title, string message) { _tray.BalloonTipTitle = title; _tray.BalloonTipText = message; _tray.ShowBalloonTip(8000); }
        private void OnClosing(object sender, System.ComponentModel.CancelEventArgs e)
        {
            if (_reallyQuit) return; e.Cancel = true; Hide(); ShowDesktopNotification("SCUT 成绩查询", "应用仍在后台运行。");
        }
        private void Quit()
        {
            _reallyQuit = true; _timer.Stop(); _tray.Visible = false; _tray.Dispose(); _notifier?.Dispose(); _auth?.Dispose(); Close(); Application.Current.Shutdown();
        }
    }
}
