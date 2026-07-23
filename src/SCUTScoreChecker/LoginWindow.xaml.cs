using Microsoft.Web.WebView2.Core;
using System;
using System.ComponentModel;
using System.Threading.Tasks;
using System.Windows;

namespace SCUTScoreChecker
{
    public partial class LoginWindow : Window
    {
        private bool _allowClose;
        private bool _suppressCancel;
        public event EventHandler LoginCancelled;
        public LoginWindow() { InitializeComponent(); Closing += OnClosing; }
        public CoreWebView2 Core => LoginWebView.CoreWebView2;
        public Uri Source => LoginWebView.Source;

        public async Task InitializeAsync(CoreWebView2Environment environment)
        {
            Opacity = 0; ShowActivated = false; Left = -32000; Top = -32000; Show();
            await LoginWebView.EnsureCoreWebView2Async(environment);
            LoginWebView.CoreWebView2.Settings.AreDevToolsEnabled = false;
            LoginWebView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
            Hide(); Opacity = 1; ShowActivated = true; WindowStartupLocation = WindowStartupLocation.CenterOwner;
        }

        public void ShowLogin(string url)
        {
            StatusText.Text = "等待扫码登录";
            if (!IsVisible) Show();
            Activate();
            LoginWebView.CoreWebView2.Navigate(url);
        }

        public void SetStatus(string message) => StatusText.Text = message;
        public void Navigate(string url) => LoginWebView.CoreWebView2.Navigate(url);
        public Task<string> ExecuteScriptAsync(string script) => LoginWebView.CoreWebView2.ExecuteScriptAsync(script);
        public void HideAfterLogin()
        {
            _suppressCancel = true;
            if (IsVisible) Hide();
            _suppressCancel = false;
        }
        public void ClosePermanently() { _allowClose = true; Close(); }

        private void OnClosing(object sender, CancelEventArgs e)
        {
            if (_allowClose) return;
            e.Cancel = true;
            Hide();
            RaiseCancelled();
        }
        private void ReloadButton_Click(object sender, RoutedEventArgs e) => LoginWebView.Reload();
        private void CancelButton_Click(object sender, RoutedEventArgs e)
        {
            Hide();
            RaiseCancelled();
        }
        private void RaiseCancelled()
        {
            if (!_suppressCancel) LoginCancelled?.Invoke(this, EventArgs.Empty);
        }
    }
}
