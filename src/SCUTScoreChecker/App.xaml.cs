using System;
using System.Threading.Tasks;
using System.Windows;

namespace SCUTScoreChecker
{
    public partial class App : Application
    {
        protected override async void OnStartup(StartupEventArgs e)
        {
            base.OnStartup(e);
            DispatcherUnhandledException += (_, args) =>
            {
                Services.AppLog.Error("未处理的界面异常", args.Exception);
                MessageBox.Show("应用发生错误，详情已写入 app.log。", "SCUT 成绩查询", MessageBoxButton.OK, MessageBoxImage.Error);
                args.Handled = true;
            };

            try
            {
                Services.AppLog.Info("应用启动");
                var window = new MainWindow();
                MainWindow = window;
                await window.InitializeAsync();
                if (!window.Config.StartMinimized)
                    window.Show();
            }
            catch (Exception ex)
            {
                Services.AppLog.Error("应用启动失败", ex);
                MessageBox.Show("应用启动失败：" + ex.Message, "SCUT 成绩查询", MessageBoxButton.OK, MessageBoxImage.Error);
                Shutdown(1);
            }
        }
    }
}
