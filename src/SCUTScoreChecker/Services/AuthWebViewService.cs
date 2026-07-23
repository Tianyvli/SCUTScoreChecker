using Microsoft.Web.WebView2.Core;
using SCUTScoreChecker.Models;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Web;
using System.Web.Script.Serialization;

namespace SCUTScoreChecker.Services
{
    public sealed class SessionExpiredException : Exception
    {
        public SessionExpiredException(string message) : base(message) { }
    }

    public sealed class NetworkUnavailableException : Exception
    {
        public NetworkUnavailableException(string message) : base(message) { }
    }

    internal enum GradePageReadiness
    {
        Ready,
        LoginRequired,
        NetworkError,
    }

    public sealed class AuthWebViewService : IDisposable
    {
        private readonly LoginWindow _window;
        private readonly Func<AppConfig> _configProvider;
        private readonly AuthMetadataStore _metadataStore;
        private readonly NetworkRouteDetector _detector;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly SemaphoreSlim _queryLock = new SemaphoreSlim(1, 1);
        private readonly SemaphoreSlim _routeLock = new SemaphoreSlim(1, 1);
        private AuthMetadata _metadata;
        private RouteEndpoints _activeRoute;
        private RouteEndpoints _pendingRoute;
        private TaskCompletionSource<Dictionary<string, object>> _pendingQuery;
        private string _pendingNonce;
        private bool _completingLogin;
        private bool _routeChangedPending;
        private SessionState _stateBeforeLogin = SessionState.LoggedOut;

        public SessionState State { get; private set; } = SessionState.Unknown;
        public string Message { get; private set; } = "正在检查登录状态";
        public ConnectionMode ConnectionMode { get; private set; } = ConnectionMode.Unknown;
        public string ConnectionLabel => _activeRoute?.Label ?? (ConnectionMode == ConnectionMode.Unavailable ? "网络不可用" : "正在检测");
        public DateTime? LastDetectedAt { get; private set; }
        public bool IsDetecting { get; private set; }
        public string LoginButtonLabel => _activeRoute?.LoginButtonLabel ?? "检测后登录";

        public event EventHandler<SessionChangedEventArgs> SessionChanged;
        public event EventHandler<AuthenticationRequiredEventArgs> AuthenticationRequired;
        public event EventHandler<ScoresFetchedEventArgs> LoginValidated;

        public AuthWebViewService(
            LoginWindow window,
            Func<AppConfig> configProvider,
            AuthMetadataStore metadataStore,
            NetworkRouteDetector detector = null)
        {
            _window = window;
            _configProvider = configProvider;
            _metadataStore = metadataStore;
            _detector = detector ?? new NetworkRouteDetector();
            _metadata = metadataStore.Load();
        }

        public async Task InitializeAsync(CoreWebView2Environment environment)
        {
            await _window.InitializeAsync(environment);
            _window.Core.NavigationCompleted += OnNavigationCompleted;
            _window.Core.WebMessageReceived += OnWebMessageReceived;
            _window.LoginCancelled += OnLoginCancelled;
        }

        public async Task ValidateSessionAsync()
        {
            if (!await DetectRouteAsync()) return;
            try
            {
                if (_activeRoute.Mode == ConnectionMode.WebVpn && !await HasWebVpnCookieAsync())
                {
                    MarkAuthenticationRequired(_activeRoute);
                    return;
                }

                var config = _configProvider();
                var scores = await FetchScoresOnRouteAsync(config, _activeRoute);
                LoginValidated?.Invoke(this, new ScoresFetchedEventArgs { Config = config, Scores = scores });
            }
            catch (SessionExpiredException) { }
            catch (NetworkUnavailableException ex) { SetState(SessionState.Error, ex.Message); }
            catch (Exception ex)
            {
                AppLog.Error("登录验证失败", ex);
                SetState(SessionState.Error, ConnectionLabel + " · 登录验证失败");
            }
        }

        public async Task RedetectSessionAsync()
        {
            await ValidateSessionAsync();
        }

        public async Task ShowLoginAsync()
        {
            var previousState = State;
            var previousMode = ConnectionMode;
            if (!await DetectRouteAsync()) return;
            _stateBeforeLogin = previousState == SessionState.Ready && previousMode == ConnectionMode
                ? SessionState.Ready
                : SessionState.LoggedOut;
            SetState(SessionState.LoggingIn, ConnectionLabel + " · 请在应用内完成登录");
            _window.ShowLogin(_activeRoute.LoginUrl);
        }

        public async Task<IReadOnlyList<ScoreItem>> FetchScoresAsync(AppConfig config)
        {
            if (!await DetectRouteAsync())
                throw new NetworkUnavailableException("当前网络无法访问校园网或 WebVPN");

            if (_activeRoute.Mode == ConnectionMode.WebVpn && !await HasWebVpnCookieAsync())
            {
                MarkAuthenticationRequired(_activeRoute);
                throw new SessionExpiredException(Message);
            }

            return await FetchScoresOnRouteAsync(config, _activeRoute);
        }

        public async Task ClearSessionAsync()
        {
            _window.Core.CookieManager.DeleteAllCookies();
            await _window.Core.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.AllProfile);
            _metadata = new AuthMetadata();
            _metadataStore.Save(_metadata);
            _routeChangedPending = false;
            SetState(SessionState.LoggedOut, ConnectionLabel + " · 登录状态已清除");
        }

        private async Task<bool> DetectRouteAsync()
        {
            await _routeLock.WaitAsync();
            try
            {
                IsDetecting = true;
                SetState(SessionState.Validating, "正在检测网络环境");
                var result = await _detector.DetectAsync();
                LastDetectedAt = result.CheckedAt;
                IsDetecting = false;

                if (result.Mode == ConnectionMode.Unavailable)
                {
                    ConnectionMode = ConnectionMode.Unavailable;
                    _activeRoute = null;
                    _routeChangedPending = false;
                    SetState(SessionState.Error, "当前网络无法访问校园网或 WebVPN");
                    return false;
                }

                var route = result.Endpoints;
                var previousKey = _metadata.LastMode;
                _routeChangedPending = !string.IsNullOrWhiteSpace(previousKey) &&
                                       !string.Equals(previousKey, route.Key, StringComparison.Ordinal);
                ConnectionMode = route.Mode;
                _activeRoute = route;
                _metadata.LastMode = route.Key;
                _metadataStore.Save(_metadata);
                SetState(SessionState.Validating, route.Label + " · 正在验证登录");
                return true;
            }
            finally
            {
                IsDetecting = false;
                _routeLock.Release();
            }
        }

        private async Task<IReadOnlyList<ScoreItem>> FetchScoresOnRouteAsync(AppConfig config, RouteEndpoints route)
        {
            if (!await _queryLock.WaitAsync(0))
                throw new InvalidOperationException("上一项查询仍在进行");

            try
            {
                SetState(SessionState.Validating, route.Label + " · 正在查询成绩");
                var readiness = await EnsureGradePageAsync(route);
                if (readiness == GradePageReadiness.LoginRequired)
                {
                    MarkAuthenticationRequired(route);
                    throw new SessionExpiredException(Message);
                }
                if (readiness == GradePageReadiness.NetworkError)
                    throw new NetworkUnavailableException(route.Label + " · 无法打开成绩页面");

                var nonce = Guid.NewGuid().ToString("N");
                _pendingNonce = nonce;
                _pendingRoute = route;
                _pendingQuery = new TaskCompletionSource<Dictionary<string, object>>(TaskCreationOptions.RunContinuationsAsynchronously);
                var payload = BuildPayload(config);
                var script = $@"(async function(){{
                    try {{
                        const response = await fetch({_json.Serialize(route.GradeQueryUrl)}, {{method:'POST',credentials:'include',headers:{{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'}},body:{_json.Serialize(payload)}}});
                        const text = await response.text();
                        window.chrome.webview.postMessage({{kind:'gradeResult',nonce:{_json.Serialize(nonce)},status:response.status,url:response.url,contentType:response.headers.get('content-type')||'',text}});
                    }} catch(error) {{ window.chrome.webview.postMessage({{kind:'gradeResult',nonce:{_json.Serialize(nonce)},error:String(error)}}); }}
                }})()";
                await _window.ExecuteScriptAsync(script);

                var completed = await Task.WhenAny(_pendingQuery.Task, Task.Delay(TimeSpan.FromSeconds(30)));
                if (completed != _pendingQuery.Task)
                    throw new NetworkUnavailableException(route.Label + " · 成绩查询超时");

                var envelope = await _pendingQuery.Task;
                if (envelope.TryGetValue("error", out var error) &&
                    !string.IsNullOrWhiteSpace(Convert.ToString(error)))
                    throw new NetworkUnavailableException(route.Label + " · " + Convert.ToString(error));

                var responseUrl = envelope.TryGetValue("url", out var url) ? Convert.ToString(url) : "";
                var text = envelope.TryGetValue("text", out var body) ? Convert.ToString(body) : "";
                var contentType = envelope.TryGetValue("contentType", out var type) ? Convert.ToString(type) : "";
                if (LooksLikeLogin(responseUrl, text))
                {
                    MarkAuthenticationRequired(route);
                    throw new SessionExpiredException(Message);
                }

                GradeResponse parsed;
                try { parsed = GradeParser.Parse(text); }
                catch (FormatException)
                {
                    if (LooksLikeLogin(responseUrl, text) ||
                        contentType.IndexOf("text/html", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        MarkAuthenticationRequired(route);
                        throw new SessionExpiredException(Message);
                    }
                    throw new InvalidOperationException("成绩接口返回了非 JSON 内容");
                }

                await PersistSessionCookiesAsync(route);
                MarkValid(route);
                return parsed.Scores;
            }
            finally
            {
                _pendingNonce = null;
                _pendingRoute = null;
                _pendingQuery = null;
                _queryLock.Release();
            }
        }

        private async void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (State != SessionState.LoggingIn || _completingLogin || _activeRoute == null) return;
            try
            {
                var canValidate = _activeRoute.Mode == ConnectionMode.WebVpn
                    ? await HasWebVpnCookieAsync()
                    : IsGradePage(_window.Source?.AbsoluteUri, _activeRoute);
                if (!canValidate) return;

                _completingLogin = true;
                _window.SetStatus(_activeRoute.Label + "登录成功，正在验证成绩页面");
                var config = _configProvider();
                var scores = await FetchScoresOnRouteAsync(config, _activeRoute);
                _window.HideAfterLogin();
                LoginValidated?.Invoke(this, new ScoresFetchedEventArgs { Config = config, Scores = scores });
            }
            catch (SessionExpiredException)
            {
                _window.SetStatus("登录尚未完成，请继续操作");
                SetState(SessionState.LoggingIn, ConnectionLabel + " · 请完成登录");
            }
            catch (NetworkUnavailableException ex)
            {
                AppLog.Error("登录期间网络错误", ex);
                _window.SetStatus("网络连接失败，请刷新后重试");
                SetState(SessionState.Error, ex.Message);
            }
            catch (Exception ex)
            {
                AppLog.Error("登录验证失败", ex);
                _window.SetStatus("验证失败，请刷新后重试");
                SetState(SessionState.Error, ConnectionLabel + " · 登录验证失败");
            }
            finally { _completingLogin = false; }
        }

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (_pendingQuery == null || _pendingRoute == null || string.IsNullOrEmpty(_pendingNonce)) return;
            if (!IsExpectedOrigin(e.Source, _pendingRoute.GradeOrigin)) return;
            try
            {
                var data = _json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                if (!data.TryGetValue("kind", out var kind) || Convert.ToString(kind) != "gradeResult") return;
                if (!data.TryGetValue("nonce", out var nonce) || Convert.ToString(nonce) != _pendingNonce) return;
                _pendingQuery.TrySetResult(data);
            }
            catch (Exception ex) { AppLog.Error("远程查询消息解析失败", ex); }
        }

        private async Task<GradePageReadiness> EnsureGradePageAsync(RouteEndpoints route)
        {
            if (!IsGradePage(_window.Source?.AbsoluteUri, route))
                _window.Navigate(route.GradePageUrl);

            for (var i = 0; i < 60; i++)
            {
                await Task.Delay(500);
                var current = _window.Source?.AbsoluteUri ?? "";
                if (IsGradePage(current, route))
                {
                    await Task.Delay(800);
                    if (IsGradePage(_window.Source?.AbsoluteUri, route))
                        return GradePageReadiness.Ready;
                }

                if (i > 3 && LooksLikeLogin(current, ""))
                    return GradePageReadiness.LoginRequired;
                if (i > 5 && route.Mode == ConnectionMode.WebVpn &&
                    IsExpectedOrigin(current, "https://webvpn.scut.edu.cn"))
                    return GradePageReadiness.LoginRequired;
            }

            return GradePageReadiness.NetworkError;
        }

        private async Task<bool> HasWebVpnCookieAsync()
        {
            var cookies = await _window.Core.CookieManager.GetCookiesAsync(RouteEndpoints.WebVpn.LoginUrl);
            return cookies.Any(x => x.Name == "_webvpn_key" && !string.IsNullOrEmpty(x.Value));
        }

        private async Task PersistSessionCookiesAsync(RouteEndpoints route)
        {
            var cookies = await _window.Core.CookieManager.GetCookiesAsync(route.GradePageUrl);
            var changed = false;
            foreach (var cookie in cookies)
            {
                var shouldPersist = route.Mode == ConnectionMode.WebVpn
                    ? cookie.Name == "_webvpn_key"
                    : string.Equals(cookie.Domain.TrimStart('.'), "jw2018.jw.scut.edu.cn", StringComparison.OrdinalIgnoreCase) &&
                      (cookie.Name == "JSESSIONID" || cookie.Name.StartsWith("clwz_blc_", StringComparison.OrdinalIgnoreCase));
                if (!shouldPersist || !cookie.IsSession || string.IsNullOrEmpty(cookie.Value)) continue;
                cookie.Expires = DateTime.UtcNow.AddDays(7);
                _window.Core.CookieManager.AddOrUpdateCookie(cookie);
                changed = true;
            }
            if (changed) AppLog.Info(route.Label + "会话已保存到专用 WebView2 配置");
        }

        internal static string BuildPayload(AppConfig config)
        {
            var values = new Dictionary<string, string>
            {
                ["xnm"] = config.Xnm,
                ["xqm"] = config.Xqm,
                ["_search"] = "false",
                ["nd"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString(),
                ["queryModel.showCount"] = "100",
                ["queryModel.currentPage"] = "1",
                ["queryModel.sortName"] = "",
                ["queryModel.sortOrder"] = "asc",
                ["time"] = "0",
            };
            return string.Join("&", values.Select(x => HttpUtility.UrlEncode(x.Key) + "=" + HttpUtility.UrlEncode(x.Value)));
        }

        internal static bool LooksLikeLogin(string url, string text)
        {
            var value = ((url ?? "") + " " + (text ?? "")).ToLowerInvariant();
            return value.Contains("cas/login") ||
                   value.Contains("login_slogin") ||
                   value.Contains("users/sign_in") ||
                   value.Contains("扫码登录") ||
                   value.Contains("统一身份认证") ||
                   (value.Contains("login") && !value.Contains("cjcx"));
        }

        internal static bool IsExpectedOrigin(string source, string expectedOrigin)
        {
            if (!Uri.TryCreate(source, UriKind.Absolute, out var sourceUri) ||
                !Uri.TryCreate(expectedOrigin, UriKind.Absolute, out var expectedUri)) return false;
            return string.Equals(sourceUri.Scheme, expectedUri.Scheme, StringComparison.OrdinalIgnoreCase) &&
                   string.Equals(sourceUri.Host, expectedUri.Host, StringComparison.OrdinalIgnoreCase) &&
                   sourceUri.Port == expectedUri.Port;
        }

        internal static bool IsGradePage(string source, RouteEndpoints route)
        {
            return IsExpectedOrigin(source, route.GradeOrigin) &&
                   (source ?? "").IndexOf("cjcx_cxDgXscj", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private void OnLoginCancelled(object sender, EventArgs e)
        {
            if (State != SessionState.LoggingIn || _completingLogin) return;
            if (_stateBeforeLogin == SessionState.Ready)
                SetState(SessionState.Ready, ConnectionLabel + " · 已登录");
            else
                SetState(SessionState.LoggedOut, ConnectionLabel + " · 未登录");
        }

        private void MarkValid(RouteEndpoints route)
        {
            var routeState = _metadata.ForMode(route.Mode);
            AuthenticationStatePolicy.MarkValid(routeState);
            _metadata.LastMode = route.Key;
            _metadataStore.Save(_metadata);
            _routeChangedPending = false;
            SetState(SessionState.Ready, route.Label + " · 已登录");
        }

        private void MarkAuthenticationRequired(RouteEndpoints route)
        {
            var routeState = _metadata.ForMode(route.Mode);
            var decision = AuthenticationStatePolicy.RequireLogin(routeState, route, _routeChangedPending);
            _metadataStore.Save(_metadata);
            _routeChangedPending = false;
            SetState(decision.State, decision.Message);
            if (decision.Notification != null) AuthenticationRequired?.Invoke(this, decision.Notification);
        }

        private void SetState(SessionState state, string message)
        {
            State = state;
            Message = message;
            AppLog.Info("会话状态：" + message);
            SessionChanged?.Invoke(this, new SessionChangedEventArgs
            {
                State = state,
                Message = message,
                ConnectionMode = ConnectionMode,
                ConnectionLabel = ConnectionLabel,
                DetectedAt = LastDetectedAt,
            });
        }

        public void Dispose()
        {
            _window.Core.NavigationCompleted -= OnNavigationCompleted;
            _window.Core.WebMessageReceived -= OnWebMessageReceived;
            _window.LoginCancelled -= OnLoginCancelled;
            _window.ClosePermanently();
            _queryLock.Dispose();
            _routeLock.Dispose();
            _detector.Dispose();
        }
    }
}
