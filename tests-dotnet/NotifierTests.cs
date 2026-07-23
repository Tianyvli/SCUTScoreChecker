using Microsoft.VisualStudio.TestTools.UnitTesting;
using SCUTScoreChecker.Models;
using SCUTScoreChecker.Services;
using System;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace SCUTScoreChecker.Tests
{
    [TestClass]
    public sealed class NotifierTests
    {
        [TestMethod]
        public async Task PushBusinessFailureDoesNotBlockDesktopNotification()
        {
            var desktopCalled = false;
            using (var http = new HttpClient(new StubHandler("{\"code\":500,\"msg\":\"token 无效\"}")))
            using (var notifier = new Notifier(() => "test-token", (_, __) => desktopCalled = true, http))
            {
                var config = new AppConfig { NotifyPushPlus = true, NotifyDesktop = true };
                var score = new ScoreItem { CourseName = "微积分", Score = "95" };
                var results = await notifier.SendNewScoresAsync(config, new[] { score }, new[] { score });
                Assert.AreEqual(2, results.Count);
                Assert.IsFalse(results[0].Ok);
                Assert.IsTrue(results[1].Ok, results[1].Message);
                Assert.IsTrue(desktopCalled);
            }
        }

        [TestMethod]
        public async Task SessionExpiryPushIgnoresGradeNotificationSwitch()
        {
            using (var http = new HttpClient(new StubHandler("{\"code\":200,\"msg\":\"执行成功\"}")))
            using (var notifier = new Notifier(() => "test-token", (_, __) => { }, http))
            {
                var results = await notifier.SendSessionExpiredAsync();
                Assert.AreEqual(2, results.Count);
                Assert.IsTrue(results[0].Ok);
                Assert.IsTrue(results[1].Ok, results[1].Message);
            }
        }

        private sealed class StubHandler : HttpMessageHandler
        {
            private readonly string _response;
            public StubHandler(string response) { _response = response; }
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            {
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(_response) });
            }
        }
    }
}
