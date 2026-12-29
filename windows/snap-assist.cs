// KINAN Snap (0.9.84): hands a snap of KINAN's own window to Windows itself.
// KINAN draws its own window controls (mirrored in Arabic), so Windows never sees a maximize button to hang its Snap
// layouts on, and a window placed with SetWindowPos is not "snapped" for Windows: no Snap Assist offering the other
// apps for the rest of the screen, no snap group. Win+Arrow on the window is Windows' own snap, so this helper presses
// it, and only while KINAN's window is the foreground window (it never types into another app).
//   KINAN Snap.exe <hwnd> <step> [<step>...]   step: left | right | up | down
//   KINAN Snap.exe --self-test
// Exit codes: 0 done, 2 the window is not in front, 3 bad arguments, 4 a modifier key stayed pressed.
using System;
using System.Runtime.InteropServices;
using System.Threading;

static class KinanSnap
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool IsWindowArranged(IntPtr hwnd);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

    const uint GA_ROOT = 2, KEYUP = 2, EXTENDED = 1;
    const int SW_MAXIMIZE = 3;
    const byte LWIN = 0x5B;
    static readonly int[] Modifiers = { 0x10, 0x11, 0x12, 0x5B, 0x5C }; // Shift, Ctrl, Alt, both Win keys

    static byte Key(string step)
    {
        switch (step)
        {
            case "left": return 0x25;
            case "up": return 0x26;
            case "right": return 0x27;
            case "down": return 0x28;
            default: return 0;
        }
    }

    static bool ModifiersUp()
    {
        foreach (int vk in Modifiers) if ((GetAsyncKeyState(vk) & 0x8000) != 0) return false;
        return true;
    }

    static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--self-test")
        {
            bool ok = Key("left") == 0x25 && Key("down") == 0x28 && Key("z") == 0;
            Console.WriteLine(ok ? "KINAN Snap self-test passed." : "KINAN Snap self-test failed.");
            return ok ? 0 : 1;
        }
        long raw;
        if (args.Length < 2 || args.Length > 3 || !long.TryParse(args[0], out raw) || raw == 0) return 3;
        for (int i = 1; i < args.Length; i++) if (Key(args[i]) == 0) return 3;
        IntPtr hwnd = new IntPtr(raw);
        // The keyboard path (Ctrl+Alt+Z, Enter) may still hold a modifier: Ctrl+Win+Left is another shortcut.
        for (int waited = 0; !ModifiersUp(); waited += 20)
        {
            if (waited >= 1500) return 4;
            Thread.Sleep(20);
        }
        if (GetAncestor(GetForegroundWindow(), GA_ROOT) != GetAncestor(hwnd, GA_ROOT)) return 2;
        // Win+Left on a window that is already snapped moves it on (to the other side or back), so start from maximized:
        // from there Win+Left/Right is always the left/right half and Win+Up/Down after it the quarter.
        try { if (IsWindowArranged(hwnd)) { ShowWindow(hwnd, SW_MAXIMIZE); Thread.Sleep(180); } }
        catch (EntryPointNotFoundException) { }
        for (int i = 1; i < args.Length; i++)
        {
            if (GetAncestor(GetForegroundWindow(), GA_ROOT) != GetAncestor(hwnd, GA_ROOT)) return 2;
            byte key = Key(args[i]);
            keybd_event(LWIN, 0, 0, UIntPtr.Zero);
            keybd_event(key, 0, EXTENDED, UIntPtr.Zero);
            keybd_event(key, 0, EXTENDED | KEYUP, UIntPtr.Zero);
            keybd_event(LWIN, 0, KEYUP, UIntPtr.Zero);
            Thread.Sleep(220);
        }
        return 0;
    }
}
