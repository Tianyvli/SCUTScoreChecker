using SCUTScoreChecker.Models;

namespace SCUTScoreChecker.Services
{
    internal sealed class AuthenticationDecision
    {
        public SessionState State { get; set; }
        public string Message { get; set; }
        public AuthenticationRequiredEventArgs Notification { get; set; }
    }

    internal static class AuthenticationStatePolicy
    {
        public static AuthenticationDecision RequireLogin(
            RouteAuthMetadata routeState,
            RouteEndpoints route,
            bool routeChanged)
        {
            var decision = new AuthenticationDecision();
            if (routeState.HadValidSession)
            {
                decision.State = SessionState.Expired;
                decision.Message = route.Label + " · 登录态已失效，请重新登录";
                if (!routeState.ExpiryNotified)
                {
                    routeState.ExpiryNotified = true;
                    decision.Notification = new AuthenticationRequiredEventArgs
                    {
                        Reason = AuthenticationRequiredReason.Expired,
                        ConnectionMode = route.Mode,
                        ConnectionLabel = route.Label,
                        Title = "SCUT 登录态已失效",
                        Message = route.Label + "定时查询已暂停，请重新登录。",
                    };
                }
            }
            else if (routeChanged)
            {
                decision.State = SessionState.LoggedOut;
                decision.Message = "网络已切换到" + route.Label + "，请登录";
                if (!routeState.LoginRequiredNotified)
                {
                    routeState.LoginRequiredNotified = true;
                    decision.Notification = new AuthenticationRequiredEventArgs
                    {
                        Reason = AuthenticationRequiredReason.RouteChanged,
                        ConnectionMode = route.Mode,
                        ConnectionLabel = route.Label,
                        Title = "SCUT 网络环境已切换",
                        Message = "已切换到" + route.Label + "，定时查询已暂停，请打开应用登录。",
                    };
                }
            }
            else
            {
                decision.State = SessionState.LoggedOut;
                decision.Message = route.Label + " · 未登录";
            }

            routeState.HadValidSession = false;
            return decision;
        }

        public static void MarkValid(RouteAuthMetadata routeState)
        {
            routeState.HadValidSession = true;
            routeState.ExpiryNotified = false;
            routeState.LoginRequiredNotified = false;
        }
    }
}
