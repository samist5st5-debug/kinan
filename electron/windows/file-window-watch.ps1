# Read-only observer. It never launches a file and never activates an unrelated window.
param([string]$OwnerHandle,[string]$FilePath)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class KinanFileWindow {
 public delegate bool EnumProc(IntPtr hwnd, IntPtr data);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr data);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int count);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
 [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint size; public uint time; }
 [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO info);
 public static uint LastInput() { var v=new LASTINPUTINFO();v.size=(uint)Marshal.SizeOf(v); GetLastInputInfo(ref v);return v.time; }
 [DllImport("shell32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindExecutable(string file,string dir,StringBuilder result);
 public static string AssociatedExe(string file) {var s=new StringBuilder(1024);return FindExecutable(file,null,s).ToInt64()>32?s.ToString():"";}
 public static Dictionary<long,string> Windows(string exe) {
  var result=new Dictionary<long,string>();
  EnumWindows((h,d)=>{
   if(!IsWindowVisible(h))return true;
   uint pid;GetWindowThreadProcessId(h,out pid);
   try {
    using(var p=System.Diagnostics.Process.GetProcessById((int)pid)) {
    if(!String.Equals(p.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase))return true;
    var title=new StringBuilder(2048);GetWindowText(h,title,title.Capacity);
    if(title.Length>0)result[h.ToInt64()]=title.ToString();
    }
   }catch{}
   return true;
  },IntPtr.Zero);
  return result;
 }
}
'@
$owner=[IntPtr]([long]$OwnerHandle)
$exe=[KinanFileWindow]::AssociatedExe($FilePath)
if(-not $exe){exit}
$inputTick=[KinanFileWindow]::LastInput()
[Console]::WriteLine('READY');[Console]::Out.Flush()
$deadline=[DateTime]::UtcNow.AddSeconds(20)
$stem=[IO.Path]::GetFileNameWithoutExtension($FilePath)
while([DateTime]::UtcNow -lt $deadline){
 Start-Sleep -Milliseconds 150
 # A click/key or focus change after the launch belongs to the user: never undo it.
 if([KinanFileWindow]::LastInput() -ne $inputTick){exit}
 if([KinanFileWindow]::GetForegroundWindow() -ne $owner){exit}
 $windows=[KinanFileWindow]::Windows($exe)
 foreach($entry in $windows.GetEnumerator()){
  $document=$stem.Length -gt 0 -and $entry.Value.IndexOf($stem,[StringComparison]::OrdinalIgnoreCase) -ge 0
  if($document -and $entry.Key -ne $owner.ToInt64()){
   [Console]::WriteLine('WINDOW:'+ $entry.Key);exit
  }
 }
}
