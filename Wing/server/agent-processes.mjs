// SPDX-License-Identifier: Apache-2.0
/**
 * What a local agent starts belongs to its turn. An agent runs commands, and a command may leave a program running: a
 * server for the game, a watcher, a browser, a sandbox runner. One left running held a game's folder for hours and kept
 * the agent's output pipe open, so that Wing, waiting for the pipe to close, never heard that the turn had ended.
 *
 * On Windows the agent runs inside a job object that ends every process in it when it closes. A process an agent
 * starts joins its job, and so does what that process starts, however it detaches: Codex's sandbox runners and the
 * programs they start stay in it too. Node has no job objects, so Wing compiles a small helper once with the C#
 * compiler that Windows PowerShell brings (`Add-Type`), and keeps it in the temporary folder. The helper starts the
 * agent in a new job, passes its standard streams through, waits for it, ends the job and exits with the agent's code.
 * It also ends the job when Wing itself is gone. Where the helper cannot be built or run, the agent runs as before.
 *
 * A program in the job that crashes must not ask the creator about it. The job tells Windows to end such a program
 * without asking (`JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION`), but what Codex runs in its unelevated sandbox does not
 * keep that: a browser Codex started there to look at the game could not start, and each one that failed left an error
 * box on the creator's desktop ("chrome.exe - 应用程序错误", unknown software exception 0x80000003), 48 of them in four
 * hours of building, each holding its crashed program until someone pressed OK. While the agent runs, the helper looks
 * four times a second for such a box, which Windows shows for the program (its window belongs to `csrss.exe`, its title
 * begins with the program's file name), and closes the ones that name a program in its job, which then ends.
 *
 * Elsewhere the agent leads a process group of its own, and the group is ended with the turn.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';

/** The exit code of the helper when it could not start the agent; it has said why on standard error. */
export const AGENT_START_FAILED = 0x57494e47;

/** The environment variable that tells the helper which process is Wing, whose end ends the job. */
const PARENT_VARIABLE = 'WING_AGENT_PARENT_PID';

/**
 * The helper, in the C# that Windows PowerShell 5.1 compiles (C# 5). Its command line is its own name, then the
 * agent's command line as Wing wrote it, which it passes on unchanged.
 */
export const AGENT_JOB_SOURCE = `using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class WingAgentJob
{
    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct IoCounters
    {
        public ulong ReadOperations, WriteOperations, OtherOperations, ReadBytes, WriteBytes, OtherBytes;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits
    {
        public BasicLimits Basic;
        public IoCounters Io;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct StartupInfo
    {
        public int cb;
        public IntPtr lpReserved, lpDesktop, lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2;
        public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInformation
    {
        public IntPtr hProcess, hThread;
        public int dwProcessId, dwThreadId;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr CreateJobObjectW(IntPtr attributes, IntPtr name);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref ExtendedLimits info, int size);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateJobObject(IntPtr job, uint code);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessW(string application, StringBuilder commandLine, IntPtr processAttributes,
        IntPtr threadAttributes, bool inheritHandles, uint flags, IntPtr environment, string directory,
        ref StartupInfo startup, out ProcessInformation information);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint ResumeThread(IntPtr thread);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateProcess(IntPtr process, uint code);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForMultipleObjects(uint count, IntPtr[] handles, bool all, uint milliseconds);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetExitCodeProcess(IntPtr process, out uint code);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, uint id);

    [DllImport("kernel32.dll")]
    static extern IntPtr GetStdHandle(int which);

    [DllImport("kernel32.dll")]
    static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);

    [DllImport("kernel32.dll")]
    static extern IntPtr GetCommandLineW();

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool QueryInformationJobObject(IntPtr job, int infoClass, IntPtr info, int size, IntPtr returned);

    delegate bool WindowVisitor(IntPtr window, IntPtr data);

    [DllImport("user32.dll")]
    static extern bool EnumWindows(WindowVisitor visit, IntPtr data);

    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassNameW(IntPtr window, StringBuilder name, int size);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowTextW(IntPtr window, StringBuilder text, int size);

    [DllImport("user32.dll")]
    static extern bool PostMessageW(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    static extern IntPtr GetDlgItem(IntPtr dialog, int id);

    const uint KillOnJobClose = 0x2000;
    const uint DieOnUnhandledException = 0x400;
    const int ExtendedLimitInformation = 9;
    const uint CreateSuspended = 0x4;
    const uint CreateNoWindow = 0x08000000;
    const int UseShowWindow = 0x1;
    const int UseStdHandles = 0x100;
    const uint HandleFlagInherit = 0x1;
    const uint Synchronize = 0x00100000;
    const uint Infinite = 0xFFFFFFFF;
    const uint StartFailed = 0x57494E47;
    const int BasicProcessIdList = 3;
    const int ListedProcesses = 4096;
    const uint CloseMessage = 0x0010;
    const uint CommandMessage = 0x0111;
    // The buttons that end the program an error box is about, in the order one is pressed: OK, Abort, Cancel.
    static readonly int[] EndingButtons = new int[] { 1, 3, 2 };
    const int LookEveryMilliseconds = 250;

    // The command line after this program's own name: the first word, or the first quoted string.
    static string AgentCommandLine()
    {
        string line = Marshal.PtrToStringUni(GetCommandLineW());
        int at = 0;
        if (line.Length > 0 && line[0] == '"')
        {
            at = line.IndexOf('"', 1);
            at = at < 0 ? line.Length : at + 1;
        }
        else
        {
            while (at < line.Length && line[at] != ' ' && line[at] != '\\t') at++;
        }
        while (at < line.Length && (line[at] == ' ' || line[at] == '\\t')) at++;
        return line.Substring(at);
    }

    static void Say(string text)
    {
        byte[] bytes = new UTF8Encoding(false).GetBytes(text + (char)10);
        using (System.IO.Stream error = Console.OpenStandardError()) error.Write(bytes, 0, bytes.Length);
    }

    // The name of a running process, as Task Manager shows it, without ".exe"; empty when it is gone.
    static string ProcessName(uint id)
    {
        try { return Process.GetProcessById((int)id).ProcessName; } catch { return ""; }
    }

    // The file names of the programs in the job now, those of the jobs inside it included ("chrome.exe").
    static HashSet<string> ProgramsIn(IntPtr job)
    {
        HashSet<string> names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int size = 8 + IntPtr.Size * ListedProcesses;
        IntPtr list = Marshal.AllocHGlobal(size);
        try
        {
            // A job of more processes than the list holds fills it and says so: the processes listed are still read.
            QueryInformationJobObject(job, BasicProcessIdList, list, size, IntPtr.Zero);
            int count = Math.Min(Marshal.ReadInt32(list, 4), ListedProcesses);
            for (int at = 0; at < count; at++)
            {
                string name = ProcessName((uint)Marshal.ReadIntPtr(list, 8 + at * IntPtr.Size).ToInt64());
                if (name.Length > 0) names.Add(name + ".exe");
            }
        }
        finally
        {
            Marshal.FreeHGlobal(list);
        }
        return names;
    }

    // Closes the error boxes Windows shows for a program in the job that crashed: a dialog of csrss.exe whose title is
    // the program's file name, a dash and the kind of error ("chrome.exe - 应用程序错误"). Its OK button is pressed,
    // and the program ends. A box that names a program also running outside the job is answered as well, which ends a
    // program that had already crashed.
    static void CloseErrorBoxes(IntPtr job)
    {
        List<KeyValuePair<IntPtr, string>> boxes = new List<KeyValuePair<IntPtr, string>>();
        EnumWindows(delegate (IntPtr window, IntPtr data)
        {
            if (!IsWindowVisible(window)) return true;
            StringBuilder kind = new StringBuilder(64);
            GetClassNameW(window, kind, kind.Capacity);
            if (kind.ToString() != "#32770") return true;
            StringBuilder title = new StringBuilder(512);
            GetWindowTextW(window, title, title.Capacity);
            int dash = title.ToString().IndexOf(" - ", StringComparison.Ordinal);
            if (dash <= 0) return true;
            uint owner;
            GetWindowThreadProcessId(window, out owner);
            if (!String.Equals(ProcessName(owner), "csrss", StringComparison.OrdinalIgnoreCase)) return true;
            boxes.Add(new KeyValuePair<IntPtr, string>(window, title.ToString().Substring(0, dash).Trim()));
            return true;
        }, IntPtr.Zero);
        if (boxes.Count == 0) return;
        HashSet<string> programs = ProgramsIn(job);
        foreach (KeyValuePair<IntPtr, string> box in boxes)
        {
            if (programs.Contains(box.Value)) Answer(box.Key);
        }
    }

    // Presses the button of an error box that ends its program. A box of Abort, Retry and Ignore has no Cancel, and
    // closing it as a window does nothing.
    static void Answer(IntPtr box)
    {
        foreach (int id in EndingButtons)
        {
            if (GetDlgItem(box, id) == IntPtr.Zero) continue;
            PostMessageW(box, CommandMessage, new IntPtr(id), IntPtr.Zero);
            return;
        }
        PostMessageW(box, CloseMessage, IntPtr.Zero, IntPtr.Zero);
    }

    // Looks for those boxes while the agent runs; the helper's end ends the looking.
    static void WatchForErrorBoxes(IntPtr job)
    {
        Thread watcher = new Thread(delegate ()
        {
            while (true)
            {
                try { CloseErrorBoxes(job); } catch { }
                Thread.Sleep(LookEveryMilliseconds);
            }
        });
        watcher.IsBackground = true;
        watcher.Start();
    }

    public static int Main()
    {
        string command = AgentCommandLine();
        IntPtr job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
        if (job != IntPtr.Zero)
        {
            ExtendedLimits limits = new ExtendedLimits();
            limits.Basic.LimitFlags = KillOnJobClose | DieOnUnhandledException;
            if (!SetInformationJobObject(job, ExtendedLimitInformation, ref limits, Marshal.SizeOf(typeof(ExtendedLimits))))
            {
                job = IntPtr.Zero;
            }
        }
        // Wing, whose end ends the job: a program an agent left must not outlive the workbench either.
        IntPtr wing = IntPtr.Zero;
        uint parent;
        if (UInt32.TryParse(Environment.GetEnvironmentVariable("${PARENT_VARIABLE}"), out parent))
        {
            wing = OpenProcess(Synchronize, false, parent);
        }
        StartupInfo startup = new StartupInfo();
        startup.cb = Marshal.SizeOf(typeof(StartupInfo));
        startup.dwFlags = UseStdHandles | UseShowWindow;
        startup.hStdInput = GetStdHandle(-10);
        startup.hStdOutput = GetStdHandle(-11);
        startup.hStdError = GetStdHandle(-12);
        foreach (IntPtr handle in new IntPtr[] { startup.hStdInput, startup.hStdOutput, startup.hStdError })
        {
            if (handle != IntPtr.Zero && handle != new IntPtr(-1)) SetHandleInformation(handle, HandleFlagInherit, HandleFlagInherit);
        }
        ProcessInformation agent;
        if (!CreateProcessW(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, true, CreateSuspended | CreateNoWindow,
            IntPtr.Zero, null, ref startup, out agent))
        {
            Say("Wing could not start the agent (" + command + "): " +
                new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()).Message);
            return unchecked((int)StartFailed);
        }
        // Without a job the agent still runs, as it would without the helper.
        if (job != IntPtr.Zero && !AssignProcessToJobObject(job, agent.hProcess)) job = IntPtr.Zero;
        if (job != IntPtr.Zero) WatchForErrorBoxes(job);
        ResumeThread(agent.hThread);
        IntPtr[] waited = wing == IntPtr.Zero ? new IntPtr[] { agent.hProcess } : new IntPtr[] { agent.hProcess, wing };
        uint which = WaitForMultipleObjects((uint)waited.Length, waited, false, Infinite);
        if (which == Infinite) which = WaitForMultipleObjects(1, new IntPtr[] { agent.hProcess }, false, Infinite);
        uint code = 1;
        if (which == 0) GetExitCodeProcess(agent.hProcess, out code);
        else TerminateProcess(agent.hProcess, 1);
        // What the agent left running ends with its turn.
        if (job != IntPtr.Zero) TerminateJobObject(job, code);
        return unchecked((int)code);
    }
}
`;

/** The Windows PowerShell that compiles the helper: version 5.1, part of every Windows 10 and 11. */
function windowsPowerShell() {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** Runs a program to its end and resolves with its exit code, or -1 when it could not be run. */
function exitCodeOf(file, args, options = {}) {
  return new Promise(resolve => {
    try {
      execFile(file, args, { windowsHide: true, timeout: 60_000, ...options }, error =>
        resolve(error ? (typeof error.code === 'number' ? error.code : -1) : 0)
      );
    } catch {
      resolve(-1);
    }
  });
}

/**
 * Compiles the helper into `folder`, named by a digest of its source, unless it is already there, and checks that it
 * runs a program and returns its exit code. Resolves with its path, or null where it cannot be had.
 */
export async function buildAgentJobHelper(folder = path.join(os.tmpdir(), 'egret-wing')) {
  const digest = crypto.createHash('sha256').update(AGENT_JOB_SOURCE).digest('hex').slice(0, 16);
  const exe = path.join(folder, `wing-agent-job-${digest}.exe`);
  if (!fs.existsSync(exe)) {
    fs.mkdirSync(folder, { recursive: true });
    // Two Wings may compile at once: each writes a file of its own, and the first to finish names it.
    const own = path.join(folder, `wing-agent-job-${digest}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`);
    fs.writeFileSync(`${own}.cs`, AGENT_JOB_SOURCE);
    try {
      const code = await exitCodeOf(
        windowsPowerShell(),
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          'Add-Type -TypeDefinition ([IO.File]::ReadAllText($env:WING_JOB_SOURCE)) -OutputAssembly $env:WING_JOB_EXE -OutputType ConsoleApplication'
        ],
        { env: { ...process.env, WING_JOB_SOURCE: `${own}.cs`, WING_JOB_EXE: `${own}.exe` } }
      );
      if (code !== 0 || !fs.existsSync(`${own}.exe`)) return null;
      try {
        fs.renameSync(`${own}.exe`, exe);
      } catch {
        if (!fs.existsSync(exe)) return null;
      }
    } finally {
      fs.rmSync(`${own}.cs`, { force: true });
      fs.rmSync(`${own}.exe`, { force: true });
    }
  }
  // A helper a policy forbids, or one that does not pass an exit code through, is not used.
  const comspec = process.env.ComSpec || 'cmd.exe';
  return (await exitCodeOf(exe, [comspec, '/d', '/c', 'exit 7'])) === 7 ? exe : null;
}

let helper = null;

/** The helper on Windows, built once for this process; null elsewhere or where it cannot be had. */
export function agentJobHelper() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  helper ??= buildAgentJobHelper().catch(() => null);
  return helper;
}

/** The process groups of the agents running now, outside Windows, ended if Wing ends first. */
const groups = new Set();
let guarded = false;

function endGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

/**
 * Ends the groups still running when Wing exits or is told to stop, and then lets Wing stop as it would have. Where
 * something else listens for the signal, that decides whether Wing stops: `egret-wing` asks for the work to be waited
 * for, and one press of Ctrl-C had ended the agents doing it all the same.
 */
function guardGroups() {
  if (guarded) return;
  guarded = true;
  const endAll = () => {
    for (const pid of groups) endGroup(pid, 'SIGKILL');
    groups.clear();
  };
  process.once('exit', endAll);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    const onSignal = () => {
      if (process.listenerCount(signal) > 1) return;
      endAll();
      process.off(signal, onSignal);
      process.kill(process.pid, signal);
    };
    process.on(signal, onSignal);
  }
}

/**
 * Starts an agent so that what it starts belongs to its turn: through the helper on Windows when `helper` is given,
 * leading a process group of its own elsewhere. Returns the child process, as `spawn` does.
 */
export function spawnAgent(file, args, options, helperPath = null) {
  if (process.platform === 'win32') {
    if (!helperPath) return spawn(file, args, { ...options, windowsHide: true });
    const head = options?.windowsVerbatimArguments && /\s/.test(file) && !file.startsWith('"') ? `"${file}"` : file;
    const child = spawn(helperPath, [head, ...args], {
      ...options,
      env: { ...(options.env || process.env), [PARENT_VARIABLE]: String(process.pid) },
      windowsHide: true
    });
    child.agentJob = true;
    return child;
  }
  const child = spawn(file, args, { ...options, detached: true });
  if (child.pid) {
    child.agentGroup = true;
    groups.add(child.pid);
    guardGroups();
  }
  return child;
}

/**
 * Ends an agent and what it started, at once: the build was stopped or the turn ran out of time. On Windows the tree of
 * the agent's process ends, and with the helper its job; elsewhere its process group.
 */
export function endAgentProcess(child) {
  if (!child?.pid) return;
  if (process.platform === 'win32') {
    try {
      // The turn may have a restricted PATH. Keep tree cleanup independent of agent discovery.
      const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
      execFile(taskkill, ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 2500 }, error => {
        if (error && child.exitCode === null && child.signalCode === null) {
          try {
            child.kill();
          } catch {}
        }
      });
      return;
    } catch {}
  }
  if (child.agentGroup) {
    endGroup(child.pid, 'SIGKILL');
    groups.delete(child.pid);
    return;
  }
  try {
    child.kill('SIGTERM');
  } catch {}
}

/**
 * Ends what an agent left when its turn ended. On Windows the helper has ended its job as the agent exited. Elsewhere
 * its group is asked to end, and made to a moment later.
 */
export function endTurnProcesses(child) {
  if (!child?.agentGroup || !groups.has(child.pid)) return;
  if (!endGroup(child.pid, 'SIGTERM')) {
    groups.delete(child.pid);
    return;
  }
  setTimeout(() => {
    if (endGroup(child.pid, 0)) endGroup(child.pid, 'SIGKILL');
    groups.delete(child.pid);
  }, 1500).unref();
}
