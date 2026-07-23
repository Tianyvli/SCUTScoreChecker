using System;

namespace SCUTScoreChecker.Models
{
    public enum ConnectionMode
    {
        Unknown,
        CampusDirect,
        WebVpn,
        Unavailable,
    }

    public sealed class RouteEndpoints
    {
        public static readonly RouteEndpoints CampusDirect = new RouteEndpoints(
            ConnectionMode.CampusDirect,
            "campus_direct",
            "校园网直连",
            "校园网登录",
            "http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005&layout=default",
            "http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005&layout=default",
            "http://jw2018.jw.scut.edu.cn/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005",
            "http://jw2018.jw.scut.edu.cn");

        public static readonly RouteEndpoints WebVpn = new RouteEndpoints(
            ConnectionMode.WebVpn,
            "webvpn",
            "WebVPN",
            "WebVPN 登录",
            "https://webvpn.scut.edu.cn/",
            "https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005&layout=default",
            "https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005",
            "https://xsjw2018-jw.webvpn.scut.edu.cn");

        public ConnectionMode Mode { get; }
        public string Key { get; }
        public string Label { get; }
        public string LoginButtonLabel { get; }
        public string LoginUrl { get; }
        public string GradePageUrl { get; }
        public string GradeQueryUrl { get; }
        public string GradeOrigin { get; }

        private RouteEndpoints(
            ConnectionMode mode,
            string key,
            string label,
            string loginButtonLabel,
            string loginUrl,
            string gradePageUrl,
            string gradeQueryUrl,
            string gradeOrigin)
        {
            Mode = mode;
            Key = key;
            Label = label;
            LoginButtonLabel = loginButtonLabel;
            LoginUrl = loginUrl;
            GradePageUrl = gradePageUrl;
            GradeQueryUrl = gradeQueryUrl;
            GradeOrigin = gradeOrigin;
        }

        public static RouteEndpoints ForMode(ConnectionMode mode)
        {
            switch (mode)
            {
                case ConnectionMode.CampusDirect: return CampusDirect;
                case ConnectionMode.WebVpn: return WebVpn;
                default: return null;
            }
        }
    }

    public sealed class ConnectionDetectionResult
    {
        public ConnectionMode Mode { get; set; }
        public DateTime CheckedAt { get; set; }
        public string Message { get; set; }
        public RouteEndpoints Endpoints => RouteEndpoints.ForMode(Mode);
    }

    public sealed class RouteAuthMetadata
    {
        public bool HadValidSession { get; set; }
        public bool ExpiryNotified { get; set; }
        public bool LoginRequiredNotified { get; set; }

        public System.Collections.Generic.Dictionary<string, object> ToDictionary() =>
            new System.Collections.Generic.Dictionary<string, object>
            {
                ["had_valid_session"] = HadValidSession,
                ["expiry_notified"] = ExpiryNotified,
                ["login_required_notified"] = LoginRequiredNotified,
            };
    }
}
