using Microsoft.VisualStudio.TestTools.UnitTesting;
using SCUTScoreChecker.Models;
using SCUTScoreChecker.Services;
using System;
using System.Linq;

namespace SCUTScoreChecker.Tests
{
    [TestClass]
    public sealed class ConfigAndParsingTests
    {
        [TestMethod]
        public void AcademicYearChangesInSeptember()
        {
            Assert.AreEqual(2024, AppConfig.CurrentAcademicYear(new DateTime(2025, 8, 31)));
            Assert.AreEqual(2025, AppConfig.CurrentAcademicYear(new DateTime(2025, 9, 1)));
        }

        [TestMethod]
        public void AcademicYearsContainNextCurrentAndPreviousFive()
        {
            var years = AppConfig.AcademicYears(new DateTime(2026, 7, 1));
            CollectionAssert.AreEqual(
                new[] { "2026", "2025", "2024", "2023", "2022", "2021", "2020" },
                years.Select(x => x.Value).ToArray());
            Assert.AreEqual("2025-2026学年", years[1].Label);
        }

        [TestMethod]
        public void SemesterNameAndMappingUseOnlyTwoSemesters()
        {
            var first = AppConfig.FromDictionary(new System.Collections.Generic.Dictionary<string, object> { ["xnm"] = "2025", ["xqm"] = "3" });
            var second = AppConfig.FromDictionary(new System.Collections.Generic.Dictionary<string, object> { ["xnm"] = "2025", ["xqm"] = "12" });
            Assert.AreEqual("2025-2026学年 上学期", first.SemesterName);
            Assert.AreEqual("2025-2026学年 下学期", second.SemesterName);
        }

        [TestMethod]
        public void PushPlusTokenRoundTripsAsPlainConfigField()
        {
            var source = new AppConfig { PushPlusToken = "plain-token" };
            var restored = AppConfig.FromDictionary(source.ToDictionary());
            Assert.AreEqual("plain-token", restored.PushPlusToken);
            Assert.AreEqual("plain-token", source.ToDictionary()["pushplus_token"]);
        }

        [TestMethod]
        public void QueryPayloadContainsDynamicConfigAndRequiredFields()
        {
            var payload = AuthWebViewService.BuildPayload(new AppConfig { Xnm = "2025", Xqm = "12" });
            StringAssert.Contains(payload, "xnm=2025");
            StringAssert.Contains(payload, "xqm=12");
            StringAssert.Contains(payload, "queryModel.showCount=100");
            StringAssert.Contains(payload, "nd=");
        }

        [TestMethod]
        public void GradeParserReadsItemsAndAcceptsEmptyItems()
        {
            var parsed = GradeParser.Parse("{\"items\":[{\"kcmc\":\"微积分\",\"cj\":\"95\",\"jd\":\"4.0\",\"xf\":\"5\"}]}");
            Assert.AreEqual(1, parsed.Scores.Count);
            Assert.AreEqual("微积分", parsed.Scores[0].CourseName);
            Assert.AreEqual("95", parsed.Scores[0].Score);
            Assert.AreEqual(0, GradeParser.Parse("{\"items\":[]}").Scores.Count);
        }

        [TestMethod]
        public void LoginDetectionRecognizesRedirectsAndHtml()
        {
            Assert.IsTrue(AuthWebViewService.LooksLikeLogin("https://sso.scut.edu.cn/cas/login", ""));
            Assert.IsTrue(AuthWebViewService.LooksLikeLogin("", "<h1>统一身份认证</h1>"));
            Assert.IsTrue(AuthWebViewService.LooksLikeLogin(
                "http://jw2018.jw.scut.edu.cn/jwglxt/xtgl/login_slogin.html", ""));
            Assert.IsFalse(AuthWebViewService.LooksLikeLogin(
                RouteEndpoints.WebVpn.GradeQueryUrl, "{\"items\":[]}"));
        }

        [TestMethod]
        public void MessageOriginRequiresExactSchemeHostAndPort()
        {
            Assert.IsTrue(AuthWebViewService.IsExpectedOrigin(
                "https://xsjw2018-jw.webvpn.scut.edu.cn/jwglxt/cjcx/page",
                "https://xsjw2018-jw.webvpn.scut.edu.cn"));
            Assert.IsFalse(AuthWebViewService.IsExpectedOrigin(
                "https://xsjw2018-jw.webvpn.scut.edu.cn.attacker.example/page",
                "https://xsjw2018-jw.webvpn.scut.edu.cn"));
            Assert.IsFalse(AuthWebViewService.IsExpectedOrigin(
                "http://xsjw2018-jw.webvpn.scut.edu.cn/page",
                "https://xsjw2018-jw.webvpn.scut.edu.cn"));
        }

        [TestMethod]
        public void RouteEndpointsContainDirectAndWebVpnUrls()
        {
            Assert.AreEqual("http", new Uri(RouteEndpoints.CampusDirect.GradePageUrl).Scheme);
            Assert.AreEqual("jw2018.jw.scut.edu.cn", new Uri(RouteEndpoints.CampusDirect.GradeQueryUrl).Host);
            Assert.AreEqual("https", new Uri(RouteEndpoints.WebVpn.GradePageUrl).Scheme);
            Assert.AreEqual("xsjw2018-jw.webvpn.scut.edu.cn", new Uri(RouteEndpoints.WebVpn.GradeQueryUrl).Host);
            Assert.IsTrue(AuthWebViewService.IsGradePage(
                RouteEndpoints.CampusDirect.GradePageUrl, RouteEndpoints.CampusDirect));
            Assert.IsFalse(AuthWebViewService.IsGradePage(
                RouteEndpoints.WebVpn.GradePageUrl, RouteEndpoints.CampusDirect));
        }
    }
}
