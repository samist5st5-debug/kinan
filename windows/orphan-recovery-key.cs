using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;

// Framed stdin/stdout only. The command line contains only protect/unprotect.
// CurrentUser DPAPI and domain-separated entropy; no logging or persistent key material.
internal static class RecoveryKey
{
    private const int Max = 4096;
    private static byte[] ReadExact(Stream s, int n)
    {
        byte[] bytes = new byte[n];
        int offset = 0;
        while (offset < n) { int got = s.Read(bytes, offset, n - offset); if (got == 0) throw new IOException(); offset += got; }
        return bytes;
    }
    public static int Main(string[] args)
    {
        byte[] input = null, output = null;
        try {
            if (args.Length != 1 || (args[0] != "protect" && args[0] != "unprotect")) return 2;
            bool protect = args[0] == "protect";
            Stream stdin = Console.OpenStandardInput();
            int size = BitConverter.ToInt32(ReadExact(stdin, 4), 0);
            if (size < 1 || size > Max || (protect && size != 32)) return 2;
            input = ReadExact(stdin, size);
            if (stdin.ReadByte() != -1) return 2;
            byte[] entropy = Encoding.UTF8.GetBytes("kinan-orphan-key-v1");
            output = protect ? ProtectedData.Protect(input, entropy, DataProtectionScope.CurrentUser) :
                               ProtectedData.Unprotect(input, entropy, DataProtectionScope.CurrentUser);
            if (output.Length < 1 || output.Length > Max || (!protect && output.Length != 32)) return 2;
            Stream stdout = Console.OpenStandardOutput();
            byte[] header = BitConverter.GetBytes(output.Length);
            stdout.Write(header, 0, header.Length); stdout.Write(output, 0, output.Length); stdout.Flush();
            return 0;
        } catch { return 1; }
        finally { if (input != null) Array.Clear(input, 0, input.Length); if (output != null) Array.Clear(output, 0, output.Length); }
    }
}
