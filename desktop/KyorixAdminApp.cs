using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace KyorixAdminDesktop
{
    internal static class Program
    {
        private const string TargetUrl = "https://kyorix-mgr.vercel.app/?desktop=1#admin";

        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            AppDomain.CurrentDomain.AssemblyResolve += ResolveEmbeddedAssembly;

            try
            {
                string loaderDir = EnsureNativeWebView2Loader();
                StartDesktopShell(loaderDir);
            }
            catch (Exception ex)
            {
                HandleStartupFailure(ex);
            }
        }

        private static Assembly ResolveEmbeddedAssembly(object sender, ResolveEventArgs args)
        {
            string requested = new AssemblyName(args.Name).Name + ".dll";
            Assembly self = Assembly.GetExecutingAssembly();
            using (Stream stream = self.GetManifestResourceStream(requested))
            {
                if (stream == null) return null;
                byte[] buffer = new byte[stream.Length];
                int read = 0;
                while (read < buffer.Length)
                {
                    int n = stream.Read(buffer, read, buffer.Length - read);
                    if (n <= 0) break;
                    read += n;
                }
                return Assembly.Load(buffer);
            }
        }

        private static string EnsureNativeWebView2Loader()
        {
            string arch = Environment.Is64BitProcess ? "x64" : "x86";
            string resourceName = Environment.Is64BitProcess ? "WebView2Loader.x64.dll" : "WebView2Loader.x86.dll";
            string dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "KyorixAdmin",
                "runtime",
                "v1",
                arch
            );
            Directory.CreateDirectory(dir);
            string dllPath = Path.Combine(dir, "WebView2Loader.dll");

            if (!File.Exists(dllPath) || new FileInfo(dllPath).Length == 0)
            {
                Assembly self = Assembly.GetExecutingAssembly();
                using (Stream stream = self.GetManifestResourceStream(resourceName))
                {
                    if (stream != null)
                    {
                        using (FileStream fs = new FileStream(dllPath, FileMode.Create, FileAccess.Write, FileShare.Read))
                        {
                            stream.CopyTo(fs);
                        }
                    }
                }
            }
            return dir;
        }

        // Keep WebView2 types isolated in a separate JIT method so AssemblyResolve loads them first
        private static void StartDesktopShell(string nativeLoaderDir)
        {
            Application.Run(new KyorixMainForm(TargetUrl, nativeLoaderDir));
        }

        private static void HandleStartupFailure(Exception ex)
        {
            if (TryLaunchEdgeAppFallback(TargetUrl))
            {
                return;
            }
            MessageBox.Show(
                "Kyorix Admin Portal could not initialize the Microsoft Edge WebView2 runtime.\n\n" +
                "Details: " + ex.Message + "\n\n" +
                "Please install the Microsoft Edge WebView2 Runtime from Microsoft and re-open Kyorix-Admin.exe.",
                "Kyorix Sports Manager",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning
            );
        }

        internal static bool TryLaunchEdgeAppFallback(string url)
        {
            string[] candidates = new[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft", "Edge", "Application", "msedge.exe")
            };

            string edgePath = null;
            foreach (string path in candidates)
            {
                if (File.Exists(path))
                {
                    edgePath = path;
                    break;
                }
            }
            if (edgePath == null) return false;

            string userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "KyorixAdmin",
                "EdgeProfile"
            );
            Directory.CreateDirectory(userDataDir);

            Process.Start(new ProcessStartInfo
            {
                FileName = edgePath,
                Arguments = string.Format("--app=\"{0}\" --user-data-dir=\"{1}\" --class=\"KyorixAdminPortal\"", url, userDataDir),
                UseShellExecute = false
            });
            return true;
        }
    }

    internal sealed class KyorixMainForm : Form
    {
        private readonly string _targetUrl;
        private readonly string _nativeLoaderDir;
        private readonly Panel _splashPanel;
        private readonly Label _statusLabel;
        private WebView2 _webView;
        private bool _isFullscreen;
        private FormWindowState _prevWindowState = FormWindowState.Normal;
        private FormBorderStyle _prevBorderStyle = FormBorderStyle.Sizable;

        public KyorixMainForm(string targetUrl, string nativeLoaderDir)
        {
            _targetUrl = targetUrl;
            _nativeLoaderDir = nativeLoaderDir;

            Text = "Kyorix Sports Manager — Admin Portal";
            Width = 1366;
            Height = 860;
            MinimumSize = new Size(1024, 640);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(15, 23, 42);
            KeyPreview = true;

            try
            {
                using (Stream iconStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("kyorix.ico"))
                {
                    if (iconStream != null)
                    {
                        Icon = new Icon(iconStream);
                    }
                }
            }
            catch { }

            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.FromArgb(248, 250, 252)
            };

            _splashPanel = new Panel
            {
                Dock = DockStyle.Fill,
                BackColor = Color.FromArgb(15, 23, 42)
            };

            Label titleLabel = new Label
            {
                Text = "KYORIX SPORTS MANAGER",
                ForeColor = Color.White,
                Font = new Font("Segoe UI", 20f, FontStyle.Bold),
                AutoSize = false,
                TextAlign = ContentAlignment.MiddleCenter,
                Dock = DockStyle.Top,
                Height = 48
            };

            _statusLabel = new Label
            {
                Text = "Connecting to Federation Master Admin Portal...",
                ForeColor = Color.FromArgb(148, 163, 184),
                Font = new Font("Segoe UI", 10.5f, FontStyle.Regular),
                AutoSize = false,
                TextAlign = ContentAlignment.MiddleCenter,
                Dock = DockStyle.Top,
                Height = 32
            };

            Panel centerBox = new Panel
            {
                Width = 520,
                Height = 90,
                BackColor = Color.Transparent
            };
            centerBox.Controls.Add(_statusLabel);
            centerBox.Controls.Add(titleLabel);
            _splashPanel.Controls.Add(centerBox);
            _splashPanel.Resize += (s, e) =>
            {
                centerBox.Left = Math.Max(0, (_splashPanel.ClientSize.Width - centerBox.Width) / 2);
                centerBox.Top = Math.Max(0, (_splashPanel.ClientSize.Height - centerBox.Height) / 2);
            };

            Controls.Add(_webView);
            Controls.Add(_splashPanel);
            _splashPanel.BringToFront();

            KeyDown += OnKeyDown;
            Load += async (s, e) => await InitializeWebViewAsync();
        }

        private async Task InitializeWebViewAsync()
        {
            try
            {
                if (!string.IsNullOrEmpty(_nativeLoaderDir) && Directory.Exists(_nativeLoaderDir))
                {
                    CoreWebView2Environment.SetLoaderDllFolderPath(_nativeLoaderDir);
                }

                string userDataFolder = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "KyorixAdmin",
                    "UserData"
                );
                Directory.CreateDirectory(userDataFolder);

                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);
                await _webView.EnsureCoreWebView2Async(env);

                CoreWebView2 core = _webView.CoreWebView2;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = true;
                core.Settings.AreDefaultScriptDialogsEnabled = true;
                core.Settings.IsBuiltInErrorPageEnabled = true;
                if (!string.IsNullOrEmpty(core.Settings.UserAgent) && !core.Settings.UserAgent.Contains("KyorixDesktop"))
                {
                    core.Settings.UserAgent = core.Settings.UserAgent + " KyorixDesktop/1.0";
                }

                core.NewWindowRequested += (sender, args) =>
                {
                    string uri = args.Uri ?? string.Empty;
                    if (uri.StartsWith("https://kyorix-mgr.vercel.app", StringComparison.OrdinalIgnoreCase))
                    {
                        // Keep internal app routes inside Kyorix window unless user opens external links
                        return;
                    }
                    args.Handled = true;
                    try
                    {
                        Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true });
                    }
                    catch { }
                };

                core.NavigationCompleted += (sender, args) =>
                {
                    if (_splashPanel.Visible)
                    {
                        _splashPanel.Visible = false;
                    }
                };

                _webView.Source = new Uri(_targetUrl);
            }
            catch (Exception ex)
            {
                if (Program.TryLaunchEdgeAppFallback(_targetUrl))
                {
                    BeginInvoke((Action)(() => Close()));
                    return;
                }
                _statusLabel.Text = "WebView2 failed to initialize: " + ex.Message;
                _statusLabel.ForeColor = Color.FromArgb(248, 113, 113);
            }
        }

        private void OnKeyDown(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.F5 && _webView != null && _webView.CoreWebView2 != null)
            {
                _webView.CoreWebView2.Reload();
                e.Handled = true;
            }
            else if (e.KeyCode == Keys.F11)
            {
                ToggleFullscreen();
                e.Handled = true;
            }
        }

        private void ToggleFullscreen()
        {
            if (!_isFullscreen)
            {
                _prevWindowState = WindowState;
                _prevBorderStyle = FormBorderStyle;
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Maximized;
                _isFullscreen = true;
            }
            else
            {
                FormBorderStyle = _prevBorderStyle;
                WindowState = _prevWindowState;
                _isFullscreen = false;
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                if (_webView != null)
                {
                    _webView.Dispose();
                    _webView = null;
                }
            }
            base.Dispose(disposing);
        }
    }
}
