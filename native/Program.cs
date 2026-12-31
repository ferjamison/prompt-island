using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Text;

namespace PromptIsland;

internal static class Program
{
    private const int SelectionLimit = 100_000;
    private const int DraftLimit = 200_000;
    private const ushort Control = 0x11;
    private const ushort Paste = 0x56;
    private static readonly int[] Modifiers = [0x10, Control, 0x12, 0x5B, 0x5C];
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private record Request(int Id, string Action, string? Body);
    private record Target(nint Window, AutomationElement Input, string Site, string Draft, int Offset, TextPatternRange Caret);
    private static Target? target;

    [STAThread]
    private static void Main()
    {
        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = new UTF8Encoding(false);
        while (Console.ReadLine() is { } line)
        {
            Request? request = null;
            string? value = null;
            try
            {
                request = JsonSerializer.Deserialize<Request>(line, JsonOptions);
                value = request?.Action switch
                {
                    "capture" => Capture(),
                    "selection" => ReadSelection(),
                    "insert" => Insert(request.Body),
                    "clear" => Clear(),
                    _ => null
                };
            }
            catch (Exception)
            {
                // A control can disappear while an accessibility query is in progress.
            }
            Console.WriteLine(JsonSerializer.Serialize(new { request?.Id, Value = value }, JsonOptions));
        }
    }

    private static string? Clear()
    {
        target = null;
        return null;
    }

    private static string? Capture()
    {
        target = null;
        var window = GetForegroundWindow();
        var input = AutomationElement.FocusedElement;
        if (window == 0 || input is null || !IsEditable(input) || !BelongsTo(input, window) ||
            TrustedComposer(window, input) is not { } site || GetTextPattern(input) is not { } text ||
            GetCaret(text) is not { } caret) return null;

        var draft = ReadDraft(text);
        var offset = Offset(text, caret);
        if (draft.Length > DraftLimit || offset > draft.Length || GetForegroundWindow() != window ||
            !SameElement(AutomationElement.FocusedElement, input)) return null;
        target = new Target(window, input, site, draft, offset, caret.Clone());
        return "captured";
    }

    private static string? ReadSelection()
    {
        var input = AutomationElement.FocusedElement;
        if (input is null || input.Current.IsPassword || GetTextPattern(input) is not { } text) return null;
        var ranges = text.GetSelection();
        if (ranges.Length != 1) return null;
        var value = ranges[0].GetText(SelectionLimit + 1);
        return value.Length <= SelectionLimit && !string.IsNullOrWhiteSpace(value) ? value : null;
    }

    private static string Insert(string? body)
    {
        var saved = target;
        target = null;
        if (saved is null || string.IsNullOrEmpty(body) || body.Length > SelectionLimit) return "failed";

        var sent = false;
        try
        {
            if (!BelongsTo(saved.Input, saved.Window)) return "failed";
            if (GetForegroundWindow() != saved.Window) SetForegroundWindow(saved.Window);
            for (var i = 0; i < 10 && GetForegroundWindow() != saved.Window; i++) Thread.Sleep(25);

            if (GetForegroundWindow() != saved.Window ||
                TrustedComposer(saved.Window, saved.Input) != saved.Site ||
                !IsEditable(saved.Input) || GetTextPattern(saved.Input) is not { } text ||
                ReadDraft(text) != saved.Draft) return "failed";

            if (!SameElement(AutomationElement.FocusedElement, saved.Input)) saved.Input.SetFocus();
            if (!SameElement(AutomationElement.FocusedElement, saved.Input)) return "failed";
            if (GetCaret(text) is not { } caret || Offset(text, caret) != saved.Offset) saved.Caret.Select();

            for (var i = 0; i < 8 && ModifiersDown(); i++) Thread.Sleep(25);
            var insertion = Normalize(body);
            if (ModifiersDown() || GetForegroundWindow() != saved.Window ||
                !SameElement(AutomationElement.FocusedElement, saved.Input) ||
                ReadDraft(text) != saved.Draft || GetCaret(text) is not { } currentCaret ||
                Offset(text, currentCaret) != saved.Offset || Normalize(Clipboard.GetText()) != insertion)
                return "failed";

            // Paste once. Never inject Enter, even for multiline prompts.
            Input[] keys = [Key(Control, false), Key(Paste, false), Key(Paste, true), Key(Control, true)];
            var count = SendInput((uint)keys.Length, keys, Marshal.SizeOf<Input>());
            if (count == 0) return "failed";
            sent = true;
            if (count != keys.Length)
            {
                SendInput(2, [Key(Paste, true), Key(Control, true)], Marshal.SizeOf<Input>());
                return "uncertain";
            }

            var expected = saved.Draft.Insert(saved.Offset, insertion);
            for (var i = 0; i < 16; i++)
            {
                if (ReadDraft(text) == expected) return "inserted";
                Thread.Sleep(30);
            }
            return "uncertain";
        }
        catch (Exception)
        {
            return sent ? "uncertain" : "failed";
        }
    }

    private static string? TrustedComposer(nint window, AutomationElement input)
    {
        GetWindowThreadProcessId(window, out var processId);
        using var process = Process.GetProcessById((int)processId);
        var info = input.Current;
        var document = FindDocument(input);
        if (document is null) return null;
        if (process.ProcessName.ToLowerInvariant() is "chrome" or "msedge")
        {
            var composer = info.AutomationId is "prompt-textarea" or "mobile-composer-prompt" ||
                info.Name is "Message ChatGPT" or "Ask anything" or "问点什么" or "询问任何问题" or "给 ChatGPT 发送消息" or "与 ChatGPT 聊天";
            if (!composer || BrowserAddress(AutomationElement.FromHandle(window)) is not { } address ||
                ChatGptUrl(address) is not { } uri || GetValue(document) is not { } documentAddress ||
                ChatGptUrl(documentAddress) != uri) return null;
            return uri.AbsoluteUri;
        }
        return CodexComposer.Matches(CodexComposer.GetPackageFamily(processId), info.Name) ? "codex" : null;
    }

    private static string? BrowserAddress(AutomationElement window)
    {
        var walker = TreeWalker.ControlViewWalker;
        var queue = new Queue<(AutomationElement Element, int Depth)>();
        queue.Enqueue((window, 0));
        while (queue.TryDequeue(out var item))
        {
            var info = item.Element.Current;
            if (info.ControlType == ControlType.Edit &&
                (info.AutomationId is "addressEditor" or "view_1021" || info.ClassName == "Chrome_OmniboxView" ||
                 info.Name is "Address and search bar" or "地址和搜索栏" or "搜索栏和地址栏"))
                return GetValue(item.Element);
            if (item.Depth >= 14 || info.ControlType == ControlType.Document) continue;
            for (var child = walker.GetFirstChild(item.Element); child is not null; child = walker.GetNextSibling(child))
                queue.Enqueue((child, item.Depth + 1));
        }
        return null;
    }

    private static Uri? ChatGptUrl(string address)
    {
        if (!address.Contains("://", StringComparison.Ordinal)) address = "https://" + address;
        return Uri.TryCreate(address, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps &&
            uri.IsDefaultPort && uri.Host is "chatgpt.com" or "chat.openai.com" ? uri : null;
    }

    private static AutomationElement? FindDocument(AutomationElement element)
    {
        var walker = TreeWalker.RawViewWalker;
        for (var parent = walker.GetParent(element); parent is not null; parent = walker.GetParent(parent))
        {
            if (parent.Current.ControlType == ControlType.Document) return parent;
            if (parent.Current.ControlType == ControlType.Window) break;
        }
        return null;
    }

    private static bool BelongsTo(AutomationElement element, nint window)
    {
        var walker = TreeWalker.RawViewWalker;
        for (AutomationElement? current = element; current is not null; current = walker.GetParent(current))
        {
            var handle = current.Current.NativeWindowHandle;
            if (handle != 0 && GetAncestor(handle, 2) == window) return true;
        }
        return false;
    }

    private static bool IsEditable(AutomationElement element)
    {
        var info = element.Current;
        return info.ControlType == ControlType.Edit && !info.IsPassword && !info.IsOffscreen && info.IsEnabled &&
            (!element.TryGetCurrentPattern(ValuePattern.Pattern, out var value) || !((ValuePattern)value).Current.IsReadOnly);
    }

    private static string? GetValue(AutomationElement element) =>
        element.TryGetCurrentPattern(ValuePattern.Pattern, out var value) ? ((ValuePattern)value).Current.Value : null;

    private static TextPattern? GetTextPattern(AutomationElement element) =>
        element.TryGetCurrentPattern(TextPattern.Pattern, out var value) ? (TextPattern)value : null;

    private static bool SameElement(AutomationElement? a, AutomationElement b) => a is not null && Automation.Compare(a, b);
    private static string Normalize(string text) => text.Replace("\r\n", "\n").Replace('\r', '\n');
    private static string ReadDraft(TextPattern text) => Normalize(text.DocumentRange.GetText(DraftLimit + 1));

    private static TextPatternRange? GetCaret(TextPattern text)
    {
        var selection = text.GetSelection();
        return selection.Length == 1 &&
            selection[0].CompareEndpoints(TextPatternRangeEndpoint.Start, selection[0], TextPatternRangeEndpoint.End) == 0
            ? selection[0] : null;
    }

    private static int Offset(TextPattern text, TextPatternRange caret)
    {
        var prefix = text.DocumentRange;
        prefix.MoveEndpointByRange(TextPatternRangeEndpoint.End, caret, TextPatternRangeEndpoint.Start);
        return Normalize(prefix.GetText(DraftLimit + 1)).Length;
    }

    private static bool ModifiersDown() => Modifiers.Any(key => (GetAsyncKeyState(key) & 0x8000) != 0);

    private static Input Key(ushort key, bool up) => new()
    {
        Type = 1,
        Data = new InputData { Keyboard = new Keyboard { Key = key, Flags = up ? 2u : 0 } }
    };

    // Win32 reads the complete, zero-initialized INPUT union including its unused fields.
#pragma warning disable CS0649
    [StructLayout(LayoutKind.Sequential)]
    private struct Input { public uint Type; public InputData Data; }
    [StructLayout(LayoutKind.Explicit)]
    private struct InputData
    {
        [FieldOffset(0)] public Keyboard Keyboard;
        [FieldOffset(0)] public Mouse Mouse; // The Win32 INPUT union must include its largest member.
    }
    private struct Keyboard { public ushort Key, Scan; public uint Flags, Time; public nuint Extra; }
    private struct Mouse { public int X, Y; public uint Data, Flags, Time; public nuint Extra; }
#pragma warning restore CS0649

    [DllImport("user32.dll")] private static extern nint GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(nint window);
    [DllImport("user32.dll")] private static extern nint GetAncestor(nint window, uint flags);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window, out uint processId);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] private static extern uint SendInput(uint count, Input[] inputs, int size);
}
