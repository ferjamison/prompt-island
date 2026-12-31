using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace PromptIsland;

internal static class CodexComposer
{
    internal static bool Matches(string? packageFamily, string accessibleName) =>
        string.Equals(packageFamily, "OpenAI.Codex_2p2nqsd0c76g0", StringComparison.OrdinalIgnoreCase) &&
        accessibleName.Trim() is "Do anything" or "Work with Codex" or "随心输入" or "和 Codex 一起工作" or
        "輸入任何任務" or "想做什麼都可以" or "與 Codex 協作";

    internal static string? GetPackageFamily(uint processId)
    {
        using var process = OpenProcess(0x1000, false, processId);
        if (process.IsInvalid) return null;
        uint length = 0;
        if (GetPackageFamilyName(process, ref length, null) != 122 || length == 0) return null;
        var family = new StringBuilder((int)length);
        return GetPackageFamilyName(process, ref length, family) == 0 ? family.ToString() : null;
    }

    [DllImport("kernel32.dll")]
    private static extern SafeProcessHandle OpenProcess(uint desiredAccess, bool inheritHandle, uint processId);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int GetPackageFamilyName(SafeProcessHandle process, ref uint length, StringBuilder? family);
}
