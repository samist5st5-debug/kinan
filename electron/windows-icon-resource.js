'use strict';
const {execFile}=require('node:child_process');
// Fixed native API wrapper. Paths and resource indices are passed as data in the
// child environment, never concatenated into executable PowerShell source.
const script=`
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class KinanIconResource {
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct SHFILEINFO { public IntPtr hIcon; public int iIcon; public uint dwAttributes; [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)] public string szDisplayName; [MarshalAs(UnmanagedType.ByValTStr,SizeConst=80)] public string szTypeName; }
 [DllImport("shell32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SHGetFileInfo(string path, uint attributes, ref SHFILEINFO info, uint size, uint flags);
 [DllImport("shell32.dll", CharSet=CharSet.Unicode)] public static extern uint ExtractIconEx(string path, int index, IntPtr[] large, IntPtr[] small, uint count);
 [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr icon);
}
'@
$large=New-Object IntPtr[] 1
$small=New-Object IntPtr[] 1
try {
 $count=[KinanIconResource]::ExtractIconEx($env:KINAN_ICON_FILE,[int]$env:KINAN_ICON_INDEX,$large,$small,1)
 if($count -eq 0 -or $large[0] -eq [IntPtr]::Zero){
  $info=New-Object KinanIconResource+SHFILEINFO
  [void][KinanIconResource]::SHGetFileInfo($env:KINAN_ICON_FILE,0,[ref]$info,[uint32][Runtime.InteropServices.Marshal]::SizeOf($info),0x100)
  $large[0]=$info.hIcon
 }
 if($large[0] -ne [IntPtr]::Zero){
  $icon=[System.Drawing.Icon]::FromHandle($large[0])
  $bitmap=$icon.ToBitmap()
  $stream=New-Object System.IO.MemoryStream
  try { $bitmap.Save($stream,[System.Drawing.Imaging.ImageFormat]::Png);[Console]::Write([Convert]::ToBase64String($stream.ToArray())) }
  finally { $stream.Dispose();$bitmap.Dispose();$icon.Dispose() }
 }
} finally {
 if($large[0] -ne [IntPtr]::Zero){[void][KinanIconResource]::DestroyIcon($large[0])}
 if($small[0] -ne [IntPtr]::Zero){[void][KinanIconResource]::DestroyIcon($small[0])}
}`;
function extractWindowsIcon(file,index=0){
 if(process.platform!=='win32'||typeof file!=='string'||!Number.isInteger(index))return Promise.resolve('');
 return new Promise(resolve=>execFile('powershell.exe',[
  '-NoProfile','-NonInteractive','-Command',script
 ],{windowsHide:true,timeout:15000,maxBuffer:512*1024,
  env:{...process.env,KINAN_ICON_FILE:file,KINAN_ICON_INDEX:String(index)}},(error,stdout)=>{
   const data=String(stdout||'').trim();resolve(!error&&/^[A-Za-z0-9+/]+={0,2}$/.test(data)?'data:image/png;base64,'+data:'');
  }));
}
module.exports={extractWindowsIcon};
