using System;
using System.Collections.Generic;

namespace SCUTScoreChecker.Models
{
    public enum SessionState { Unknown, LoggedOut, LoggingIn, Validating, Ready, Expired, Error }

    public sealed class SessionChangedEventArgs : EventArgs
    {
        public SessionState State { get; set; }
        public string Message { get; set; }
        public ConnectionMode ConnectionMode { get; set; }
        public string ConnectionLabel { get; set; }
        public DateTime? DetectedAt { get; set; }
    }

    public sealed class ScoresFetchedEventArgs : EventArgs
    {
        public AppConfig Config { get; set; }
        public IReadOnlyList<ScoreItem> Scores { get; set; }
    }

    public enum AuthenticationRequiredReason
    {
        Expired,
        RouteChanged,
    }

    public sealed class AuthenticationRequiredEventArgs : EventArgs
    {
        public AuthenticationRequiredReason Reason { get; set; }
        public ConnectionMode ConnectionMode { get; set; }
        public string ConnectionLabel { get; set; }
        public string Title { get; set; }
        public string Message { get; set; }
    }

    public sealed class AuthMetadata
    {
        public string LastMode { get; set; } = "";
        public RouteAuthMetadata CampusDirect { get; set; } = new RouteAuthMetadata();
        public RouteAuthMetadata WebVpn { get; set; } = new RouteAuthMetadata();

        public RouteAuthMetadata ForMode(ConnectionMode mode) =>
            mode == ConnectionMode.CampusDirect ? CampusDirect : WebVpn;

        public Dictionary<string, object> ToDictionary() => new Dictionary<string, object>
        {
            ["version"] = 2,
            ["last_mode"] = LastMode,
            ["routes"] = new Dictionary<string, object>
            {
                ["campus_direct"] = CampusDirect.ToDictionary(),
                ["webvpn"] = WebVpn.ToDictionary(),
            },
        };
    }
}
