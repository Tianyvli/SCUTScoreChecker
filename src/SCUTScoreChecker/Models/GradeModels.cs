using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Web.Script.Serialization;

namespace SCUTScoreChecker.Models
{
    public sealed class ScoreItem
    {
        public string CourseName { get; set; } = "";
        public string Score { get; set; } = "";
        public string GradePoint { get; set; } = "";
        public string Credit { get; set; } = "";
        public string IdentityKey(AppConfig config) => string.Join("|", config.Xnm, config.Xqm, CourseName.Trim(), Score.Trim());
        public Dictionary<string, object> ToDictionary() => new Dictionary<string, object>
        {
            ["course_name"] = CourseName, ["score"] = Score, ["grade_point"] = GradePoint, ["credit"] = Credit,
        };
    }

    public sealed class GradeResponse
    {
        public List<ScoreItem> Scores { get; set; } = new List<ScoreItem>();
        public List<string> Keys { get; set; } = new List<string>();
    }

    public static class GradeParser
    {
        public static GradeResponse Parse(string json)
        {
            var root = new JavaScriptSerializer().DeserializeObject(json) as Dictionary<string, object>;
            if (root == null) throw new FormatException("成绩接口返回格式无效");
            var result = new GradeResponse { Keys = root.Keys.OrderBy(x => x).ToList() };
            if (!root.TryGetValue("items", out var raw) || raw == null) return result;
            if (!(raw is object[] items)) throw new FormatException("成绩 items 不是列表");
            foreach (var entry in items)
            {
                if (!(entry is Dictionary<string, object> item)) continue;
                string Get(string key) => item.TryGetValue(key, out var value) ? Convert.ToString(value) ?? "" : "";
                var score = new ScoreItem { CourseName = Get("kcmc"), Score = Get("cj"), GradePoint = Get("jd"), Credit = Get("xf") };
                if (!string.IsNullOrWhiteSpace(score.CourseName) || !string.IsNullOrWhiteSpace(score.Score)) result.Scores.Add(score);
            }
            return result;
        }
    }
}
