using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

// Node cannot assign a Windows child to a job before it starts spawning descendants.
internal static class WindowsJob
{
    const int JobObjectExtendedLimitInformation = 9;
    const uint KillOnJobClose = 0x2000;
    const uint StartUseStdHandles = 0x100;
    const uint CreateNoWindow = 0x8000000;

    // Windows x64 layout of JOBOBJECT_EXTENDED_LIMIT_INFORMATION and STARTUPINFOW.
    [StructLayout(LayoutKind.Explicit, Size = 144)]
    struct JobLimits
    {
        [FieldOffset(16)] public uint LimitFlags;
    }

    [StructLayout(LayoutKind.Explicit, Size = 104)]
    struct StartupInfo
    {
        [FieldOffset(0)] public int Size;
        [FieldOffset(60)] public uint Flags;
        [FieldOffset(80)] public IntPtr Input;
        [FieldOffset(88)] public IntPtr Output;
        [FieldOffset(96)] public IntPtr Error;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo
    {
        public IntPtr Process, Thread;
        public uint ProcessId, ThreadId;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr CreateJobObjectW(IntPtr attributes, IntPtr name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int kind, ref JobLimits limits, int size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")]
    static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")]
    static extern IntPtr GetCommandLineW();
    [DllImport("kernel32.dll")]
    static extern IntPtr GetStdHandle(int handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessW(string file, StringBuilder line, IntPtr processAttributes, IntPtr threadAttributes,
        bool inherit, uint flags, IntPtr environment, IntPtr cwd, ref StartupInfo startup, out ProcessInfo child);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetExitCodeProcess(IntPtr process, out int code);

    static int Main(string[] args)
    {
        // Only this launcher owns the job handle. Normal exit and forced termination both close it.
        var job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
        var limits = new JobLimits { LimitFlags = KillOnJobClose };
        if (job == IntPtr.Zero ||
            !SetInformationJobObject(job, JobObjectExtendedLimitInformation, ref limits, Marshal.SizeOf(limits)) ||
            !AssignProcessToJobObject(job, GetCurrentProcess()))
            return Fail();

        var startup = new StartupInfo {
            Size = Marshal.SizeOf(typeof(StartupInfo)), Flags = StartUseStdHandles,
            Input = GetStdHandle(-10), Output = GetStdHandle(-11), Error = GetStdHandle(-12)
        };
        // Node supplies a single-word argv0. Keep its exact quoting for cmd.exe, Bash and native CLIs.
        string line = Marshal.PtrToStringUni(GetCommandLineW());
        var command = new StringBuilder(line.Substring(line.IndexOf(' ') + 1));
        ProcessInfo child;
        int code;
        if (!CreateProcessW(args[0], command, IntPtr.Zero, IntPtr.Zero, true, CreateNoWindow,
                IntPtr.Zero, IntPtr.Zero, ref startup, out child) ||
            WaitForSingleObject(child.Process, uint.MaxValue) != 0 ||
            !GetExitCodeProcess(child.Process, out code))
            return Fail();
        return code;
    }

    static int Fail()
    {
        var error = new Win32Exception(Marshal.GetLastWin32Error());
        Console.Error.WriteLine(error.Message);
        return 1;
    }
}
