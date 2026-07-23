using Microsoft.VisualStudio.TestTools.UnitTesting;
using SCUTScoreChecker.Models;
using SCUTScoreChecker.Services;
using System;
using System.IO;

namespace SCUTScoreChecker.Tests
{
    [TestClass]
    public sealed class AuthMetadataStoreTests
    {
        private string _directory;
        private string _path;

        [TestInitialize]
        public void Initialize()
        {
            _directory = Path.Combine(Path.GetTempPath(), "SCUTScoreChecker.AuthTests", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(_directory);
            _path = Path.Combine(_directory, "auth_state.json");
        }

        [TestCleanup]
        public void Cleanup()
        {
            if (Directory.Exists(_directory)) Directory.Delete(_directory, true);
        }

        [TestMethod]
        public void VersionOneStateMigratesToWebVpn()
        {
            File.WriteAllText(_path, "{\"had_valid_session\":true,\"expiry_notified\":false}");
            var state = new AuthMetadataStore(_path).Load();
            Assert.IsTrue(state.WebVpn.HadValidSession);
            Assert.IsFalse(state.CampusDirect.HadValidSession);
            Assert.AreEqual(RouteEndpoints.WebVpn.Key, state.LastMode);
        }

        [TestMethod]
        public void RouteStatesRoundTripIndependently()
        {
            var store = new AuthMetadataStore(_path);
            var state = new AuthMetadata { LastMode = RouteEndpoints.CampusDirect.Key };
            state.CampusDirect.HadValidSession = true;
            state.WebVpn.LoginRequiredNotified = true;
            store.Save(state);

            var restored = store.Load();
            Assert.IsTrue(restored.CampusDirect.HadValidSession);
            Assert.IsFalse(restored.WebVpn.HadValidSession);
            Assert.IsTrue(restored.WebVpn.LoginRequiredNotified);
            Assert.AreEqual(RouteEndpoints.CampusDirect.Key, restored.LastMode);
        }
    }
}
