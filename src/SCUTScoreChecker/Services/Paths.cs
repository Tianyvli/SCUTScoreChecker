using System;
using System.Collections.Generic;
using System.IO;

namespace SCUTScoreChecker.Services
{
    public static class Paths
    {
        public static string AppDataDirectory => Ensure(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "SCUTScoreChecker"));
        public static string LocalDataDirectory => Ensure(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SCUTScoreChecker"));
        public static string ConfigFile => Path.Combine(AppDataDirectory, "config.json");
        public static string HistoryFile => Path.Combine(AppDataDirectory, "grade_history.json");
        public static string AuthStateFile => Path.Combine(AppDataDirectory, "auth_state.json");
        public static string LogFile => Path.Combine(AppDataDirectory, "app.log");
        public static string WebViewProfile => Ensure(Path.Combine(LocalDataDirectory, "WebView2"));
        private static string Ensure(string path) { Directory.CreateDirectory(path); return path; }
    }

    public static class AppLog
    {
        private static readonly object Sync = new object();
        private static readonly Queue<string> Recent = new Queue<string>();
        public static void Info(string message) => Write("INFO", message, null);
        public static void Error(string message, Exception ex = null) => Write("ERROR", message, ex);
        public static IReadOnlyList<string> Snapshot()
        {
            lock (Sync) return Recent.ToArray();
        }
        private static void Write(string level, string message, Exception ex)
        {
            lock (Sync)
            {
                Recent.Enqueue($"{DateTime.Now:HH:mm:ss} [{level}] {message}");
                while (Recent.Count > 8) Recent.Dequeue();
                File.AppendAllText(Paths.LogFile, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [{level}] {message}{(ex == null ? "" : Environment.NewLine + ex)}{Environment.NewLine}");
            }
        }
    }
}
