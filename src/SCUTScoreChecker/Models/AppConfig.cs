using System;
using System.Collections.Generic;
using System.Linq;

namespace SCUTScoreChecker.Models
{
    public sealed class AcademicYearOption
    {
        public string Value { get; set; }
        public string Label { get; set; }
    }

    public sealed class AppConfig
    {
        public string Xnm { get; set; } = CurrentAcademicYear(DateTime.Now).ToString();
        public string Xqm { get; set; } = "12";
        public int IntervalMinutes { get; set; } = 10;
        public bool NotifyPushPlus { get; set; } = true;
        public bool NotifyDesktop { get; set; } = true;
        public bool StartMinimized { get; set; }
        public string PushPlusToken { get; set; } = "";

        public string SemesterName => $"{Xnm}-{int.Parse(Xnm) + 1}学年 {(Xqm == "3" ? "上学期" : "下学期")}";
        public string SemesterKey => $"{Xnm}-{Xqm}";

        public void Validate()
        {
            if (!int.TryParse(Xnm, out _) || Xnm.Length != 4)
                throw new ArgumentException("学年配置无效");
            if (Xqm != "3" && Xqm != "12")
                throw new ArgumentException("学期只能是上学期或下学期");
            if (IntervalMinutes < 5 || IntervalMinutes > 1440)
                throw new ArgumentException("查询间隔必须在 5 到 1440 分钟之间");
        }

        public Dictionary<string, object> ToDictionary() => new Dictionary<string, object>
        {
            ["xnm"] = Xnm,
            ["xqm"] = Xqm,
            ["semester_name"] = SemesterName,
            ["interval_minutes"] = IntervalMinutes,
            ["notify_pushplus"] = NotifyPushPlus,
            ["notify_desktop"] = NotifyDesktop,
            ["start_minimized"] = StartMinimized,
            ["pushplus_token"] = PushPlusToken,
        };

        public static AppConfig FromDictionary(IDictionary<string, object> data)
        {
            var config = new AppConfig();
            if (data == null) return config;
            if (data.TryGetValue("xnm", out var xnm)) config.Xnm = Convert.ToString(xnm);
            if (data.TryGetValue("xqm", out var xqm)) config.Xqm = Convert.ToString(xqm) == "3" ? "3" : "12";
            if (data.TryGetValue("interval_minutes", out var interval)) config.IntervalMinutes = Convert.ToInt32(interval);
            if (data.TryGetValue("notify_pushplus", out var push)) config.NotifyPushPlus = Convert.ToBoolean(push);
            if (data.TryGetValue("notify_desktop", out var desktop)) config.NotifyDesktop = Convert.ToBoolean(desktop);
            if (data.TryGetValue("start_minimized", out var minimized)) config.StartMinimized = Convert.ToBoolean(minimized);
            if (data.TryGetValue("pushplus_token", out var token)) config.PushPlusToken = Convert.ToString(token)?.Trim() ?? "";
            config.Validate();
            return config;
        }

        public static int CurrentAcademicYear(DateTime now) => now.Month >= 9 ? now.Year : now.Year - 1;

        public static IReadOnlyList<AcademicYearOption> AcademicYears(DateTime now)
        {
            var current = CurrentAcademicYear(now);
            return Enumerable.Range(current - 5, 7).Reverse()
                .Select(year => new AcademicYearOption { Value = year.ToString(), Label = $"{year}-{year + 1}学年" })
                .ToList();
        }
    }
}
