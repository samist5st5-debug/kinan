// Runs the real NSIS installer in an isolated temporary installation folder.
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;
class InstallerQA {
 static string debugOutput,debugTarget;static Process debugProcess;
 delegate bool EnumWindowsProc(IntPtr hwnd,IntPtr param);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc cb,IntPtr p);
 [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent,EnumWindowsProc cb,IntPtr p);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int max);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder text,int max);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool SetWindowText(IntPtr h,string text);
 [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h,int msg,IntPtr w,IntPtr l,uint flags,uint timeout,out IntPtr result);
 [StructLayout(LayoutKind.Sequential)] struct Rect {public int left,top,right,bottom;}
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect rect);
 [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
 static IntPtr Control(IntPtr root,int id) {IntPtr result=IntPtr.Zero;EnumChildWindows(root,delegate(IntPtr h,IntPtr p){if(GetDlgCtrlID(h)==id&&IsWindowVisible(h)){result=h;return false;}return true;},IntPtr.Zero);return result;}
 static void Require(bool ok,string label){if(!ok)throw new Exception(label);Console.WriteLine("PASS "+label);}
 static string Text(IntPtr h){var b=new StringBuilder(2048);GetWindowText(h,b,2048);return b.ToString();}
 static void Click(IntPtr h){Require(h!=IntPtr.Zero,"control exists");IntPtr result;SendMessageTimeout(h,0xF5,IntPtr.Zero,IntPtr.Zero,2,2000,out result);}
 static void Check(IntPtr h,int value){Require(h!=IntPtr.Zero,"checkbox exists");SendMessage(h,0xF1,new IntPtr(value),IntPtr.Zero);Require(SendMessage(h,0xF0,IntPtr.Zero,IntPtr.Zero).ToInt32()==value,"checkbox value "+value);}
 static void Shot(IntPtr h,string file){Thread.Sleep(100);Rect r;GetWindowRect(h,out r);using(var bmp=new Bitmap(r.right-r.left,r.bottom-r.top)){using(var g=Graphics.FromImage(bmp)){var dc=g.GetHdc();bool ok=PrintWindow(h,dc,2);g.ReleaseHdc(dc);Require(ok,"native PrintWindow capture");}bmp.Save(file,ImageFormat.Png);}}
 static void Diagnose(IntPtr root){try{
  Console.WriteLine("SETUP EXITED="+debugProcess.HasExited+(debugProcess.HasExited?" CODE="+debugProcess.ExitCode:""));
  Console.WriteLine("APPLICATION EXISTS="+File.Exists(Path.Combine(debugTarget,"KINAN Browser.exe"))+" UNINSTALLER EXISTS="+File.Exists(Path.Combine(debugTarget,"Uninstall KINAN Browser.exe")));
  var tree=new StringBuilder();EnumWindows(delegate(IntPtr h,IntPtr p){uint pid;GetWindowThreadProcessId(h,out pid);if(pid==debugProcess.Id){tree.AppendLine("TOP "+Text(h));EnumChildWindows(h,delegate(IntPtr child,IntPtr unused){tree.AppendLine(GetDlgCtrlID(child)+" visible="+IsWindowVisible(child)+" text="+Text(child));return true;},IntPtr.Zero);}return true;},IntPtr.Zero);Console.WriteLine(tree.ToString());File.WriteAllText(Path.Combine(debugOutput,"failure-tree.txt"),tree.ToString());Shot(root,Path.Combine(debugOutput,"failure.png"));
 }catch(Exception e){Console.WriteLine("Diagnostic capture: "+e.Message);}}
 static IntPtr Wait(IntPtr root,int id,int seconds=90){var until=DateTime.UtcNow.AddSeconds(seconds);IntPtr h;do{h=Control(root,id);if(h!=IntPtr.Zero)return h;Thread.Sleep(50);}while(DateTime.UtcNow<until);Diagnose(root);throw new Exception("Timed out waiting for control "+id);}
 static bool IsInstalledProcess(Process process,string target){try{return string.Equals(process.MainModule.FileName,Path.Combine(target,"KINAN Browser.exe"),StringComparison.OrdinalIgnoreCase);}catch{return false;}}
 static string WindowClass(IntPtr window){var text=new StringBuilder(256);GetClassName(window,text,256);return text.ToString();}
 // The browser defaults to Arabic ("\u0645\u062A\u0635\u0641\u062D \u0643\u0646\u0627\u0646"); English is "KINAN Browser".
 static bool IsBrowserTitle(string title){return title.Contains("KINAN")||title.Contains("\u0643\u0646\u0627\u0646");}
 static IntPtr BrowserWindowFor(Process process,string output){
  IntPtr browser=IntPtr.Zero,error=IntPtr.Zero;var details=new StringBuilder();
  EnumWindows(delegate(IntPtr h,IntPtr p){uint pid;GetWindowThreadProcessId(h,out pid);if(pid==process.Id&&IsWindowVisible(h)){
   if(WindowClass(h).StartsWith("Chrome_WidgetWin_")&&IsBrowserTitle(Text(h)))browser=h;
   if(Text(h)=="Error"){error=h;EnumChildWindows(h,delegate(IntPtr child,IntPtr unused){details.AppendLine(Text(child));return true;},IntPtr.Zero);}
  }return true;},IntPtr.Zero);
  if(error!=IntPtr.Zero){Shot(error,Path.Combine(output,"launch-error.png"));File.WriteAllText(Path.Combine(output,"launch-error.txt"),details.ToString());throw new Exception("Installed browser displayed an error dialog: "+details);}
  return browser;
 }
 static void StopInstalledApplication(string target){foreach(var process in Process.GetProcessesByName("KINAN Browser"))using(process){if(IsInstalledProcess(process,target)){try{process.Kill();process.WaitForExit(5000);}catch{}}}}
 static void VerifyLaunch(string target,string output,bool marker){
  var until=DateTime.UtcNow.AddSeconds(40);bool launched=false;DateTime? stableSince=null;
  try{
   do{
    if(marker){launched=File.Exists(Path.Combine(target,"qa-launched.txt"));}
    else foreach(var process in Process.GetProcessesByName("KINAN Browser"))using(process){if(IsInstalledProcess(process,target)){
     var window=BrowserWindowFor(process,output);if(window!=IntPtr.Zero){if(!stableSince.HasValue)stableSince=DateTime.UtcNow;
      if((DateTime.UtcNow-stableSince.Value).TotalSeconds>=6){Shot(window,Path.Combine(output,"5-browser-launched.png"));launched=true;break;}
     }
    }}
    if(launched)break;Thread.Sleep(100);
   }while(DateTime.UtcNow<until);
   Require(launched,marker?"Finish launches the installed fixture":"Finish launches the installed browser window");
  }finally{StopInstalledApplication(target);}
 }
 static void VerifyInstallation(string target,int choice){
  Require(File.Exists(Path.Combine(target,"KINAN Browser.exe")),"installed application exists");
  string desktop=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),"KINAN Browser.lnk"),start=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu),"Programs","KINAN Browser.lnk");
  Require(File.Exists(desktop)==(choice==1),"desktop shortcut follows option");Require(File.Exists(start)==(choice==1),"Start menu shortcut follows option");
  string ini=File.ReadAllText(Path.Combine(target,"kinan-install.ini"));Require(!ini.Contains("AnonymousUsageData"),"no old consent key written");Require(Registry.GetValue("HKEY_CURRENT_USER\\Software\\6140c568-c359-59c1-9d81-129511e30b9a","KinanUsageConsent",null)==null,"no old consent registry value");
  Require(ini.Contains("DesktopShortcut="+choice)&&ini.Contains("StartMenuShortcut="+choice),"shortcut choices persisted");
  Require(Convert.ToString(Registry.GetValue("HKEY_CURRENT_USER\\Software\\RegisteredApplications","KINAN Browser",""))!="","browser capabilities registered");
 }
 // The remover's native pages (confirm, progress, done). _?= keeps NSIS in this process instead of a temporary
 // copy, so the window belongs to the started process. "cancel" leaves everything; "remove" keeps the profile.
 static int Remover(string mode,string target,string output,string language){
  Directory.CreateDirectory(output);debugOutput=output;debugTarget=target;
  string remover=Path.Combine(target,"Uninstall KINAN Browser.exe");Require(File.Exists(remover),"remover exists");
  string profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"KINAN Browser"),sentinel=Path.Combine(profile,"remover-qa-"+Guid.NewGuid().ToString("N")+".json");
  Directory.CreateDirectory(profile);File.WriteAllText(sentinel,"profile must survive a removal without the data switch");
  try{
   using(var process=Process.Start(new ProcessStartInfo(remover,"/LANGUAGE="+language+" /currentuser _?="+target){UseShellExecute=false})){
    debugProcess=process;IntPtr window=IntPtr.Zero;var until=DateTime.UtcNow.AddSeconds(30);
    do{EnumWindows(delegate(IntPtr h,IntPtr p){uint pid;GetWindowThreadProcessId(h,out pid);if(pid==process.Id&&IsWindowVisible(h)&&IsBrowserTitle(Text(h))){window=h;return false;}return true;},IntPtr.Zero);if(window!=IntPtr.Zero)break;Thread.Sleep(100);}while(DateTime.UtcNow<until);
    Require(window!=IntPtr.Zero,"remover window");
    IntPtr data=Wait(window,2016,15);
    Require(SendMessage(data,0xF0,IntPtr.Zero,IntPtr.Zero).ToInt32()==0,"delete-my-data defaults off");
    Require(Control(window,2001)!=IntPtr.Zero&&Control(window,2002)!=IntPtr.Zero&&Control(window,2003)==IntPtr.Zero,"Uninstall and Cancel; the folder cannot be changed");
    Shot(window,Path.Combine(output,"un-1-confirm-"+language+".png"));
    if(mode=="cancel"){
     Click(Control(window,2002));Require(process.WaitForExit(15000),"cancel closes the remover");
     Require(File.Exists(Path.Combine(target,"KINAN Browser.exe")),"cancel removes nothing");
    }else{
     Click(Control(window,2001));
     var progressUntil=DateTime.UtcNow.AddSeconds(15);while(Control(window,2030)==IntPtr.Zero&&Control(window,2016)!=IntPtr.Zero&&DateTime.UtcNow<progressUntil)Thread.Sleep(10);
     if(Control(window,2030)!=IntPtr.Zero)Shot(window,Path.Combine(output,"un-2-progress-"+language+".png"));
     var doneUntil=DateTime.UtcNow.AddSeconds(90);IntPtr finish=IntPtr.Zero;
     do{if(Control(window,2030)==IntPtr.Zero&&Control(window,2016)==IntPtr.Zero)finish=Control(window,2001);if(finish!=IntPtr.Zero)break;Thread.Sleep(50);}while(DateTime.UtcNow<doneUntil);
     if(finish==IntPtr.Zero)Diagnose(window);Require(finish!=IntPtr.Zero,"done page");
     Require(Control(window,2014)==IntPtr.Zero,"no launch switch after removal");
     Shot(window,Path.Combine(output,"un-3-done-"+language+".png"));
     Click(finish);Require(process.WaitForExit(15000)&&process.ExitCode==0,"successful removal exit");
     Require(!File.Exists(Path.Combine(target,"KINAN Browser.exe")),"application removed");
    }
   }
   Require(File.Exists(sentinel),"the profile stays when the data switch is off");
  }finally{try{File.Delete(sentinel);}catch{}}
  return 0;
 }
 public static int Main(string[] args){try{
  if(args[0]=="--verify-installed"){VerifyInstallation(args[1],int.Parse(args[2]));return 0;}
  if(args[0]=="--uninstall-cancel"||args[0]=="--uninstall-ui")return Remover(args[0]=="--uninstall-cancel"?"cancel":"remove",args[1],args[2],args[3]);
  string setup=args[0],target=args[1],output=args[2],language=args[3];int choice=int.Parse(args[4]);
  bool launch=args.Length>5&&(args[5]=="launch"||args[5]=="launch-marker");
  Directory.CreateDirectory(output);
  debugOutput=output;debugTarget=target;
  using(var process=Process.Start(new ProcessStartInfo(setup,"/LANGUAGE="+language+" /currentuser /D="+target){UseShellExecute=false})){
   debugProcess=process;
   IntPtr window=IntPtr.Zero;var until=DateTime.UtcNow.AddSeconds(30);
   do{EnumWindows(delegate(IntPtr h,IntPtr p){uint pid;GetWindowThreadProcessId(h,out pid);if(pid==process.Id&&IsWindowVisible(h)&&IsBrowserTitle(Text(h))){window=h;return false;}return true;},IntPtr.Zero);if(window!=IntPtr.Zero)break;Thread.Sleep(100);}while(DateTime.UtcNow<until);
   Require(window!=IntPtr.Zero,"actual NSIS window");Thread.Sleep(500);
   Shot(window,Path.Combine(output,"0-initial-"+language+".png"));
   var tree=new StringBuilder();EnumChildWindows(window,delegate(IntPtr h,IntPtr p){var cls=new StringBuilder(256);GetClassName(h,cls,256);tree.AppendLine(GetDlgCtrlID(h)+" "+cls+" visible="+IsWindowVisible(h)+" text="+Text(h));return true;},IntPtr.Zero);File.WriteAllText(Path.Combine(output,"window-tree.txt"),tree.ToString());Console.WriteLine(tree.ToString());
   Wait(window,2001,10);
   // The approved design has one ready page with the path and its three options.
   if(args.Length>5&&(args[5]=="ready"||args[5]=="welcome"||args[5]=="options")){
    Require(!Directory.Exists(target),"destination untouched before install");
    Shot(window,Path.Combine(output,"1-ready-"+language+".png"));
    Click(Control(window,2002));
    IntPtr yes=IntPtr.Zero;var cancelUntil=DateTime.UtcNow.AddSeconds(10);
    do{EnumWindows(delegate(IntPtr h,IntPtr p){uint pid;GetWindowThreadProcessId(h,out pid);if(pid==process.Id&&IsWindowVisible(h)){var button=Control(h,6);if(button!=IntPtr.Zero){yes=button;return false;}}return true;},IntPtr.Zero);if(yes!=IntPtr.Zero)break;Thread.Sleep(50);}while(DateTime.UtcNow<cancelUntil);
    Require(yes!=IntPtr.Zero,"cancellation asks for confirmation");Click(yes);
    Require(process.WaitForExit(15000),"cancel exits setup");Require(!Directory.Exists(target),"cancel leaves no installation directory");return 0;
   }
   Shot(window,Path.Combine(output,"1-ready-"+language+".png"));
   Require(SendMessage(Control(window,2010),0xF0,IntPtr.Zero,IntPtr.Zero).ToInt32()==1,"desktop defaults on");Require(SendMessage(Control(window,2011),0xF0,IntPtr.Zero,IntPtr.Zero).ToInt32()==1,"Start menu defaults on");Require(SendMessage(Control(window,2012),0xF0,IntPtr.Zero,IntPtr.Zero).ToInt32()==0,"default browser defaults off");Require(Control(window,2013)==IntPtr.Zero,"three options only");
   SetWindowText(Control(window,2015),target);Check(Control(window,2010),choice);Check(Control(window,2011),choice);
   Shot(window,Path.Combine(output,"2-ready-"+language+".png"));
   Click(Control(window,2001));
   var progressUntil=DateTime.UtcNow.AddSeconds(15);while(Control(window,2030)==IntPtr.Zero&&Control(window,2014)==IntPtr.Zero&&DateTime.UtcNow<progressUntil)Thread.Sleep(10);
   if(Control(window,2030)!=IntPtr.Zero){Shot(window,Path.Combine(output,"3-progress-"+language+".png"));string progress=Text(Control(window,2020));File.WriteAllText(Path.Combine(output,"progress-"+language+".txt"),"Actual NSIS progress sample: "+progress);}
   Wait(window,2014);Require(File.Exists(Path.Combine(target,"KINAN Browser.exe")),"application extracted before success page");Require(SendMessage(Control(window,2014),0xF0,IntPtr.Zero,IntPtr.Zero).ToInt32()==1,"launch defaults on");
   Shot(window,Path.Combine(output,"4-done-"+language+".png"));Check(Control(window,2014),launch?1:0);Click(Control(window,2001));Require(process.WaitForExit(15000)&&process.ExitCode==0,"successful installation exit");
  }
  if(launch)VerifyLaunch(target,output,args[5]=="launch-marker");
  else{
   Thread.Sleep(2000);Require(!File.Exists(Path.Combine(target,"qa-launched.txt")),"launch-off does not execute the fixture");
   foreach(var process in Process.GetProcessesByName("KINAN Browser"))using(process){Require(!IsInstalledProcess(process,target),"launch-off leaves the installed browser stopped");}
  }
  VerifyInstallation(target,choice);
  File.WriteAllText(Path.Combine(output,"windows-version.txt"),Environment.OSVersion.VersionString+"\nNative NSIS installer, actual host OS; not a Windows 10/11 compatibility claim.");
  return 0;
 }catch(Exception e){Console.Error.WriteLine(e);return 1;}}
}
