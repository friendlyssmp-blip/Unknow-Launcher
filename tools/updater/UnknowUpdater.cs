// Unknow Launcher standalone updater.
//
// Built with the .NET Framework compiler that ships with Windows, so the
// release can include a tiny executable next to the NSIS installer. It only
// talks to the public GitHub Releases API, ships no keys, and never touches
// Minecraft: it closes the launcher (never java/Minecraft) and runs the same
// per-user NSIS installer the launcher itself uses.

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace UnknowUpdater
{
    internal static class Program
    {
        internal const string Owner = "friendlyssmp-blip";
        internal const string Repo = "Unknow-Launcher";
        internal const string ReleaseApi = "https://api.github.com/repos/" + Owner + "/" + Repo + "/releases/latest";
        internal const string ReleasesPage = "https://github.com/" + Owner + "/" + Repo + "/releases";

        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new UpdaterForm());
        }
    }

    internal sealed class UpdaterForm : Form
    {
        private readonly Label _status;
        private readonly Label _detail;
        private readonly ProgressBar _progress;
        private readonly Button _primary;
        private readonly LinkLabel _releases;
        private string _installDir;
        private string _exePath;
        private string _setupUrl;
        private string _latestVersion;
        private bool _busy;

        public UpdaterForm()
        {
            Text = "Unknow Launcher Updater";
            ClientSize = new Size(470, 210);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(24, 24, 27);
            ForeColor = Color.Gainsboro;
            Font = new Font("Segoe UI", 9f);

            var title = new Label();
            title.Text = "Unknow Launcher";
            title.Font = new Font("Segoe UI Semibold", 14f);
            title.ForeColor = Color.White;
            title.SetBounds(20, 18, 430, 28);
            Controls.Add(title);

            _status = new Label();
            _status.Text = "Checking for updates...";
            _status.SetBounds(20, 56, 430, 22);
            Controls.Add(_status);

            _precisionLabel(out _detail);
            Controls.Add(_detail);

            _progress = new ProgressBar();
            _progress.SetBounds(20, 106, 430, 14);
            _progress.Style = ProgressBarStyle.Continuous;
            _progress.Minimum = 0;
            _progress.Maximum = 100;
            Controls.Add(_progress);

            _primary = new Button();
            _primary.Text = "Close";
            _primary.SetBounds(350, 150, 100, 30);
            _primary.Click += delegate { Close(); };
            Controls.Add(_primary);

            _releases = new LinkLabel();
            _releases.Text = "Open releases page";
            _releases.LinkColor = Color.FromArgb(241, 100, 54);
            _releases.SetBounds(20, 156, 160, 20);
            _releases.LinkClicked += delegate { OpenUrl(Program.ReleasesPage); };
            Controls.Add(_releases);

            Shown += async delegate { await RunAsync(); };
        }

        private void _precisionLabel(out Label label)
        {
            label = new Label();
            label.Text = string.Empty;
            label.ForeColor = Color.DarkGray;
            label.SetBounds(20, 78, 430, 22);
        }

        private void SetStatus(string text, string detail, int percent)
        {
            _status.Text = text;
            _detail.Text = detail ?? string.Empty;
            if (percent < 0)
            {
                _progress.Style = ProgressBarStyle.Marquee;
            }
            else
            {
                _progress.Style = ProgressBarStyle.Continuous;
                _progress.Value = Math.Max(0, Math.Min(100, percent));
            }
        }

        private static void OpenUrl(string url)
        {
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch
            {
                // No browser available: the URL is still readable in the app.
            }
        }

        private async Task RunAsync()
        {
            try
            {
                _busy = true;
                SetStatus("Checking for updates...", "Reading installed version", -1);
                _installDir = FindInstallDir();
                _exePath = FindExecutable(_installDir);
                Version installed = ReadVersion(_exePath);

                string json = await DownloadStringAsync(Program.ReleaseApi);
                string tag = Match(json, "\"tag_name\"\\s*:\\s*\"([^\"]+)\"");
                _setupUrl = Match(json, "\"browser_download_url\"\\s*:\\s*\"([^\"]*-Setup\\.exe)\"");
                if (string.IsNullOrEmpty(tag) || string.IsNullOrEmpty(_setupUrl))
                {
                    throw new InvalidOperationException("The latest release has no Windows installer yet. Try again in a few minutes.");
                }
                _latestVersion = tag.TrimStart('v', 'V');

                if (_installDir == null || _exePath == null || installed == null)
                {
                    SetStatus("Unknow Launcher is not installed.", "Installing v" + _latestVersion, 0);
                    await DownloadAndInstallAsync();
                    return;
                }

                if (installed >= ParseVersion(_latestVersion))
                {
                    SetStatus(
                        "You are up to date (v" + installed + ").",
                        "The latest public release is v" + _latestVersion,
                        100);
                    _primary.Text = "Launch";
                    _primary.Click -= CloseOnClick;
                    _primary.Click += delegate { LaunchApp(); Close(); };
                    return;
                }

                SetStatus("Updating v" + installed + " to v" + _latestVersion + "...", "Downloading installer", 0);
                await DownloadAndInstallAsync();
            }
            catch (Exception error)
            {
                SetStatus("Update failed.", FirstLine(error.Message), 0);
                _primary.Text = "Retry";
                _primary.Click += async delegate { await RunAsync(); };
            }
            finally
            {
                _busy = false;
            }
        }

        private void CloseOnClick(object sender, EventArgs e)
        {
            Close();
        }

        private async Task DownloadAndInstallAsync()
        {
            string target = Path.Combine(Path.GetTempPath(), "UnknowLauncher-" + _latestVersion + "-Setup.exe");
            await DownloadFileAsync(_setupUrl, target);

            SetStatus("Installing v" + _latestVersion + "...", "This takes a few seconds", 100);
            CloseLauncherProcesses();
            int exitCode = RunInstaller(target);
            if (exitCode != 0)
            {
                throw new InvalidOperationException("The installer exited with code " + exitCode + ".");
            }

            _installDir = FindInstallDir();
            _exePath = FindExecutable(_installDir);
            SetStatus("Unknow Launcher v" + _latestVersion + " is ready.", "Minecraft was not touched by this updater", 100);
            _primary.Text = "Launch";
            _primary.Click -= CloseOnClick;
            _primary.Click += delegate { LaunchApp(); Close(); };
        }

        private async Task DownloadFileAsync(string url, string target)
        {
            using (HttpClient client = CreateClient())
            using (HttpResponseMessage response = await client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead))
            {
                if (!response.IsSuccessStatusCode)
                {
                    throw new InvalidOperationException("Download failed (HTTP " + (int)response.StatusCode + ").");
                }
                long total = response.Content.Headers.ContentLength ?? 0;
                using (Stream input = await response.Content.ReadAsStreamAsync())
                using (FileStream output = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    byte[] buffer = new byte[81920];
                    long received = 0;
                    int read;
                    while ((read = await input.ReadAsync(buffer, 0, buffer.Length)) > 0)
                    {
                        await output.WriteAsync(buffer, 0, read);
                        received += read;
                        int percent = total > 0 ? (int)(received * 100 / total) : -1;
                        SetStatus(
                            "Downloading v" + _latestVersion + "...",
                            total > 0
                                ? (received / 1048576) + " of " + (total / 1048576) + " MB"
                                : "Starting download",
                            percent);
                    }
                }
            }
        }

        private static async Task<string> DownloadStringAsync(string url)
        {
            using (HttpClient client = CreateClient())
            {
                return await client.GetStringAsync(url);
            }
        }

        private static HttpClient CreateClient()
        {
            HttpClient client = new HttpClient();
            client.Timeout = TimeSpan.FromMinutes(15);
            client.DefaultRequestHeaders.Add("User-Agent", "UnknowLauncher-Updater");
            client.DefaultRequestHeaders.Add("Accept", "application/vnd.github+json");
            return client;
        }

        private static void CloseLauncherProcesses()
        {
            // Only the launcher: java/Minecraft processes keep running.
            foreach (Process process in Process.GetProcessesByName("Unknow Launcher"))
            {
                try
                {
                    process.Kill();
                    process.WaitForExit(8000);
                }
                catch
                {
                    // A locked file surfaces later as a non-zero installer exit.
                }
            }
        }

        private int RunInstaller(string path)
        {
            ProcessStartInfo info = new ProcessStartInfo(path, "/S");
            info.UseShellExecute = false;
            using (Process process = Process.Start(info))
            {
                if (process == null) return -1;
                process.WaitForExit(15 * 60 * 1000);
                return process.HasExited ? process.ExitCode : -1;
            }
        }

        private void LaunchApp()
        {
            if (_exePath != null && File.Exists(_exePath))
            {
                Process.Start(new ProcessStartInfo(_exePath) { UseShellExecute = true });
            }
        }

        private static string FindInstallDir()
        {
            RegistryHive[] hives = new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine };
            RegistryView[] views = new[] { RegistryView.Registry64, RegistryView.Registry32 };
            foreach (RegistryHive hive in hives)
            {
                foreach (RegistryView view in views)
                {
                    try
                    {
                        using (RegistryKey baseKey = RegistryKey.OpenBaseKey(hive, view))
                        using (RegistryKey uninstall = baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"))
                        {
                            if (uninstall == null) continue;
                            foreach (string name in uninstall.GetSubKeyNames())
                            {
                                using (RegistryKey key = uninstall.OpenSubKey(name))
                                {
                                    if (key == null) continue;
                                    string display = key.GetValue("DisplayName") as string;
                                    if (display == null ||
                                        display.IndexOf("Unknow Launcher", StringComparison.OrdinalIgnoreCase) < 0)
                                    {
                                        continue;
                                    }
                                    string location = key.GetValue("InstallLocation") as string;
                                    if (!string.IsNullOrEmpty(location) && Directory.Exists(location)) return location;
                                    string icon = key.GetValue("DisplayIcon") as string;
                                    if (!string.IsNullOrEmpty(icon))
                                    {
                                        string directory = Path.GetDirectoryName(icon.Trim('"').Split(',')[0]);
                                        if (!string.IsNullOrEmpty(directory) && Directory.Exists(directory)) return directory;
                                    }
                                }
                            }
                        }
                    }
                    catch
                    {
                        // Registry access can be denied; the folder fallbacks cover it.
                    }
                }
            }

            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new string[]
            {
                Path.Combine(localAppData, @"Programs\Unknow Launcher"),
                Path.Combine(localAppData, @"Programs\unknow-launcher"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Unknow Launcher")
            };
            foreach (string path in candidates)
            {
                if (Directory.Exists(path)) return path;
            }
            return null;
        }

        private static string FindExecutable(string directory)
        {
            if (string.IsNullOrEmpty(directory)) return null;
            string[] names = new string[] { "Unknow Launcher.exe", "unknow-launcher.exe" };
            foreach (string name in names)
            {
                string candidate = Path.Combine(directory, name);
                if (File.Exists(candidate)) return candidate;
            }
            try
            {
                string[] found = Directory.GetFiles(directory, "*.exe");
                return found.Length > 0 ? found[0] : null;
            }
            catch
            {
                return null;
            }
        }

        private static Version ReadVersion(string exePath)
        {
            if (string.IsNullOrEmpty(exePath) || !File.Exists(exePath)) return null;
            try
            {
                FileVersionInfo info = FileVersionInfo.GetVersionInfo(exePath);
                string raw = info.ProductVersion ?? info.FileVersion;
                return string.IsNullOrEmpty(raw) ? null : ParseVersion(raw);
            }
            catch
            {
                return null;
            }
        }

        private static Version ParseVersion(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return new Version(0, 0, 0);
            Match match = Regex.Match(raw, "(\\d+)\\.(\\d+)(?:\\.(\\d+))?(?:\\.(\\d+))?");
            if (!match.Success) return new Version(0, 0, 0);
            int major = int.Parse(match.Groups[1].Value);
            int minor = int.Parse(match.Groups[2].Value);
            int build = match.Groups[3].Success ? int.Parse(match.Groups[3].Value) : 0;
            int revision = match.Groups[4].Success ? int.Parse(match.Groups[4].Value) : 0;
            return new Version(major, minor, build, revision);
        }

        private static string Match(string text, string pattern)
        {
            Match match = Regex.Match(text, pattern);
            return match.Success ? match.Groups[1].Value : null;
        }

        private static string FirstLine(string text)
        {
            if (string.IsNullOrEmpty(text)) return "Unknown error.";
            int index = text.IndexOfAny(new char[] { '\r', '\n' });
            return index < 0 ? text : text.Substring(0, index);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (_busy && e.CloseReason == CloseReason.UserClosing && _progress.Style != ProgressBarStyle.Marquee)
            {
                // Keep the window alive while the installer is running.
                DialogResult answer = MessageBox.Show(
                    "The update is still in progress. Close anyway?",
                    "Unknow Launcher Updater",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question);
                if (answer != DialogResult.Yes) e.Cancel = true;
            }
            base.OnFormClosing(e);
        }
    }
}
