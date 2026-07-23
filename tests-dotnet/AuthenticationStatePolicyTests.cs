using Microsoft.VisualStudio.TestTools.UnitTesting;
using SCUTScoreChecker.Models;
using SCUTScoreChecker.Services;

namespace SCUTScoreChecker.Tests
{
    [TestClass]
    public sealed class AuthenticationStatePolicyTests
    {
        [TestMethod]
        public void FirstLoginRequiredDoesNotNotify()
        {
            var state = new RouteAuthMetadata();
            var decision = AuthenticationStatePolicy.RequireLogin(state, RouteEndpoints.CampusDirect, false);
            Assert.AreEqual(SessionState.LoggedOut, decision.State);
            Assert.IsNull(decision.Notification);
        }

        [TestMethod]
        public void RouteSwitchNotifiesOnlyOnceUntilLoginSucceeds()
        {
            var state = new RouteAuthMetadata();
            var first = AuthenticationStatePolicy.RequireLogin(state, RouteEndpoints.CampusDirect, true);
            var second = AuthenticationStatePolicy.RequireLogin(state, RouteEndpoints.CampusDirect, true);
            Assert.AreEqual(AuthenticationRequiredReason.RouteChanged, first.Notification.Reason);
            Assert.IsNull(second.Notification);

            AuthenticationStatePolicy.MarkValid(state);
            var afterLogin = AuthenticationStatePolicy.RequireLogin(state, RouteEndpoints.CampusDirect, false);
            Assert.AreEqual(AuthenticationRequiredReason.Expired, afterLogin.Notification.Reason);
        }

        [TestMethod]
        public void ExpiredSessionNotifiesOnlyOnce()
        {
            var state = new RouteAuthMetadata { HadValidSession = true };
            var first = AuthenticationStatePolicy.RequireLogin(state, RouteEndpoints.WebVpn, false);
            var second = AuthenticationStatePolicy.RequireLogin(state, RouteEndpoints.WebVpn, false);
            Assert.AreEqual(SessionState.Expired, first.State);
            Assert.AreEqual(AuthenticationRequiredReason.Expired, first.Notification.Reason);
            Assert.IsNull(second.Notification);
        }
    }
}
