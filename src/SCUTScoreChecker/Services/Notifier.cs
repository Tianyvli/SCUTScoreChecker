using SCUTScoreChecker.Models;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using System.Web;
using System.Web.Script.Serialization;

namespace SCUTScoreChecker.Services
{
    public sealed class NotificationResult
    {
        public string Channel { get; set; }
        public bool Ok { get; set; }
        public string Message { get; set; }
        public Dictionary<string, object> ToDictionary() => new Dictionary<string, object> { ["channel"] = Channel, ["ok"] = Ok, ["message"] = Message };
    }

    public sealed class Notifier : IDisposable
    {
        private readonly Func<string> _tokenProvider;
        private readonly Action<string, string> _desktop;
        private readonly HttpClient _http;
        private readonly bool _ownsHttp;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        public Notifier(CredentialStore credentials, Action<string, string> desktop)
            : this(credentials.GetPushPlusToken, desktop, new HttpClient { Timeout = TimeSpan.FromSeconds(12) }, true) { }

        internal Notifier(Func<string> tokenProvider, Action<string, string> desktop, HttpClient http, bool ownsHttp = false)
        {
            _tokenProvider = tokenProvider;
            _desktop = desktop;
            _http = http;
            _ownsHttp = ownsHttp;
        }

        public async Task<List<NotificationResult>> SendNewScoresAsync(AppConfig config, IReadOnlyList<ScoreItem> newScores, IReadOnlyList<ScoreItem> allScores)
        {
            var results = new List<NotificationResult>();
            if (config.NotifyPushPlus) results.Add(await SendPushPlusAsync("新成绩：" + string.Join("、", newScores.Select(x => x.CourseName)), BuildScoreHtml(config, allScores)));
            if (config.NotifyDesktop)
            {
                try { _desktop("SCUT 成绩更新", string.Join("、", newScores.Select(x => x.CourseName))); results.Add(new NotificationResult { Channel = "桌面通知", Ok = true, Message = "已发送" }); }
                catch (Exception ex) { results.Add(new NotificationResult { Channel = "桌面通知", Ok = false, Message = ex.Message }); }
            }
            return results;
        }

        public async Task<List<NotificationResult>> SendSessionExpiredAsync()
        {
            return await SendAuthenticationRequiredAsync(
                "SCUT 登录态已失效",
                "定时查询已暂停，请重新登录。");
        }

        public async Task<List<NotificationResult>> SendAuthenticationRequiredAsync(string title, string message)
        {
            var results = new List<NotificationResult>();
            try { _desktop(title, message); results.Add(new NotificationResult { Channel = "桌面通知", Ok = true, Message = "已发送" }); }
            catch (Exception ex) { results.Add(new NotificationResult { Channel = "桌面通知", Ok = false, Message = ex.Message }); }
            if (!string.IsNullOrWhiteSpace(_tokenProvider()))
                results.Add(await SendPushPlusAsync(title, "<p>" + HttpUtility.HtmlEncode(message) + "</p>"));
            return results;
        }

        public Task<NotificationResult> SendTestAsync() => SendPushPlusAsync("SCUT 成绩查询测试", "<p>PushPlus token 配置有效。</p>");

        private async Task<NotificationResult> SendPushPlusAsync(string title, string content)
        {
            var token = _tokenProvider();
            if (string.IsNullOrWhiteSpace(token)) return new NotificationResult { Channel = "PushPlus", Ok = false, Message = "未配置 token" };
            try
            {
                var form = new FormUrlEncodedContent(new Dictionary<string, string> { ["token"] = token, ["title"] = title, ["content"] = content, ["template"] = "html", ["channel"] = "wechat" });
                var response = await _http.PostAsync("https://www.pushplus.plus/api/send", form);
                if (!response.IsSuccessStatusCode) return new NotificationResult { Channel = "PushPlus", Ok = false, Message = "HTTP " + (int)response.StatusCode };
                var data = _json.Deserialize<Dictionary<string, object>>(await response.Content.ReadAsStringAsync());
                var code = data.TryGetValue("code", out var rawCode) ? Convert.ToString(rawCode) : "";
                var message = data.TryGetValue("msg", out var rawMessage) ? Convert.ToString(rawMessage) : "未知响应";
                return new NotificationResult { Channel = "PushPlus", Ok = code == "200", Message = message + (code == "200" ? "" : "（code=" + code + "）") };
            }
            catch (Exception ex) { return new NotificationResult { Channel = "PushPlus", Ok = false, Message = ex.Message }; }
        }

        private static string BuildScoreHtml(AppConfig config, IReadOnlyList<ScoreItem> scores)
        {
            var rows = string.Join("", scores.Select(x => $"<tr><td>{HttpUtility.HtmlEncode(x.CourseName)}</td><td>{HttpUtility.HtmlEncode(x.Score)}</td><td>{HttpUtility.HtmlEncode(x.GradePoint)}</td><td>{HttpUtility.HtmlEncode(x.Credit)}</td></tr>"));
            return $"<h2>成绩更新通知</h2><p>{HttpUtility.HtmlEncode(config.SemesterName)}</p><table border='1' cellspacing='0' cellpadding='6'><tr><th>课程</th><th>成绩</th><th>绩点</th><th>学分</th></tr>{rows}</table>";
        }
        public void Dispose() { if (_ownsHttp) _http.Dispose(); }
    }
}
