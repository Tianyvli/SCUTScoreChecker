using Microsoft.VisualStudio.TestTools.UnitTesting;
using SCUTScoreChecker.Models;
using SCUTScoreChecker.Services;
using System;
using System.Collections.Generic;
using System.IO;

namespace SCUTScoreChecker.Tests
{
    [TestClass]
    public sealed class GradeHistoryTests
    {
        private string _directory;
        private string _path;
        private AppConfig _config;

        [TestInitialize]
        public void Initialize()
        {
            _directory = Path.Combine(Path.GetTempPath(), "SCUTScoreChecker.Tests", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(_directory);
            _path = Path.Combine(_directory, "history.json");
            _config = new AppConfig { Xnm = "2025", Xqm = "12" };
        }

        [TestCleanup]
        public void Cleanup()
        {
            if (Directory.Exists(_directory)) Directory.Delete(_directory, true);
        }

        [TestMethod]
        public void FirstQueryInitializesWithoutNotificationAndNoChangeStaysQuiet()
        {
            var history = new GradeHistory(_path);
            var scores = Scores(new ScoreItem { CourseName = "微积分", Score = "90" });
            Assert.AreEqual(0, history.CompareAndUpdate(_config, scores).Count);
            Assert.IsTrue(File.Exists(_path));
            Assert.AreEqual(0, history.CompareAndUpdate(_config, scores).Count);
        }

        [TestMethod]
        public void AddedAndChangedScoresAreReturned()
        {
            var history = new GradeHistory(_path);
            history.CompareAndUpdate(_config, Scores(new ScoreItem { CourseName = "微积分", Score = "90" }));
            var added = history.CompareAndUpdate(_config, Scores(
                new ScoreItem { CourseName = "微积分", Score = "95" },
                new ScoreItem { CourseName = "大学物理", Score = "88" }));
            Assert.AreEqual(2, added.Count);
        }

        [TestMethod]
        public void EmptyListDoesNotErasePreviousHistory()
        {
            var history = new GradeHistory(_path);
            var scores = Scores(new ScoreItem { CourseName = "微积分", Score = "90" });
            history.CompareAndUpdate(_config, scores);
            Assert.AreEqual(0, history.CompareAndUpdate(_config, Scores()).Count);
            Assert.AreEqual(0, history.CompareAndUpdate(_config, scores).Count);
        }

        [TestMethod]
        public void SemestersHaveIndependentHistory()
        {
            var history = new GradeHistory(_path);
            var scores = Scores(new ScoreItem { CourseName = "微积分", Score = "90" });
            history.CompareAndUpdate(_config, scores);
            var other = new AppConfig { Xnm = "2025", Xqm = "3" };
            Assert.AreEqual(0, history.CompareAndUpdate(other, scores).Count);
        }

        private static IReadOnlyList<ScoreItem> Scores(params ScoreItem[] items) => items;
    }
}
