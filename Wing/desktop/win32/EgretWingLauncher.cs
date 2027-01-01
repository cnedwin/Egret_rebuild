// SPDX-License-Identifier: Apache-2.0
// Egret Wing Native Windows Desktop Client Shell & Sidecar Crash Auto-Guardian
// Compiles cleanly with built-in Windows Framework64 csc.exe (C# 5 compatible, zero external SDK required).

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Egret Wing Desktop Studio")]
[assembly: AssemblyProduct("白鹭引擎 7 · Egret Wing")]
[assembly: AssemblyCompany("Egret Engine Team")]
[assembly: AssemblyVersion("1.10.0.0")]
[assembly: AssemblyFileVersion("1.10.0.0")]
[assembly: AssemblyInformationalVersion("1.10.0")]

namespace EgretWingDesktop
{
    internal sealed class HotkeyMessageWindow : NativeWindow, IDisposable
    {
        private const int WM_HOTKEY = 0x0312;
        private const int HOTKEY_ID = 0x4547;
        private const uint MOD_ALT = 0x0001;
        private const uint MOD_SHIFT = 0x0004;
        private const uint VK_W = 0x57;

        [DllImport("user32.dll")]
        private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll")]
        private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        private readonly Action _onHotkey;
        private bool _registered;

        public HotkeyMessageWindow(Action onHotkey)
        {
            _onHotkey = onHotkey;
            CreateHandle(new CreateParams());
            _registered = RegisterHotKey(this.Handle, HOTKEY_ID, MOD_ALT | MOD_SHIFT, VK_W);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_HOTKEY && _onHotkey != null)
            {
                _onHotkey();
            }
            base.WndProc(ref m);
        }

        public void Dispose()
        {
            if (_registered && this.Handle != IntPtr.Zero)
            {
                UnregisterHotKey(this.Handle, HOTKEY_ID);
                _registered = false;
            }
            if (this.Handle != IntPtr.Zero)
            {
                DestroyHandle();
            }
        }
    }

    internal sealed class WingTrayAppContext : ApplicationContext
    {
        private readonly string _appDir;
        private readonly string _nodeExe;
        private readonly string _entryMjs;
        private readonly int _port;
        private readonly object _procLock = new object();

        private Process _sidecar;
        private Process _windowProc;
        private volatile bool _shuttingDown;
        private int _watchdogRestarts;
        private NotifyIcon _trayIcon;
        private HotkeyMessageWindow _hotkeyWin;

        public WingTrayAppContext(string appDir, int port)
        {
            _appDir = appDir;
            _port = port;
            _nodeExe = FindNodeExecutable(appDir);
            _entryMjs = Path.Combine(appDir, "bin", "egret-wing.mjs");

            StartWatchdogThread();
            WaitForHealth(8500);
            SetupSystemTrayAndHotkeys();
            OpenAppWindow();
        }

        public static string FindNodeExecutable(string appDir)
        {
            string bundled = Path.Combine(appDir, "runtime", "node.exe");
            if (File.Exists(bundled)) return bundled;
            string parentBundled = Path.Combine(appDir, "..", "runtime", "node.exe");
            if (File.Exists(parentBundled)) return Path.GetFullPath(parentBundled);
            return "node.exe";
        }

        private void SetupSystemTrayAndHotkeys()
        {
            Icon appIcon = SystemIcons.Application;
            try
            {
                Icon extracted = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (extracted != null) appIcon = extracted;
            }
            catch { }

            ContextMenu menu = new ContextMenu();
            menu.MenuItems.Add("打开 白鹭引擎 7 · Wing 工作台 (Alt+Shift+W)", delegate { OpenAppWindow(); });
            menu.MenuItems.Add("打开个人游戏项目文件夹", delegate { OpenUserProjectsFolder(); });
            menu.MenuItems.Add("重启后台引擎守护服务", delegate { RestartSidecarNow(); });
            menu.MenuItems.Add("-");
            menu.MenuItems.Add("退出 Egret Wing", delegate { ShutdownAndExit(); });

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = appIcon;
            _trayIcon.Text = String.Format("白鹭引擎 7 · Egret Wing (端口 {0})", _port);
            _trayIcon.ContextMenu = menu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += delegate { OpenAppWindow(); };

            _hotkeyWin = new HotkeyMessageWindow(delegate { OpenAppWindow(); });
        }

        private void StartWatchdogThread()
        {
            Thread t = new Thread(delegate()
            {
                while (!_shuttingDown)
                {
                    Process p = SpawnSidecar(_watchdogRestarts);
                    lock (_procLock)
                    {
                        _sidecar = p;
                    }
                    if (p != null)
                    {
                        try { p.WaitForExit(); } catch { }
                    }
                    if (_shuttingDown) break;
                    Interlocked.Increment(ref _watchdogRestarts);
                    Thread.Sleep(550);
                }
            });
            t.IsBackground = true;
            t.Name = "EgretWingSidecarWatchdog";
            t.Start();
        }

        private Process SpawnSidecar(int restartCount)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = _nodeExe;
                psi.Arguments = String.Format("\"{0}\" --no-open --port={1}", _entryMjs, _port);
                psi.WorkingDirectory = _appDir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.EnvironmentVariables["EGRET_WING_DESKTOP_SHELL"] = "1";
                psi.EnvironmentVariables["EGRET_WING_BASE_DIR"] = _appDir;
                psi.EnvironmentVariables["EGRET_WING_WATCHDOG_RESTARTS"] = restartCount.ToString();
                return Process.Start(psi);
            }
            catch
            {
                return null;
            }
        }

        private bool WaitForHealth(int timeoutMs)
        {
            string url = String.Format("http://127.0.0.1:{0}/api/health", _port);
            Stopwatch sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                    req.Timeout = 800;
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    {
                        if ((int)resp.StatusCode == 200) return true;
                    }
                }
                catch { }
                Thread.Sleep(120);
            }
            return false;
        }

        private void OpenAppWindow()
        {
            string url = String.Format("http://127.0.0.1:{0}/?desktop=1", _port);
            string browserExe = FindChromiumAppHost();
            if (!String.IsNullOrEmpty(browserExe))
            {
                try
                {
                    string profileDir = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "EgretWing",
                        "DesktopWindowProfile"
                    );
                    Directory.CreateDirectory(profileDir);
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = browserExe;
                    psi.Arguments = String.Format(
                        "--app=\"{0}\" --window-size=1520,940 --user-data-dir=\"{1}\" --no-first-run --no-default-browser-check",
                        url,
                        profileDir
                    );
                    psi.UseShellExecute = false;
                    _windowProc = Process.Start(psi);
                    return;
                }
                catch { }
            }
            try { Process.Start(url); } catch { }
        }

        private static string FindChromiumAppHost()
        {
            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Google\\Chrome\\Application\\chrome.exe")
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                if (!String.IsNullOrEmpty(candidates[i]) && File.Exists(candidates[i]))
                {
                    return candidates[i];
                }
            }
            return null;
        }

        private void OpenUserProjectsFolder()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".egret-wing", "projects");
            Directory.CreateDirectory(dir);
            try { Process.Start("explorer.exe", String.Format("\"{0}\"", dir)); } catch { }
        }

        private void RestartSidecarNow()
        {
            lock (_procLock)
            {
                if (_sidecar != null && !_sidecar.HasExited)
                {
                    try { _sidecar.Kill(); } catch { }
                }
            }
        }

        private void ShutdownAndExit()
        {
            _shuttingDown = true;
            if (_hotkeyWin != null) _hotkeyWin.Dispose();
            if (_trayIcon != null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
            }
            lock (_procLock)
            {
                if (_sidecar != null && !_sidecar.HasExited)
                {
                    try { _sidecar.Kill(); } catch { }
                }
            }
            if (_windowProc != null && !_windowProc.HasExited)
            {
                try { _windowProc.CloseMainWindow(); } catch { }
            }
            Application.Exit();
        }
    }

    internal static class Program
    {
        public static int PickAvailablePort(int preferred)
        {
            try
            {
                TcpListener l1 = new TcpListener(IPAddress.Loopback, preferred);
                l1.Start();
                int actual = ((IPEndPoint)l1.LocalEndpoint).Port;
                l1.Stop();
                return actual;
            }
            catch
            {
                TcpListener l2 = new TcpListener(IPAddress.Loopback, 0);
                l2.Start();
                int p = ((IPEndPoint)l2.LocalEndpoint).Port;
                l2.Stop();
                return p;
            }
        }

        private static string FetchString(string url)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Timeout = 1500;
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        private static int RunHeadlessWatchdogSelfTest(string appDir, string outFile)
        {
            string nodeExe = WingTrayAppContext.FindNodeExecutable(appDir);
            string entryMjs = Path.Combine(appDir, "bin", "egret-wing.mjs");
            int port = PickAvailablePort(0);
            string healthUrl = String.Format("http://127.0.0.1:{0}/api/health", port);

            object procLock = new object();
            Process currentProc = null;
            bool shuttingDown = false;
            int restarts = 0;

            Thread watchdog = new Thread(delegate()
            {
                while (!shuttingDown)
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = nodeExe;
                    psi.Arguments = String.Format("\"{0}\" --no-open --port={1}", entryMjs, port);
                    psi.WorkingDirectory = appDir;
                    psi.UseShellExecute = false;
                    psi.CreateNoWindow = true;
                    // Prove ZERO dependency on system Node in PATH!
                    psi.EnvironmentVariables["PATH"] = Environment.SystemDirectory;
                    psi.EnvironmentVariables["EGRET_WING_TELEMETRY"] = "0";
                    psi.EnvironmentVariables["EGRET_WING_DESKTOP_SHELL"] = "1";
                    psi.EnvironmentVariables["EGRET_WING_WATCHDOG_RESTARTS"] = restarts.ToString();
                    Process p = Process.Start(psi);
                    lock (procLock) { currentProc = p; }
                    if (p != null) { try { p.WaitForExit(); } catch { } }
                    if (shuttingDown) break;
                    Interlocked.Increment(ref restarts);
                    Thread.Sleep(350);
                }
            });
            watchdog.IsBackground = true;
            watchdog.Start();

            try
            {
                // 1. Wait for initial boot
                string firstHealth = null;
                Stopwatch sw = Stopwatch.StartNew();
                while (sw.ElapsedMilliseconds < 9000)
                {
                    try { firstHealth = FetchString(healthUrl); break; } catch { Thread.Sleep(120); }
                }
                if (String.IsNullOrEmpty(firstHealth)) throw new Exception("Initial portable sidecar boot timed out");

                int firstPid = 0;
                lock (procLock) { if (currentProc != null) firstPid = currentProc.Id; }

                // 2. Simulate fatal sidecar crash by killing child node.exe!
                lock (procLock)
                {
                    if (currentProc != null && !currentProc.HasExited) currentProc.Kill();
                }

                // 3. Wait for Watchdog to auto-recover on a new PID with watchdogRestarts >= 1
                string secondHealth = null;
                int secondPid = 0;
                Stopwatch sw2 = Stopwatch.StartNew();
                while (sw2.ElapsedMilliseconds < 9000)
                {
                    Thread.Sleep(180);
                    lock (procLock) { if (currentProc != null) secondPid = currentProc.Id; }
                    if (secondPid != 0 && secondPid != firstPid)
                    {
                        try
                        {
                            secondHealth = FetchString(healthUrl);
                            if (secondHealth.Contains("\"watchdogRestarts\":1")) break;
                        }
                        catch { }
                    }
                }

                bool ok = !String.IsNullOrEmpty(secondHealth) && secondPid != 0 && secondPid != firstPid && restarts >= 1;
                string reportJson = String.Format(
                    "{{\"ok\":{0},\"port\":{1},\"initialPid\":{2},\"recoveredPid\":{3},\"watchdogRestarts\":{4},\"nodeExe\":\"{5}\",\"secondHealth\":{6}}}",
                    ok ? "true" : "false",
                    port,
                    firstPid,
                    secondPid,
                    restarts,
                    nodeExe.Replace("\\", "\\\\"),
                    String.IsNullOrEmpty(secondHealth) ? "null" : secondHealth
                );
                if (!String.IsNullOrEmpty(outFile))
                {
                    File.WriteAllText(outFile, reportJson, new UTF8Encoding(false));
                }
                return ok ? 0 : 2;
            }
            catch (Exception ex)
            {
                if (!String.IsNullOrEmpty(outFile))
                {
                    string errJson = String.Format("{{\"ok\":false,\"error\":\"{0}\"}}", ex.Message.Replace("\"", "'"));
                    File.WriteAllText(outFile, errJson, new UTF8Encoding(false));
                }
                return 1;
            }
            finally
            {
                shuttingDown = true;
                lock (procLock)
                {
                    if (currentProc != null && !currentProc.HasExited)
                    {
                        try { currentProc.Kill(); } catch { }
                    }
                }
            }
        }

        [STAThread]
        public static int Main(string[] args)
        {
            string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--verify-watchdog-json")
                {
                    string outFile = "";
                    for (int j = 0; j < args.Length; j++)
                    {
                        if (args[j].StartsWith("--out=")) outFile = args[j].Substring(6).Trim('"');
                    }
                    return RunHeadlessWatchdogSelfTest(appDir, outFile);
                }
            }

            bool createdNew;
            using (Mutex singleInstance = new Mutex(true, "Global\\EgretWingDesktopStudioMutex", out createdNew))
            {
                if (!createdNew)
                {
                    try { Process.Start("http://127.0.0.1:4777/?desktop=1"); } catch { }
                    return 0;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                int port = PickAvailablePort(4777);
                Application.Run(new WingTrayAppContext(appDir, port));
                return 0;
            }
        }
    }
}
