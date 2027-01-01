// SPDX-License-Identifier: Apache-2.0
// This WinForms bootstrapper also serves unattended installs on Windows .NET Framework (C# 5).
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32;
using System.Windows.Forms;

[assembly: AssemblyTitle("Egret Wing Setup")]
[assembly: AssemblyProduct("白鹭引擎 7 · Egret Wing 安装向导")]
[assembly: AssemblyCompany("Egret Engine Team")]
[assembly: AssemblyVersion("1.10.0.0")]
[assembly: AssemblyFileVersion("1.10.0.0")]
[assembly: AssemblyInformationalVersion("1.10.0")]

namespace EgretWingInstaller
{
    internal sealed class SetupWizardForm : Form
    {
        private static readonly Color Accent = Color.FromArgb(101, 220, 209);
        private static readonly Color Ink = Color.FromArgb(11, 20, 27);
        private static readonly Color Hint = Color.FromArgb(185, 205, 215);
        private readonly TextBox _path = new TextBox();
        private readonly CheckBox _shortcuts = new CheckBox();
        private readonly CheckBox _launch = new CheckBox();
        private readonly Label _title = new Label();
        private readonly Label _status = new Label();
        private readonly ProgressBar _progress = new ProgressBar();
        private readonly Button _install = new Button();
        private readonly Button _browse = new Button();
        private readonly Button _cancel = new Button();
        private CancellationTokenSource _pending;
        private bool _complete;

        private static void StyleButton(Button button, string text, bool primary)
        {
            button.Text = text;
            button.AutoSize = true;
            button.MinimumSize = new Size(primary ? 132 : 94, 38);
            button.Padding = new Padding(9, 3, 9, 3);
            button.FlatStyle = FlatStyle.Flat;
            button.BackColor = primary ? Accent : Color.FromArgb(27, 44, 56);
            button.ForeColor = primary ? Ink : Color.White;
            button.FlatAppearance.BorderColor = primary ? Accent : Color.FromArgb(79, 103, 115);
            button.Cursor = Cursors.Hand;
        }

        // Use the bundled high-resolution artwork rather than scaling the shell's small icon.
        private static Image BrandMark()
        {
            try
            {
                using (Stream bytes = Assembly.GetExecutingAssembly().GetManifestResourceStream("EgretWing.Payload.zip"))
                using (ZipArchive archive = new ZipArchive(bytes, ZipArchiveMode.Read))
                {
                    const string path = "public/brand/png/egret7-icon-dark-128.png";
                    ZipArchiveEntry icon = archive.GetEntry(path) ?? archive.GetEntry(path.Replace('/', '\\'));
                    if (icon == null) return null;
                    using (Stream stream = icon.Open())
                    using (Image image = Image.FromStream(stream))
                        return new Bitmap(image);
                }
            }
            catch { return null; }
        }

        public SetupWizardForm(string folder)
        {
            SuspendLayout();
            Text = "白鹭引擎 7 · Egret Wing 安装向导";
            AutoScaleDimensions = new SizeF(96, 96);
            AutoScaleMode = AutoScaleMode.Dpi;
            Font = new Font("Microsoft YaHei UI", 10f);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Ink;
            ForeColor = Color.White;
            AutoSize = true;
            AutoSizeMode = AutoSizeMode.GrowAndShrink;
            AutoScroll = true;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            TableLayoutPanel grid = new TableLayoutPanel();
            grid.AutoSize = true;
            grid.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            grid.Padding = new Padding(30, 24, 30, 24);
            grid.ColumnCount = 2;
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 420));
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            Controls.Add(grid);

            TableLayoutPanel brand = new TableLayoutPanel();
            brand.AutoSize = true;
            brand.Margin = Padding.Empty;
            brand.ColumnCount = 2;
            grid.Controls.Add(brand, 0, 0);
            grid.SetColumnSpan(brand, 2);
            Image logo = BrandMark();
            if (logo != null)
            {
                PictureBox mark = new PictureBox();
                mark.Size = new Size(56, 56);
                mark.SizeMode = PictureBoxSizeMode.Zoom;
                mark.Image = logo;
                mark.Disposed += delegate { logo.Dispose(); };
                mark.Margin = new Padding(3, 2, 12, 7);
                brand.Controls.Add(mark, 0, 0);
                brand.SetRowSpan(mark, 2);
            }
            Label version = new Label();
            version.Text = "白鹭引擎 7   ·   " + InstallerCore.Release.ToString(3) + "   ·   Windows x64";
            version.ForeColor = Accent;
            version.AutoSize = true;
            brand.Controls.Add(version, 1, 0);

            _title.Font = new Font(Font.FontFamily, 20f, FontStyle.Bold);
            _title.Margin = new Padding(0, 5, 0, 7);
            _title.AutoSize = true;
            brand.Controls.Add(_title, 1, 1);

            Label info = new Label();
            info.Text = "仅为当前用户安装，已包含引擎和 Node.js 运行环境。";
            info.AutoSize = true;
            info.Margin = new Padding(3, 0, 0, 23);
            info.ForeColor = Hint;
            grid.Controls.Add(info, 0, 2);
            grid.SetColumnSpan(info, 2);

            Label caption = new Label();
            caption.Text = "安装位置(&D)";
            caption.AutoSize = true;
            caption.TabIndex = 0;
            grid.Controls.Add(caption, 0, 3);
            _path.Text = folder;
            _path.TabIndex = 1;
            _path.AccessibleName = "安装文件夹";
            _path.BackColor = Color.FromArgb(26, 42, 54);
            _path.ForeColor = Color.White;
            _path.BorderStyle = BorderStyle.FixedSingle;
            _path.Anchor = AnchorStyles.Left | AnchorStyles.Right;
            _path.Margin = new Padding(3, 4, 12, 4);
            _path.TextChanged += delegate { Inspect(); };
            grid.Controls.Add(_path, 0, 4);
            StyleButton(_browse, "浏览(&B)…", false);
            _browse.TabIndex = 2;
            _browse.Click += Browse;
            grid.Controls.Add(_browse, 1, 4);

            _shortcuts.Text = "创建桌面和开始菜单快捷方式(&S)";
            _shortcuts.Checked = true;
            _shortcuts.AutoSize = true;
            _shortcuts.Margin = new Padding(3, 18, 0, 5);
            _shortcuts.TabIndex = 3;
            grid.Controls.Add(_shortcuts, 0, 5);
            _launch.Text = "安装完成后启动 Egret Wing(&L)";
            _launch.Checked = true;
            _launch.AutoSize = true;
            _launch.TabIndex = 4;
            grid.Controls.Add(_launch, 0, 6);

            Panel track = new Panel();
            track.Dock = DockStyle.Fill;
            track.Margin = new Padding(3, 20, 3, 6);
            track.Height = 8;
            _progress.Dock = DockStyle.Fill;
            _progress.AccessibleName = "安装进度";
            _progress.Visible = false;
            track.Controls.Add(_progress);
            grid.Controls.Add(track, 0, 7);
            grid.SetColumnSpan(track, 2);
            _status.UseMnemonic = false;
            _status.AutoSize = true;
            _status.Margin = new Padding(3, 5, 3, 15);
            _status.MinimumSize = new Size(0, 44);
            _status.MaximumSize = new Size(510, 0);
            grid.Controls.Add(_status, 0, 8);
            grid.SetColumnSpan(_status, 2);

            FlowLayoutPanel actions = new FlowLayoutPanel();
            actions.AutoSize = true;
            actions.Anchor = AnchorStyles.Right;
            actions.TabIndex = 5;
            StyleButton(_cancel, "取消", false);
            _cancel.TabIndex = 1;
            _cancel.Click += delegate { Close(); };
            StyleButton(_install, "安装(&I)", true);
            _install.TabIndex = 0;
            _install.Click += Install;
            actions.Controls.Add(_cancel);
            actions.Controls.Add(_install);
            grid.Controls.Add(actions, 0, 9);
            grid.SetColumnSpan(actions, 2);
            AcceptButton = _install;
            CancelButton = _cancel;
            Inspect();
            MaximumSize = Screen.FromPoint(Cursor.Position).WorkingArea.Size;
            ResumeLayout(true);
        }

        private void Inspect()
        {
            _progress.Value = 0;
            _title.Text = "安装 Egret Wing";
            _install.Text = "安装(&I)";
            try
            {
                string target = InstallerCore.Destination(_path.Text);
                Version installed = InstallerCore.InstalledVersion(target);
                _status.Text = "请选择空文件夹。已有游戏项目与个人设置保留在原工作区。";
                if (installed != null)
                {
                    string action = installed == InstallerCore.Release ? "重新安装" : "更新";
                    _title.Text = action + " Egret Wing";
                    _install.Text = action + "(&I)";
                    _status.Text = "检测到 Wing " + installed.ToString(3)
                        + "。请从系统托盘退出 Wing。安装时将备份原目录。";
                }
                _status.ForeColor = Hint;
                _install.Enabled = true;
            }
            catch (Exception ex)
            {
                _status.Text = ex.Message;
                _status.ForeColor = Color.LightSalmon;
                _install.Enabled = false;
            }
        }

        private void Browse(object sender, EventArgs args)
        {
            if (_complete)
            {
                try { Process.Start(new ProcessStartInfo(_path.Text) { UseShellExecute = true }); }
                catch (Exception ex) { _status.Text = ex.Message; }
                return;
            }
            using (FolderBrowserDialog dialog = new FolderBrowserDialog())
            {
                dialog.Description = "选择安装文件夹。若选择其他非空目录，将在其中新建 EgretWing 子目录。";
                if (Directory.Exists(_path.Text)) dialog.SelectedPath = _path.Text;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                string selected = dialog.SelectedPath;
                try { InstallerCore.InstalledVersion(InstallerCore.Destination(selected)); }
                catch { selected = Path.Combine(selected, "EgretWing"); }
                _path.Text = selected;
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (_pending != null)
            {
                e.Cancel = true;
                _pending.Cancel();
                _cancel.Enabled = false;
                _status.Text = "正在结束本次操作…";
            }
            base.OnFormClosing(e);
        }

        private void Install(object sender, EventArgs args)
        {
            if (_complete) { Launch(); return; }
            if (_pending != null) return;
            Inspect();
            if (!_install.Enabled) return;
            string target;
            try { target = InstallerCore.Destination(_path.Text); }
            catch (Exception ex) { _status.Text = ex.Message; return; }
            _path.Text = target;
            _path.ReadOnly = true;
            _install.Enabled = _browse.Enabled = _shortcuts.Enabled = _launch.Enabled = false;
            _progress.Visible = true;
            _status.Text = "正在检查安装文件";
            _pending = new CancellationTokenSource();
            CancellationToken token = _pending.Token;
            Thread worker = new Thread(delegate()
            {
                string backup = null;
                Exception failure = null;
                try
                {
                    backup = InstallerCore.ExtractEmbeddedPayload(target, delegate(int percent, string message)
                    {
                        BeginInvoke((MethodInvoker)delegate
                        {
                            if (token.IsCancellationRequested) return;
                            _progress.Value = percent;
                            _status.Text = message;
                        });
                    }, token);
                }
                catch (Exception ex) { failure = ex; }
                BeginInvoke((MethodInvoker)delegate { Finish(target, backup, failure); });
            });
            worker.Start();
        }

        private void Finish(string target, string backup, Exception failure)
        {
            _pending.Dispose();
            _progress.Visible = false;
            _pending = null;
            _cancel.Enabled = _install.Enabled = _browse.Enabled = true;
            if (failure != null)
            {
                _shortcuts.Enabled = _launch.Enabled = true;
                _path.ReadOnly = false;
                Inspect();
                _status.Text = failure is OperationCanceledException
                    ? "已取消安装。" : "未完成安装。" + failure.Message;
                _status.ForeColor = Color.LightSalmon;
                return;
            }
            _complete = true;
            _title.Text = "安装完成";
            _progress.Value = 100;
            _browse.Text = "打开目录(&B)";
            _install.Text = "启动 Wing(&L)";
            _cancel.Text = "完成";
            _shortcuts.Visible = _launch.Visible = false;
            _status.Text = backup == null ? "可以开始创作了。" : "原安装已备份到 " + backup;
            InstallerCore.RememberLocation(target);
            if (_shortcuts.Checked)
            {
                try { InstallerCore.CreateShortcuts(target); }
                catch { _status.Text += " 快捷方式创建失败，可从安装目录启动。"; return; }
            }
            if (_launch.Checked) Launch();
            else { AcceptButton = _cancel; _cancel.Focus(); }
        }

        private void Launch()
        {
            try
            {
                Process.Start(new ProcessStartInfo(Path.Combine(_path.Text, "EgretWing.exe"))
                    { WorkingDirectory = _path.Text, UseShellExecute = false });
                Close();
            }
            catch (Exception ex)
            {
                _status.Text = "已完成安装。启动失败，请从安装目录重试。" + ex.Message;
            }
        }
    }

    internal static class InstallerCore
    {
        internal static readonly Version Release = Assembly.GetExecutingAssembly().GetName().Version;
        private const string RegistryPath = @"Software\Egret\Wing";
        private const string ShortcutName = "白鹭引擎 7 · Wing.lnk";

        private static readonly string[] RequiredFiles = {
            "EgretWing.exe", @"runtime\node.exe", @"bin\egret-wing.mjs",
            @"server\index.mjs", @"dist\index.html", "package.json"
        };

        private static void CheckParents(string dir)
        {
            for (DirectoryInfo current = new DirectoryInfo(dir); current != null; current = current.Parent)
            {
                if (current.Exists && (current.Attributes & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("请选择本机文件夹，路径中不能包含链接或重解析点。");
            }
        }

        public static string Destination(string input)
        {
            string raw = input.Trim().Replace('/', '\\');
            if (raw.Length < 4 || raw[1] != ':' || raw[2] != '\\' || !Char.IsLetter(raw[0]))
                throw new IOException("请输入本机磁盘上的完整安装路径。");
            string target = Path.GetFullPath(raw).TrimEnd('\\');
            if (target.Length <= 3 || File.Exists(target))
                throw new IOException("请选择专用的安装文件夹。");
            CheckParents(target);
            return target;
        }

        // A launcher name alone must never authorize replacing another folder.
        public static Version InstalledVersion(string target)
        {
            if (!Directory.Exists(target)) return null;
            using (var files = Directory.EnumerateFileSystemEntries(target).GetEnumerator())
            {
                if (!files.MoveNext()) return null;
            }
            foreach (string name in RequiredFiles)
            {
                FileInfo part = new FileInfo(Path.Combine(target, name));
                if (!part.Exists || part.Length == 0 || (part.Attributes & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("此文件夹含有其他文件或安装不完整，请另选空文件夹。");
                CheckParents(part.DirectoryName);
            }
            AssemblyName launcher = AssemblyName.GetAssemblyName(Path.Combine(target, "EgretWing.exe"));
            if (launcher.Name != "EgretWing") throw new IOException("无法识别现有的 Wing 启动器。");
            if (launcher.Version > Release) throw new IOException("已有更高版本，请保留现有安装或选择其他位置。");
            return launcher.Version;
        }

        public static string DefaultLocation()
        {
            string standard = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs", "EgretWing");
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RegistryPath))
                {
                    string location = key == null ? null : key.GetValue("InstallDir") as string;
                    if (!String.IsNullOrEmpty(location) && InstalledVersion(Destination(location)) != null)
                        return location;
                }
            }
            catch { }
            if (Directory.Exists(standard)) return standard;
            // Older releases created shortcuts but did not remember a custom destination.
            foreach (string link in ShortcutLocations())
            {
                if (!File.Exists(link)) continue;
                try
                {
                    object shortcut = OpenShortcut(link);
                    string exe = (string)shortcut.GetType().InvokeMember("TargetPath",
                        BindingFlags.GetProperty, null, shortcut, null);
                    string folder = Destination(Path.GetDirectoryName(exe));
                    if (Path.GetFileName(exe).Equals("EgretWing.exe", StringComparison.OrdinalIgnoreCase)
                        && InstalledVersion(folder) != null) return folder;
                }
                catch { }
            }
            return standard;
        }

        public static void RememberLocation(string target)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(RegistryPath))
                    key.SetValue("InstallDir", target);
            }
            catch { } // Convenience only. A restricted account can still install and launch.
        }

        private static void RequireClosed(string target)
        {
            foreach (string relative in new string[] { "EgretWing.exe", @"runtime\node.exe", @"runtime\wing-mobile-v1.exe", @"runtime\wing-workspace-v1.exe" })
            {
                string expected = Path.Combine(target, relative);
                foreach (Process process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(relative)))
                {
                    using (process)
                    {
                        string image;
                        try { image = process.MainModule.FileName; }
                        catch { continue; } // A protected or exiting process is not evidence of a match.
                        if (String.Equals(image, expected, StringComparison.OrdinalIgnoreCase))
                            throw new IOException("请先保存工作，在系统托盘退出此版本的 Wing 后重试。");
                    }
                }
            }
        }

        private static string EntryPath(string root, string name)
        {
            string relative = name.Replace('/', '\\');
            if (relative.EndsWith("\\", StringComparison.Ordinal))
                relative = relative.Substring(0, relative.Length - 1);
            foreach (string component in relative.Split('\\'))
            {
                if (component.Length == 0 || component.EndsWith(".", StringComparison.Ordinal)
                    || component.EndsWith(" ", StringComparison.Ordinal)
                    || component.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
                    throw new InvalidDataException("安装包内包含非法路径。");
            }
            string destination = Path.GetFullPath(Path.Combine(root, relative));
            if (!destination.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("安装包内的路径越界。");
            return destination;
        }

        private static void Unpack(string stage, Action<int, string> progress, CancellationToken token)
        {
            using (Stream bytes = Assembly.GetExecutingAssembly().GetManifestResourceStream("EgretWing.Payload.zip"))
            {
                if (bytes == null) throw new InvalidDataException("缺少 Wing 安装文件，请重新下载。");
                using (ZipArchive archive = new ZipArchive(bytes, ZipArchiveMode.Read))
                {
                    long total = 0, done = 0;
                    foreach (ZipArchiveEntry entry in archive.Entries) total = checked(total + entry.Length);
                    if (new DriveInfo(Path.GetPathRoot(stage)).AvailableFreeSpace < total)
                        throw new IOException("磁盘可用空间不足，请更换位置后重试。");
                    int previous = -1;
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        token.ThrowIfCancellationRequested();
                        string dest = EntryPath(stage, entry.FullName);
                        if (entry.FullName.EndsWith("/") || entry.FullName.EndsWith("\\"))
                        {
                            Directory.CreateDirectory(dest);
                            continue;
                        }
                        Directory.CreateDirectory(Path.GetDirectoryName(dest));
                        entry.ExtractToFile(dest, false);
                        if (new FileInfo(dest).Length != entry.Length)
                            throw new InvalidDataException("安装文件不完整，请重新下载。");
                        done += entry.Length;
                        int percent = (int)(done * 95.0 / Math.Max(total, 1L));
                        if (progress != null && percent != previous)
                        {
                            progress(percent, "正在准备应用文件  " + percent + "%");
                            previous = percent;
                        }
                    }
                }
            }
            if (InstalledVersion(stage) != Release)
                throw new InvalidDataException("安装包版本不一致，请重新下载。");
        }

        // Both renames stay on the same volume. A failure after moving the old install
        // restores it, or reports its exact surviving location if a new path has appeared.
        private static void Activate(string stage, string target, string backup)
        {
            if (backup != null) Directory.Move(target, backup);
            try
            {
                // A short-lived handle on a freshly unpacked file can prevent the
                // directory rename. Retry only this move, never replace a new target.
                for (int attempt = 0; ; attempt++)
                {
                    try { Directory.Move(stage, target); break; }
                    catch (IOException error)
                    {
                        int code = error.HResult & 0xffff;
                        if (attempt >= 6 || (code != 5 && code != 32 && code != 33) ||
                            !Directory.Exists(stage) || Directory.Exists(target) || File.Exists(target))
                            throw;
                        Thread.Sleep(40 << Math.Min(attempt, 3));
                        CheckParents(stage);
                        CheckParents(target);
                    }
                }
            }
            catch
            {
                if (backup != null)
                {
                    try { Directory.Move(backup, target); }
                    catch { throw new IOException("切换版本失败，原安装仍保留在 " + backup); }
                }
                throw;
            }
        }

        public static string ExtractEmbeddedPayload(string input, Action<int, string> progress, CancellationToken token)
        {
            string target = Destination(input);
            string parent = Path.GetDirectoryName(target);
            using (var gate = new Mutex(false, @"Local\EgretWingSetup"))
            {
                try
                {
                    if (!gate.WaitOne(0)) throw new IOException("已有安装任务正在运行，请稍后重试。");
                }
                catch (AbandonedMutexException) { }
                string stage = Path.Combine(parent, ".wing-stage-" + Guid.NewGuid().ToString("N"));
                bool created = false;
                try
                {
                    Version existing = InstalledVersion(target);
                    if (existing != null) RequireClosed(target);
                    Directory.CreateDirectory(stage);
                    created = true;
                    Unpack(stage, progress, token);
                    if (progress != null) progress(98, "正在核对安装位置");
                    if (Destination(input) != target || InstalledVersion(target) != existing)
                        throw new IOException("安装期间目标目录已改变，请重新检查安装位置。");
                    string backup = null;
                    if (existing != null) RequireClosed(target);
                    if (Directory.Exists(target))
                        backup = Path.Combine(parent, "EgretWing-backup-" + DateTime.Now.ToString("yyyyMMdd-HHmmss")
                            + "-" + Path.GetRandomFileName());
                    token.ThrowIfCancellationRequested();
                    Activate(stage, target, backup);
                    created = false;
                    return backup;
                }
                finally
                {
                    if (created)
                    {
                        try { Directory.Delete(stage, true); } catch { }
                    }
                    gate.ReleaseMutex();
                }
            }
        }

        private static string[] ShortcutLocations()
        {
            return new string[] {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), ShortcutName),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), ShortcutName)
            };
        }

        private static object OpenShortcut(string file)
        {
            Type shell = Type.GetTypeFromProgID("WScript.Shell", true);
            return shell.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod,
                null, Activator.CreateInstance(shell), new object[] { file });
        }

        public static void CreateShortcuts(string target)
        {
            string exe = Path.Combine(target, "EgretWing.exe");
            foreach (string file in ShortcutLocations())
            {
                object shortcut = OpenShortcut(file);
                Type type = shortcut.GetType();
                type.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { exe });
                type.InvokeMember("Arguments", BindingFlags.SetProperty, null, shortcut, new object[] { "" });
                type.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { target });
                type.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { exe + ",0" });
                type.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
            }
        }

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [STAThread]
        public static int Main(string[] args)
        {
            bool silent = false;
            string custom = null;
            foreach (string arg in args)
            {
                if (arg == "--silent" || arg == "/S") silent = true;
                else if (arg.StartsWith("--dir=", StringComparison.Ordinal)) custom = arg.Substring(6).Trim('"');
            }
            if (silent)
            {
                try
                {
                    string target = custom == null
                        ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                            "Programs", "EgretWing")
                        : Path.GetFullPath(custom);
                    ExtractEmbeddedPayload(target, null, CancellationToken.None);
                    return 0;
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine(ex.Message);
                    return 1;
                }
            }

            SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupWizardForm(custom ?? DefaultLocation()));
            return 0;
        }
    }
}
