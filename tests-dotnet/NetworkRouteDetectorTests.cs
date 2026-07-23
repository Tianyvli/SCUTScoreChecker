using Microsoft.VisualStudio.TestTools.UnitTesting;
using SCUTScoreChecker.Models;
using SCUTScoreChecker.Services;
using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace SCUTScoreChecker.Tests
{
    [TestClass]
    public sealed class NetworkRouteDetectorTests
    {
        [TestMethod]
        public async Task CampusDirectWinsWhenBothRoutesAreReachable()
        {
            using (var detector = Detector(campus: true, webVpn: true))
            {
                var result = await detector.DetectAsync();
                Assert.AreEqual(ConnectionMode.CampusDirect, result.Mode);
            }
        }

        [TestMethod]
        public async Task WebVpnIsUsedWhenCampusDirectIsUnavailable()
        {
            using (var detector = Detector(campus: false, webVpn: true))
            {
                var result = await detector.DetectAsync();
                Assert.AreEqual(ConnectionMode.WebVpn, result.Mode);
            }
        }

        [TestMethod]
        public async Task UnavailableIsReturnedWhenBothRoutesFail()
        {
            using (var detector = Detector(campus: false, webVpn: false))
            {
                var result = await detector.DetectAsync();
                Assert.AreEqual(ConnectionMode.Unavailable, result.Mode);
            }
        }

        [TestMethod]
        public async Task ProbeFailuresAreTreatedAsUnavailable()
        {
            using (var detector = new NetworkRouteDetector((_, __) => throw new System.Net.Http.HttpRequestException("offline")))
            {
                var result = await detector.DetectAsync();
                Assert.AreEqual(ConnectionMode.Unavailable, result.Mode);
            }
        }

        [TestMethod]
        public void CampusResponseAcceptsKnownServerForExpectedStatuses()
        {
            foreach (var status in new[] { HttpStatusCode.OK, HttpStatusCode.Found, HttpStatusCode.Forbidden })
            {
                using (var response = new HttpResponseMessage(status))
                {
                    response.Headers.TryAddWithoutValidation("Server", "ZFSOFT.Inc");
                    Assert.IsTrue(NetworkRouteDetector.IsCampusResponse(response));
                }
            }
        }

        [TestMethod]
        public void CampusResponseRejectsCaptivePortalAndUnexpectedStatus()
        {
            using (var captive = new HttpResponseMessage(HttpStatusCode.OK))
            {
                captive.Headers.TryAddWithoutValidation("Server", "CaptivePortal");
                Assert.IsFalse(NetworkRouteDetector.IsCampusResponse(captive));
            }
            using (var failure = new HttpResponseMessage(HttpStatusCode.InternalServerError))
            {
                failure.Headers.TryAddWithoutValidation("Server", "ZFSOFT.Inc");
                Assert.IsFalse(NetworkRouteDetector.IsCampusResponse(failure));
            }
        }

        private static NetworkRouteDetector Detector(bool campus, bool webVpn)
        {
            return new NetworkRouteDetector((route, _) =>
                Task.FromResult(route.Mode == ConnectionMode.CampusDirect ? campus : webVpn));
        }
    }
}
