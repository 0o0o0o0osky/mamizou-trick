using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using Map = System.Collections.Generic.Dictionary<string, object>;

internal static class Launcher
{
    [STAThread]
    static int Main(string[] args)
    {
        bool test = Array.IndexOf(args, "--self-test") >= 0, first;
        string report = Path.Combine(Path.GetTempPath(), "mamizou_wpf_selftest.txt");
        using (var mutex = new Mutex(true, test ? null : @"Local\MamizouTrick.AppWindow", out first))
        try
        {
            if (!first) return 0;
            if (test) File.WriteAllText(report, "STARTING");
            using (var host = new Backend())
            {
                var startup = Task.Run(() => host.Start(test));
                Application app;
                try { app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose }; }
                finally { startup.GetAwaiter().GetResult(); }
                var window = new MamizouWindow(host, test);
                int result = app.Run(window);
                if (window.Failure != null) throw new Exception("WebView2 startup failed", window.Failure);
                if (!test) return result;
                if (!window.Passed) throw new Exception("Window closed before WebView2 finished testing.");
                host.Dispose(); // Waits for the child and checks HasExited.
                File.WriteAllText(report, "SELF_TEST_OK port=" + host.Port + " pid=" + host.Pid + " webview2=true");

            }
            return 0;
        }
        catch (Exception ex)
        {
            if (test) File.WriteAllText(report, ex.ToString());
            else MessageBox.Show(ex.Message, "MamizouTrick", MessageBoxButton.OK, MessageBoxImage.Error);
            return 1;
        }
    }
}

internal sealed class Backend : IDisposable
{
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job, int kind, ref JobLimits limits, int length);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);

    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits
    {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinSet, MaxSet;
        public uint ProcessCount;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct JobLimits
    {
        public BasicLimits Basic;
        public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
    }

    IntPtr job;
    Process child;
    public int Port { get; private set; }
    public int Pid { get; private set; }
    public string Skins { get; private set; }
    public void Start(bool test)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        bool bundle = File.Exists(Path.Combine(root, @"app\web\astra\server.ts"));
        Skins = Path.Combine(root, bundle ? "skins" : @"web\astra\skins");
        var info = new ProcessStartInfo(bundle ? Path.Combine(root, @"runtime\node.exe") : "node.exe",
            bundle ? @"app\web\astra\server.ts" : @"web\astra\server.ts") {
            WorkingDirectory = root, CreateNoWindow = true, UseShellExecute = false,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        info.EnvironmentVariables["PORT"] = "0";
        info.EnvironmentVariables["MAMIZOU_LAUNCHER"] = "1";
        info.EnvironmentVariables["MAMIZOU_SKINS_DIR"] = Skins;
        info.EnvironmentVariables["MAMIZOU_BRIDGE_DIR"] = Path.Combine(root, bundle ? "bridge" : "ue4ss-mod");
        job = CreateJobObject(IntPtr.Zero, null);
        var limits = new JobLimits();
        limits.Basic.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (job == IntPtr.Zero || !SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)))
            throw new Win32Exception();
        child = Process.Start(info);
        if (!AssignProcessToJobObject(job, child.Handle))
        {
            var error = new Win32Exception();
            try { if (!child.HasExited) child.Kill(); }
            catch (InvalidOperationException) { }
            if (!child.WaitForExit(2000)) throw new Exception("本地服务未退出", error);
            throw error;
        }
        Pid = child.Id;
        var failure = new StringBuilder();
        var ready = new TaskCompletionSource<int>();
        DataReceivedEventHandler stderr = delegate(object sender, DataReceivedEventArgs e) {
            lock (failure)
                if (e.Data != null && failure.Length < 1500) failure.AppendLine(e.Data);
        };
        DataReceivedEventHandler stdout = delegate(object sender, DataReceivedEventArgs e) {
            if (e.Data == null) { ready.TrySetResult(0); return; }
            var match = Regex.Match(e.Data, @"^mamizou-trick · http://127\.0\.0\.1:(\d+)$");
            if (match.Success) ready.TrySetResult(int.Parse(match.Groups[1].Value));
        };
        child.ErrorDataReceived += stderr;
        child.OutputDataReceived += stdout;
        try
        {
            child.BeginErrorReadLine();
            child.BeginOutputReadLine();
            if (!ready.Task.Wait(test ? 10000 : 12000) || ready.Task.Result == 0 || child.HasExited)
            {
                lock (failure) throw new Exception("本地服务启动失败\n" + failure);
            }
            Port = ready.Task.Result;
        }
        finally
        {
            // Asynchronous readers keep draining until EOF without retaining startup state.
            child.ErrorDataReceived -= stderr;
            child.OutputDataReceived -= stdout;
        }
    }

    public void Dispose()
    {
        var proc = child;
        child = null;
        try
        {
            if (proc == null) return;
            try { proc.StandardInput.Close(); }
            catch (IOException) { }
            if (!proc.WaitForExit(1200))
            {
                CloseJob();
                if (!proc.WaitForExit(600))
                {
                    try { proc.Kill(); } catch (InvalidOperationException) { }
                    if (!proc.WaitForExit(1500)) throw new Exception("本地服务未退出");
                }
            }
            proc.WaitForExit(); // Finish asynchronous pipe callbacks after exit.
        }
        finally
        {
            CloseJob();
            if (proc != null) proc.Dispose();
        }
    }

    void CloseJob()
    {
        if (job != IntPtr.Zero) { CloseHandle(job); job = IntPtr.Zero; }
    }
}

internal sealed class MamizouWindow : Window
{
    readonly WebView2 view = new WebView2();
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    readonly string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MamizouTrick");
    readonly bool test;
    readonly string origin;
    Map prefs = new Map();
    readonly TaskCompletionSource<bool> navigation = new TaskCompletionSource<bool>();
    bool closed;
    public Exception Failure { get; private set; }
    public bool Passed { get; private set; }

    public MamizouWindow(Backend host, bool selfTest)
    {
        test = selfTest;
        origin = "http://127.0.0.1:" + host.Port + "/";
        Title = "MamizouTrick";
        Width = 860;
        Height = 580;
        MinWidth = 500;
        MinHeight = 400;
        ResizeMode = ResizeMode.CanResize;
        Background = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(13, 8, 12));
        foreach (string file in new[] { @"brand\mamizou.ico", @"app\web\astra\brand\mamizou.ico", @"web\astra\brand\mamizou.ico" })
        {
            string path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, file);
            if (!File.Exists(path)) continue;
            using (var stream = File.OpenRead(path))
                Icon = System.Windows.Media.Imaging.BitmapFrame.Create(stream,
                    System.Windows.Media.Imaging.BitmapCreateOptions.None, System.Windows.Media.Imaging.BitmapCacheOption.OnLoad);
            break;
        }
        if (test)
        {
            ShowInTaskbar = ShowActivated = false;
            WindowStartupLocation = WindowStartupLocation.Manual;
            Left = Top = -32000;
        }
        else
        {
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            RestorePrefs();
        }
        view.DefaultBackgroundColor = System.Drawing.Color.FromArgb(255, 13, 8, 12);
        Content = view;
        Loaded += StartView;
        Closing += delegate { SavePrefs(); };
        Closed += delegate { closed = true; navigation.TrySetCanceled(); view.Dispose(); };
    }

    string PrefFile { get { return Path.Combine(data, "ui-prefs.json"); } }

    void RestorePrefs()
    {
        try
        {
            if (!File.Exists(PrefFile)) return;
            prefs = json.Deserialize<Map>(File.ReadAllText(PrefFile)) ?? new Map();
            object value;
            if (prefs.TryGetValue("width", out value) && value is int)
                Width = Math.Max(MinWidth, Math.Min((int)value, SystemParameters.WorkArea.Width));
            if (prefs.TryGetValue("height", out value) && value is int)
                Height = Math.Max(MinHeight, Math.Min((int)value, SystemParameters.WorkArea.Height));
            Topmost = prefs.TryGetValue("topmost", out value) && true.Equals(value);
        }
        catch (Exception ex) { Trace.WriteLine(ex); }
    }

    void SavePrefs()
    {
        if (test || RestoreBounds.IsEmpty) return;
        try
        {
            Directory.CreateDirectory(data);
            prefs["width"] = (int)Math.Round(RestoreBounds.Width);
            prefs["height"] = (int)Math.Round(RestoreBounds.Height);
            prefs["topmost"] = Topmost;
            File.WriteAllText(PrefFile, json.Serialize(prefs));
        }
        catch (Exception ex) { Trace.WriteLine(ex); }
    }

    void SendTopmost()
    {
        view.CoreWebView2.PostWebMessageAsJson(json.Serialize(new { type = "topmost", value = Topmost }));
    }

    void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(origin, StringComparison.Ordinal)) return;
        object type;
        try
        {
            object message = json.DeserializeObject(e.WebMessageAsJson);
            if (message is string) message = json.DeserializeObject((string)message);
            var map = message as Map;
            if (map == null || !map.TryGetValue("type", out type)) return;
            if ("language".Equals(type))
            {
                object value;
                if (map.TryGetValue("value", out value) && ("zh-CN".Equals(value) || "en-US".Equals(value)))
                {
                    prefs["lang"] = value;
                    SavePrefs();
                }
                return;
            }
        }
        catch (ArgumentException) { return; }
        catch (InvalidOperationException) { return; }
        if ("toggleTopmost".Equals(type))
        {
            Topmost = !Topmost;
            SavePrefs();
        }
        else if (!"queryTopmost".Equals(type)) return;
        SendTopmost();
    }

    async void StartView(object sender, RoutedEventArgs args)
    {
        Loaded -= StartView;
        try
        {
            Task startup = InitializeView();
            if (await Task.WhenAny(startup, Task.Delay(45000)) != startup)
                throw new TimeoutException("WebView2 startup timed out.");
            await startup;
            if (!test || closed) return;
            Passed = true;
        }
        catch (Exception ex)
        {
            if (closed) return;
            Failure = ex;
        }
        Close();
    }

    async Task InitializeView()
    {
        // A running release can hold an exclusive WebView2 user-data directory.
        string profile = Path.Combine(data, test ? "WebView2-SelfTest" : "WebView2");
        var env = await CoreWebView2Environment.CreateAsync(null, profile, null);
        if (closed) return;
        await view.EnsureCoreWebView2Async(env);
        if (closed) return;
        var core = view.CoreWebView2;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.NewWindowRequested += (s, e) => e.Handled = true;
        core.NavigationStarting += (s, e) => e.Cancel = !e.Uri.StartsWith(origin, StringComparison.Ordinal);
        core.WebMessageReceived += Receive;
        EventHandler<CoreWebView2NavigationCompletedEventArgs> completed = (s, e) => {
            if (e.IsSuccess) navigation.TrySetResult(true);
            else navigation.TrySetException(new Exception("Navigation failed: " + e.WebErrorStatus));
        };
        core.NavigationCompleted += completed;
        try
        {
            // Each ephemeral port has separate localStorage. Seed it once on startup.
            object language;
            string url = origin + "?desktop=1";
            if (test) url += "&lang=en-US";
            else if (prefs.TryGetValue("lang", out language) && ("zh-CN".Equals(language) || "en-US".Equals(language)))
                url += "&lang=" + language;
            core.Navigate(url);
            await navigation.Task;
            await Task.Yield(); // Leave NavigationCompleted before running script or disposing the view.
        }
        finally { if (!closed) core.NavigationCompleted -= completed; }
        if (closed) return;
        SendTopmost();
        if (!test) return;
        // Astra marks readiness only after catalog + skins load and the first live poll settles.
        const string probe = "document.documentElement.lang === 'en-US' && document.title === 'mamizou-trick' && document.documentElement.dataset.ready === 'true' && " +
            "!!window.MamizouSkinAPI?.getActiveSkin()?.id && !!document.querySelector('#best').textContent.trim()";
        while (!closed)
        {
            if (await core.ExecuteScriptAsync(probe) == "true") return;
            await Task.Delay(75);
        }
    }
}
