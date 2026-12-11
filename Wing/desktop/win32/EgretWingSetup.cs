// SPDX-License-Identifier: Apache-2.0
// Egret Wing Standalone Zero-Environment Graphical Installer (`EgretWing-Setup-<version>-x64.exe`)
// Extracts embedded `EgretWing.Payload.zip` (including portable `runtime/node.exe` + `EgretWing.exe`),
// creates Desktop & Start Menu shortcuts, and launches Egret Wing with zero prerequisites!

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Egret Wing Setup")]
[assembly: AssemblyProduct("白鹭引擎 7 · Egret Wing 安装向导")]
[assembly: AssemblyCompany("Egret Engine Team")]
[assembly: AssemblyVersion("1.0.3.0")]
[assembly: AssemblyFileVersion("1.0.3.0")]
[assembly: AssemblyInformationalVersion("1.0.3")]

namespace EgretWingInstaller
{
    internal sealed class SetupWizardForm : Form
    {
        private readonly TextBox _dirBox;
        private readonly CheckBox _chkDesktop;
        private readonly CheckBox _chkLaunch;
        private readonly ProgressBar _progress;
        private readonly Label _statusLabel;
        private readonly Button _installBtn;
        private readonly Button _browseBtn;

        public SetupWizardForm()
        {
            this.Text = "白鹭引擎 7 · Egret Wing 1.0.3 安装向导";
            this.ClientSize = new Size(560, 340);
            this.FormBorderStyle = FormBorderStyle.FixedDialog;
            this.MaximizeBox = false;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.BackColor = Color.FromArgb(11, 20, 27); // Deep Night #0B141B
            this.ForeColor = Color.White;
            try
            {
                Icon ico = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (ico != null) this.Icon = ico;
            }
            catch { }

            Label title = new Label();
            title.Text = "白鹭引擎 7 · Egret Wing 桌面创作工作台";
            title.Font = new Font("Microsoft YaHei UI", 14.5f, FontStyle.Bold);
            title.ForeColor = Color.FromArgb(101, 220, 209); // Light Teal #65DCD1
            title.Location = new Point(28, 24);
            title.AutoSize = true;
            this.Controls.Add(title);

            Label subtitle = new Label();
            subtitle.Text = "免 Node 环境独立桌面版 · 内置白鹭 7.2.2 运行时、AI 创游工作台与小游戏真机沙箱";
            subtitle.Font = new Font("Microsoft YaHei UI", 9.2f, FontStyle.Regular);
            subtitle.ForeColor = Color.FromArgb(180, 198, 206);
            subtitle.Location = new Point(30, 58);
            subtitle.AutoSize = true;
            this.Controls.Add(subtitle);

            Label dirCaption = new Label();
            dirCaption.Text = "目标安装文件夹：";
            dirCaption.Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Regular);
            dirCaption.Location = new Point(30, 102);
            dirCaption.AutoSize = true;
            this.Controls.Add(dirCaption);

            string defaultDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs",
                "EgretWing"
            );

            _dirBox = new TextBox();
            _dirBox.Text = defaultDir;
            _dirBox.Font = new Font("Consolas", 9.5f);
            _dirBox.BackColor = Color.FromArgb(16, 24, 32);
            _dirBox.ForeColor = Color.White;
            _dirBox.BorderStyle = BorderStyle.FixedSingle;
            _dirBox.Location = new Point(30, 128);
            _dirBox.Size = new Size(406, 26);
            this.Controls.Add(_dirBox);

            _browseBtn = new Button();
            _browseBtn.Text = "浏览…";
            _browseBtn.FlatStyle = FlatStyle.Flat;
            _browseBtn.BackColor = Color.FromArgb(20, 34, 44);
            _browseBtn.ForeColor = Color.White;
            _browseBtn.Location = new Point(446, 126);
            _browseBtn.Size = new Size(84, 28);
            _browseBtn.Click += OnBrowseClick;
            this.Controls.Add(_browseBtn);

            _chkDesktop = new CheckBox();
            _chkDesktop.Text = "创建桌面快捷方式与开始菜单图标（白鹭引擎 7 · Wing）";
            _chkDesktop.Checked = true;
            _chkDesktop.Font = new Font("Microsoft YaHei UI", 9.2f);
            _chkDesktop.Location = new Point(30, 170);
            _chkDesktop.AutoSize = true;
            this.Controls.Add(_chkDesktop);

            _chkLaunch = new CheckBox();
            _chkLaunch.Text = "安装完成后立即启动 Egret Wing";
            _chkLaunch.Checked = true;
            _chkLaunch.Font = new Font("Microsoft YaHei UI", 9.2f);
            _chkLaunch.Location = new Point(30, 198);
            _chkLaunch.AutoSize = true;
            this.Controls.Add(_chkLaunch);

            _progress = new ProgressBar();
            _progress.Location = new Point(30, 236);
            _progress.Size = new Size(500, 18);
            _progress.Minimum = 0;
            _progress.Maximum = 100;
            this.Controls.Add(_progress);

            _statusLabel = new Label();
            _statusLabel.Text = "准备就绪 — 无需管理员权限，点击右侧「立即安装」即可一键部署。";
            _statusLabel.Font = new Font("Microsoft YaHei UI", 8.8f);
            _statusLabel.ForeColor = Color.FromArgb(160, 180, 190);
            _statusLabel.Location = new Point(30, 264);
            _statusLabel.Size = new Size(340, 42);
            this.Controls.Add(_statusLabel);

            _installBtn = new Button();
            _installBtn.Text = "立即安装";
            _installBtn.Font = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold);
            _installBtn.FlatStyle = FlatStyle.Flat;
            _installBtn.BackColor = Color.FromArgb(101, 220, 209); // #65DCD1
            _installBtn.ForeColor = Color.FromArgb(16, 24, 32);    // #101820
            _installBtn.Location = new Point(392, 274);
            _installBtn.Size = new Size(138, 38);
            _installBtn.Click += OnInstallClick;
            this.Controls.Add(_installBtn);
        }

        private void OnBrowseClick(object sender, EventArgs e)
        {
            using (FolderBrowserDialog dlg = new FolderBrowserDialog())
            {
                dlg.Description = "选择白鹭引擎 7 · Egret Wing 安装位置";
                dlg.SelectedPath = _dirBox.Text;
                if (dlg.ShowDialog(this) == DialogResult.OK)
                {
                    _dirBox.Text = dlg.SelectedPath;
                }
            }
        }

        private void OnInstallClick(object sender, EventArgs e)
        {
            string targetDir = _dirBox.Text.Trim();
            if (String.IsNullOrEmpty(targetDir)) return;

            _installBtn.Enabled = false;
            _browseBtn.Enabled = false;
            _dirBox.ReadOnly = true;
            bool makeShortcuts = _chkDesktop.Checked;
            bool launchAfter = _chkLaunch.Checked;

            Thread worker = new Thread(delegate()
            {
                try
                {
                    InstallerCore.ExtractEmbeddedPayload(targetDir, delegate(int pct, string msg)
                    {
                        this.BeginInvoke((MethodInvoker)delegate
                        {
                            _progress.Value = Math.Min(100, Math.Max(0, pct));
                            _statusLabel.Text = msg;
                        });
                    });

                    if (makeShortcuts)
                    {
                        InstallerCore.CreateShortcuts(targetDir);
                    }

                    this.BeginInvoke((MethodInvoker)delegate
                    {
                        _progress.Value = 100;
                        _statusLabel.Text = "安装成功！正在启动 Egret Wing…";
                        if (launchAfter)
                        {
                            string exe = Path.Combine(targetDir, "EgretWing.exe");
                            if (File.Exists(exe))
                            {
                                try { Process.Start(exe); } catch { }
                            }
                        }
                        this.Close();
                    });
                }
                catch (Exception ex)
                {
                    this.BeginInvoke((MethodInvoker)delegate
                    {
                        _installBtn.Enabled = true;
                        _browseBtn.Enabled = true;
                        _dirBox.ReadOnly = false;
                        MessageBox.Show(this, "安装失败: " + ex.Message, "Egret Wing Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    });
                }
            });
            worker.IsBackground = true;
            worker.Start();
        }
    }

    internal static class InstallerCore
    {
        private static void StopRunningTargetProcesses(string targetDir)
        {
            try
            {
                string fullTarget = Path.GetFullPath(targetDir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                foreach (string procName in new string[] { "EgretWing", "node" })
                {
                    foreach (Process proc in Process.GetProcessesByName(procName))
                    {
                        try
                        {
                            if (proc.Id == Process.GetCurrentProcess().Id) continue;
                            string modPath = proc.MainModule != null ? proc.MainModule.FileName : "";
                            if (!String.IsNullOrEmpty(modPath) &&
                                Path.GetFullPath(modPath).StartsWith(fullTarget, StringComparison.OrdinalIgnoreCase))
                            {
                                if (proc.CloseMainWindow()) proc.WaitForExit(1500);
                                if (!proc.HasExited)
                                {
                                    proc.Kill();
                                    proc.WaitForExit(2000);
                                }
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        public static void ExtractEmbeddedPayload(string targetDir, Action<int, string> onProgress)
        {
            StopRunningTargetProcesses(targetDir);
            Directory.CreateDirectory(targetDir);
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream resStream = asm.GetManifestResourceStream("EgretWing.Payload.zip"))
            {
                if (resStream == null) throw new Exception("安装包内未找到嵌入载荷 EgretWing.Payload.zip");
                using (ZipArchive archive = new ZipArchive(resStream, ZipArchiveMode.Read))
                {
                    int total = Math.Max(1, archive.Entries.Count);
                    int done = 0;
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        done++;
                        string relPath = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                        string fullDest = Path.GetFullPath(Path.Combine(targetDir, relPath));
                        if (!fullDest.StartsWith(Path.GetFullPath(targetDir), StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }
                        if (String.IsNullOrEmpty(entry.Name))
                        {
                            Directory.CreateDirectory(fullDest);
                            continue;
                        }
                        Directory.CreateDirectory(Path.GetDirectoryName(fullDest));
                        entry.ExtractToFile(fullDest, true);
                        if (onProgress != null && (done % 8 == 0 || done == total))
                        {
                            int pct = (int)Math.Round((done * 100.0) / total);
                            onProgress(pct, String.Format("正在释放运行时组件 ({0}/{1}): {2}", done, total, entry.Name));
                        }
                    }
                }
            }
        }

        public static void CreateShortcuts(string targetDir)
        {
            try
            {
                string exePath = Path.Combine(targetDir, "EgretWing.exe");
                Type shellType = Type.GetTypeFromProgID("WScript.Shell");
                if (shellType == null) return;
                object shell = Activator.CreateInstance(shellType);

                string[] lnkLocations = new string[]
                {
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "白鹭引擎 7 · Wing.lnk"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "白鹭引擎 7 · Wing.lnk")
                };

                for (int i = 0; i < lnkLocations.Length; i++)
                {
                    object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkLocations[i] });
                    Type scType = shortcut.GetType();
                    scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { exePath });
                    scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { targetDir });
                    scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "白鹭引擎 7 · Egret Wing AI-Native 游戏创作工作台" });
                    scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { exePath + ",0" });
                    scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
                }
            }
            catch { }
        }

        [STAThread]
        public static int Main(string[] args)
        {
            bool silent = false;
            string customDir = "";
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--silent" || args[i] == "/S") silent = true;
                else if (args[i].StartsWith("--dir=")) customDir = args[i].Substring(6).Trim('"');
            }

            if (silent)
            {
                string target = !String.IsNullOrEmpty(customDir)
                    ? Path.GetFullPath(customDir)
                    : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "EgretWing");
                try
                {
                    ExtractEmbeddedPayload(target, null);
                    return 0;
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine(ex.Message);
                    return 1;
                }
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupWizardForm());
            return 0;
        }
    }
}
