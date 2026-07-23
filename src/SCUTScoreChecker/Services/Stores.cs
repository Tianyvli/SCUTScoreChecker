using SCUTScoreChecker.Models;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;

namespace SCUTScoreChecker.Services
{
    public sealed class ConfigStore
    {
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        public AppConfig Load()
        {
            if (!File.Exists(Paths.ConfigFile)) return new AppConfig();
            try { return AppConfig.FromDictionary(_json.Deserialize<Dictionary<string, object>>(File.ReadAllText(Paths.ConfigFile))); }
            catch (Exception ex) { AppLog.Error("配置读取失败，使用默认值", ex); return new AppConfig(); }
        }
        public void Save(AppConfig config) { config.Validate(); File.WriteAllText(Paths.ConfigFile, _json.Serialize(config.ToDictionary())); }
    }

    public sealed class AuthMetadataStore
    {
        private readonly string _path;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        public AuthMetadataStore(string path = null) { _path = path ?? Paths.AuthStateFile; }
        public AuthMetadata Load()
        {
            if (!File.Exists(_path)) return new AuthMetadata();
            try
            {
                var data = _json.Deserialize<Dictionary<string, object>>(File.ReadAllText(_path));
                var state = new AuthMetadata();
                if (data.TryGetValue("last_mode", out var lastMode)) state.LastMode = Convert.ToString(lastMode) ?? "";
                if (data.TryGetValue("routes", out var rawRoutes) && rawRoutes is Dictionary<string, object> routes)
                {
                    state.CampusDirect = ReadRoute(routes, "campus_direct");
                    state.WebVpn = ReadRoute(routes, "webvpn");
                    return state;
                }

                // Version 1 only tracked the WebVPN session.
                state.WebVpn.HadValidSession = data.TryGetValue("had_valid_session", out var valid) && Convert.ToBoolean(valid);
                state.WebVpn.ExpiryNotified = data.TryGetValue("expiry_notified", out var notified) && Convert.ToBoolean(notified);
                if (state.WebVpn.HadValidSession || state.WebVpn.ExpiryNotified) state.LastMode = RouteEndpoints.WebVpn.Key;
                return state;
            }
            catch { return new AuthMetadata(); }
        }
        public void Save(AuthMetadata state)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_path));
            File.WriteAllText(_path, _json.Serialize(state.ToDictionary()));
        }

        private static RouteAuthMetadata ReadRoute(Dictionary<string, object> routes, string key)
        {
            if (!routes.TryGetValue(key, out var raw) || !(raw is Dictionary<string, object> data))
                return new RouteAuthMetadata();
            return new RouteAuthMetadata
            {
                HadValidSession = data.TryGetValue("had_valid_session", out var valid) && Convert.ToBoolean(valid),
                ExpiryNotified = data.TryGetValue("expiry_notified", out var expired) && Convert.ToBoolean(expired),
                LoginRequiredNotified = data.TryGetValue("login_required_notified", out var required) && Convert.ToBoolean(required),
            };
        }
    }

    public sealed class GradeHistory
    {
        private readonly string _path;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        public GradeHistory(string path = null) { _path = path ?? Paths.HistoryFile; }
        public List<ScoreItem> CompareAndUpdate(AppConfig config, IReadOnlyList<ScoreItem> scores)
        {
            if (scores.Count == 0) return new List<ScoreItem>();
            var data = Load();
            var key = $"{config.Xnm}-{config.Xqm}";
            var current = new HashSet<string>(scores.Select(x => x.IdentityKey(config)));
            if (!data.TryGetValue(key, out var old) || old.Count == 0)
            {
                data[key] = current.OrderBy(x => x).ToList(); Save(data); return new List<ScoreItem>();
            }
            var previous = new HashSet<string>(old);
            var added = new HashSet<string>(current.Except(previous));
            if (!current.SetEquals(previous)) { data[key] = current.OrderBy(x => x).ToList(); Save(data); }
            return scores.Where(x => added.Contains(x.IdentityKey(config))).ToList();
        }
        private Dictionary<string, List<string>> Load()
        {
            if (!File.Exists(_path)) return new Dictionary<string, List<string>>();
            try { return _json.Deserialize<Dictionary<string, List<string>>>(File.ReadAllText(_path)) ?? new Dictionary<string, List<string>>(); }
            catch { return new Dictionary<string, List<string>>(); }
        }
        private void Save(Dictionary<string, List<string>> data) { Directory.CreateDirectory(Path.GetDirectoryName(_path)); File.WriteAllText(_path, _json.Serialize(data)); }
    }
}
