// KINAN's narrow, opt-in elevation boundary. No shell, downloaded commands,
// password arguments or general process-launch IPC. The browser stays unelevated.
using System;
using System.IO;
using System.IO.Pipes;
using System.Diagnostics;
using System.Security.Principal;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Threading;
using System.ServiceProcess;

static class KinanVpnBroker {
 static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 65536 };
 static string engineRoot, tunnelRoot, engine, wg;
 static readonly HashSet<string> Active = new HashSet<string>();
 static readonly Regex Id = new Regex("^p[a-z0-9]{8,32}$");
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetNamedPipeClientProcessId(IntPtr h, out uint pid);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetNamedPipeServerProcessId(IntPtr h, out uint pid);
 [DllImport("wintrust.dll", ExactSpelling=true, CharSet=CharSet.Unicode)] static extern int WinVerifyTrust(IntPtr hwnd, [MarshalAs(UnmanagedType.LPStruct)] Guid action, IntPtr data);
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct TrustFile { public uint size; public string path; public IntPtr file, subject; }
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct TrustData { public uint size; public IntPtr callback, sip; public uint ui, revoke, choice; public IntPtr file; public uint stateAction; public IntPtr state, url; public uint flags, context; }
 static bool Signed(string file) {
  IntPtr fp=IntPtr.Zero, dp=IntPtr.Zero;
  try {
   var f=new TrustFile { size=(uint)Marshal.SizeOf(typeof(TrustFile)), path=file };
   fp=Marshal.AllocHGlobal(Marshal.SizeOf(f)); Marshal.StructureToPtr(f,fp,false);
   var d=new TrustData { size=(uint)Marshal.SizeOf(typeof(TrustData)), ui=2, choice=1, file=fp, flags=0x1000 };
   dp=Marshal.AllocHGlobal(Marshal.SizeOf(d)); Marshal.StructureToPtr(d,dp,false);
   if(WinVerifyTrust(new IntPtr(-1), new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE"),dp)!=0)return false;
   using(var c=new X509Certificate2(X509Certificate.CreateFromSignedFile(file)))
    return c.GetNameInfo(X509NameType.SimpleName,false)=="WireGuard LLC";
  } catch { return false; } finally {
   if(fp!=IntPtr.Zero){Marshal.DestroyStructure(fp,typeof(TrustFile));Marshal.FreeHGlobal(fp);}
   if(dp!=IntPtr.Zero)Marshal.FreeHGlobal(dp);
  }
 }
 static string Quote(string s) { if(s.IndexOf('"')>=0||s.IndexOf('\0')>=0)throw new Exception("invalid-argument"); return "\""+s+"\""; }
 static string Run(string exe,string args,int timeout) {
  using(var p=Process.Start(new ProcessStartInfo(exe,args) { UseShellExecute=false, CreateNoWindow=true, RedirectStandardOutput=true, RedirectStandardError=true })) {
   var output=p.StandardOutput.ReadToEndAsync(); var errors=p.StandardError.ReadToEndAsync();
   if(!p.WaitForExit(timeout)){try{p.Kill();}catch{} throw new Exception("engine-timeout");}
   if(p.ExitCode!=0)throw new Exception("engine-failed");
   return output.Result;
  }
 }
 static string Hash(string s) { using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(s))).Replace("-", "").ToLowerInvariant().Substring(0,16); }
 static void PrivateDirectory(string dir) {
  // Reject pre-planted reparse points before touching anything as administrator.
  string parent=Path.GetDirectoryName(dir);
  if(!Directory.Exists(parent))PrivateDirectory(parent);
  if(Directory.Exists(dir)&&(File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)throw new Exception("unsafe-directory");
  Directory.CreateDirectory(dir);
  var acl=new DirectorySecurity();acl.SetAccessRuleProtection(true,false);acl.SetOwner(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null));
  foreach(var sid in new[]{WellKnownSidType.BuiltinAdministratorsSid,WellKnownSidType.LocalSystemSid})
   acl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid,null),FileSystemRights.FullControl,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));
  Directory.SetAccessControl(dir,acl);
 }
 static void PrepareEngine(string ownerSid) {
  string source=Path.GetDirectoryName(typeof(KinanVpnBroker).Assembly.Location);
  engineRoot=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),"KINAN Browser VPN");
  PrivateDirectory(engineRoot);
  // A privileged service must never execute from a user-writable install folder.
  string version=FileVersionInfo.GetVersionInfo(Path.Combine(source,"wireguard.exe")).FileVersion;
  if(!Regex.IsMatch(version??"","^[0-9.]+$"))throw new Exception("engine-missing");
  string protectedEngine=Path.Combine(engineRoot,version);PrivateDirectory(protectedEngine);
  foreach(string name in new[]{"wireguard.exe","wg.exe"}) {
   string src=Path.Combine(source,name), dst=Path.Combine(protectedEngine,name);
   if(!File.Exists(dst)||!Signed(dst)) {
    string temp=dst+".new";File.Copy(src,temp,true);
    // Validate the protected copy, after the copy, closing the source-file race.
    if(!Signed(temp)){File.Delete(temp);throw new Exception("invalid-engine-signature");}
    if(File.Exists(dst))File.Delete(dst);File.Move(temp,dst);
   }
  }
  engine=Path.Combine(protectedEngine,"wireguard.exe");wg=Path.Combine(protectedEngine,"wg.exe");
  tunnelRoot=Path.Combine(engineRoot,Hash(ownerSid));PrivateDirectory(tunnelRoot);
 }
 static string Name(string id,string sid) { if(!Id.IsMatch(id))throw new Exception("invalid-profile");return "KINAN-"+id.Substring(1).Substring(0,Math.Min(24,id.Length-1)); }
 static string CleanConfig(string text) {
  if(text==null||text.Length>32768)throw new Exception("invalid-config");
  string section=""; var keys=new HashSet<string>();var lines=new List<string>();
  foreach(string raw in text.Split('\n')) {
   string line=Regex.Replace(raw,"[#;].*$","").Trim();if(line.Length==0)continue;
   if(line=="[Interface]"||line=="[Peer]") {section=line;if(!keys.Add(section))throw new Exception("invalid-config");lines.Add(line);continue;}
   var m=Regex.Match(line,"^([A-Za-z]+)\\s*=\\s*(.+)$");if(!m.Success||section=="")throw new Exception("invalid-config");
   string key=m.Groups[1].Value,value=m.Groups[2].Value;
   string allowed=section=="[Interface]"?"|PrivateKey|Address|DNS|MTU|":"|PublicKey|PresharedKey|AllowedIPs|Endpoint|PersistentKeepalive|";
   if(!allowed.Contains("|"+key+"|")||!keys.Add(section+key))throw new Exception("invalid-config");
   if(key.EndsWith("Key")) {if(!Regex.IsMatch(value,"^[A-Za-z0-9+/]{43}=$"))throw new Exception("invalid-config");}
   else if(key=="Endpoint") {if(!Regex.IsMatch(value,"^(?:[A-Za-z0-9.-]+|\\[[0-9A-Fa-f:]+\\]):[0-9]{1,5}$"))throw new Exception("invalid-config");}
   else if(!Regex.IsMatch(value,"^[0-9A-Fa-f:., /]+$"))throw new Exception("invalid-config");
   lines.Add(key+" = "+value);
  }
  foreach(string required in new[]{"[Interface]PrivateKey","[Interface]Address","[Peer]PublicKey","[Peer]AllowedIPs","[Peer]Endpoint"})
   if(!keys.Contains(required))throw new Exception("invalid-config");
  return string.Join("\r\n",lines)+"\r\n";
 }
 static object Status(string name) {
  try {
   // Read only handshake times and counters: never return a private key via IPC.
   string hands=Run(wg,"show "+Quote(name)+" latest-handshakes",5000);
   long last=0;foreach(string line in hands.Split('\n')) {var parts=line.Trim().Split('\t');long n;if(parts.Length==2&&long.TryParse(parts[1],out n))last=Math.Max(last,n);}
   long now=DateTimeOffset.UtcNow.ToUnixTimeSeconds();
   return new { ok=true,status="connected",verified=last>0&&now-last<180,handshake=last };
  } catch {try{using(var service=new ServiceController("WireGuardTunnel$"+name)){var s=service.Status;return new {ok=true,status=s==ServiceControllerStatus.Running?"connected":s==ServiceControllerStatus.Stopped?"disconnected":"connecting",verified=false,handshake=0};}}catch(Exception e){var native=e.InnerException as System.ComponentModel.Win32Exception;return new {ok=true,status=native!=null&&native.NativeErrorCode==1060?"disconnected":"unknown",verified=false,handshake=0};} }
 }
 static void Stop(string name) {
  try {Run(engine,"/uninstalltunnelservice "+Quote(name),15000);}catch {if((string)GetStatus(name)["status"]!="disconnected")throw;}
  Active.Remove(name);
  string file=Path.Combine(tunnelRoot,name+".conf.dpapi");if(File.Exists(file))File.Delete(file);
 }
 static Dictionary<string,object> GetStatus(string name) {return Json.Deserialize<Dictionary<string,object>>(Json.Serialize(Status(name)));}
 static object Dispatch(Dictionary<string,object> request,string sid) {
  string action=Convert.ToString(request["action"]),id=Convert.ToString(request["profile"]),name=Name(id,sid);
  if(action=="status")return Status(name);
  if(action=="disconnect"){Stop(name);return Status(name);}
  if(action!="connect")throw new Exception("unsupported");
  string text=CleanConfig(Convert.ToString(request["config"]));
  foreach(string other in new List<string>(Active))if(other!=name)Stop(other);
  if((string)GetStatus(name)["status"]=="connected")return Status(name);
  // The SYSTEM service can decrypt machine DPAPI. Its directory remains admin/SYSTEM only.
  byte[] plain=Encoding.UTF8.GetBytes(text), encrypted=ProtectedData.Protect(plain,null,DataProtectionScope.LocalMachine);
  Array.Clear(plain,0,plain.Length);
  string config=Path.Combine(tunnelRoot,name+".conf.dpapi");File.WriteAllBytes(config,encrypted);
  try {
   Run(engine,"/installtunnelservice "+Quote(config),20000);Active.Add(name);
   // Opt-in connection belongs to this browser session, never to Windows boot.
   Run(Path.Combine(Environment.SystemDirectory,"sc.exe"),"config "+Quote("WireGuardTunnel$"+name)+" start= demand",10000);
   // A handshake requires outbound traffic. This opt-in HTTPS probe sends no
   // profile, private keys, task data or browsing history.
   System.Threading.Tasks.Task.Run(delegate {
    try {System.Net.ServicePointManager.SecurityProtocol=System.Net.SecurityProtocolType.Tls12;
     var probe=(System.Net.HttpWebRequest)System.Net.WebRequest.Create("https://www.cloudflare.com/cdn-cgi/trace");probe.Proxy=null;probe.Timeout=10000;
     using(var response=probe.GetResponse()){} }catch{}
   });
   var until=DateTime.UtcNow.AddSeconds(30);
   do {var state=GetStatus(name);if((bool)state["verified"])return state;Thread.Sleep(400);}while(DateTime.UtcNow<until);
   Stop(name);return new {ok=false,error="handshake-timeout",status="disconnected",verified=false};
  } catch {try{Stop(name);}catch{}throw;}
 }
 static void Elevated(string pipe,uint parent) {
  if(!Regex.IsMatch(pipe,"^KINAN-VPN-[a-f0-9]{32}$")||!(new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator)))throw new Exception("unauthorized");
  using(var p=new NamedPipeClientStream(".",pipe,PipeDirection.InOut,PipeOptions.None)) {
   p.Connect(15000);uint pid;if(!GetNamedPipeServerProcessId(p.SafePipeHandle.DangerousGetHandle(),out pid)||pid!=parent)throw new Exception("wrong-server");
   using(var reader=new StreamReader(p,Encoding.UTF8,false,4096,true))using(var writer=new StreamWriter(p,new UTF8Encoding(false),4096,true){AutoFlush=true}) {
    string sid=reader.ReadLine();if(sid==null||sid.Length>200)throw new Exception("invalid-owner");new SecurityIdentifier(sid);
    PrepareEngine(sid);writer.WriteLine("READY");
    try {
     string line;while((line=reader.ReadLine())!=null) {
      if(line.Length>65536)break;
      var request=Json.Deserialize<Dictionary<string,object>>(line);
      object requestId; if(request==null||!request.TryGetValue("requestId",out requestId)||!(requestId is int)||(int)requestId<1)break;
      Dictionary<string,object> response;
      try {response=Json.Deserialize<Dictionary<string,object>>(Json.Serialize(Dispatch(request,sid)));}
      catch(Exception e) {response=new Dictionary<string,object>{{"ok",false},{"error",e.Message}};}
      response["requestId"]=requestId;writer.WriteLine(Json.Serialize(response));
     }
    } finally {foreach(string name in new List<string>(Active))try{Stop(name);}catch{}}
   }
  }
 }
 static int Client() {
  string sid=WindowsIdentity.GetCurrent().User.Value,pipe="KINAN-VPN-"+Guid.NewGuid().ToString("N");
  var acl=new PipeSecurity();acl.SetAccessRuleProtection(true,false);
  foreach(var s in new[]{new SecurityIdentifier(sid),new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null),new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null)})
   acl.AddAccessRule(new PipeAccessRule(s,PipeAccessRights.FullControl,AccessControlType.Allow));
  using(var p=new NamedPipeServerStream(pipe,PipeDirection.InOut,1,PipeTransmissionMode.Byte,PipeOptions.Asynchronous,65536,65536,acl)) {
   Process child=null;
   try {
    // ShellExecute is used ONLY for Windows' native UAC, with this fixed binary and switches.
    child=Process.Start(new ProcessStartInfo(typeof(KinanVpnBroker).Assembly.Location,"--elevated "+pipe+" "+Process.GetCurrentProcess().Id){UseShellExecute=true,Verb="runas",WindowStyle=ProcessWindowStyle.Hidden});
    var wait=p.BeginWaitForConnection(null,null);if(!wait.AsyncWaitHandle.WaitOne(45000))throw new Exception("elevation-timeout");p.EndWaitForConnection(wait);
    uint pid;if(child==null||!GetNamedPipeClientProcessId(p.SafePipeHandle.DangerousGetHandle(),out pid)||pid!=child.Id)throw new Exception("wrong-client");
    using(var reader=new StreamReader(p,Encoding.UTF8,false,4096,true))using(var writer=new StreamWriter(p,new UTF8Encoding(false),4096,true){AutoFlush=true}) {
     writer.WriteLine(sid);if(reader.ReadLine()!="READY")throw new Exception("engine-missing");
     Console.WriteLine("{\"ready\":true,\"protocol\":2}");Console.Out.Flush();
     string line;while((line=Console.ReadLine())!=null) {if(line.Length>65536)break;writer.WriteLine(line);var result=reader.ReadLine();if(result==null)break;Console.WriteLine(result);Console.Out.Flush();}
    }
    return 0;
   } catch(System.ComponentModel.Win32Exception e) {Console.WriteLine(Json.Serialize(new{ok=false,error=e.NativeErrorCode==1223?"cancelled":"elevation-failed"}));return 1;}
   finally { if(child!=null)child.Dispose(); }
  }
 }
 static int Cleanup(bool elevated) {
  string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),"KINAN Browser VPN");
  if(!Directory.Exists(root))return 0;
  if(!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator)) {
   if(elevated)return 1;
   try {using(var p=Process.Start(new ProcessStartInfo(typeof(KinanVpnBroker).Assembly.Location,"--cleanup-elevated"){UseShellExecute=true,Verb="runas",WindowStyle=ProcessWindowStyle.Hidden})){p.WaitForExit();return p.ExitCode;}}catch{return 1;}
  }
  foreach(var s in ServiceController.GetServices())using(s){
   if(!Regex.IsMatch(s.ServiceName,"^WireGuardTunnel\\$KINAN-[a-z0-9]{8,24}$"))continue;
   string image=Convert.ToString(Microsoft.Win32.Registry.GetValue("HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\"+s.ServiceName,"ImagePath",""));
   if(!image.StartsWith("\""+root+"\\",StringComparison.OrdinalIgnoreCase))continue;
   if(s.Status!=ServiceControllerStatus.Stopped){s.Stop();s.WaitForStatus(ServiceControllerStatus.Stopped,TimeSpan.FromSeconds(20));}
   Run(Path.Combine(Environment.SystemDirectory,"sc.exe"),"delete "+Quote(s.ServiceName),10000);
  }
  if((File.GetAttributes(root)&FileAttributes.ReparsePoint)!=0)throw new Exception("unsafe-directory");
  Directory.Delete(root,true);return 0;
 }
 public static int Main(string[] args) {
  try {
   if(args.Length==1&&args[0]=="--self-test") {
    if(CleanConfig("[Interface]\nPrivateKey = "+new string('A',43)+"=\nAddress = 10.2.0.2/32\n[Peer]\nPublicKey = "+new string('A',43)+"=\nAllowedIPs = 0.0.0.0/0\nEndpoint = vpn.example.com:51820").Length<50)return 1;
    try{CleanConfig("[Interface]\nPostUp = cmd.exe");return 1;}catch{}
    Console.WriteLine("PASS native VPN config parser: canonical config accepted; script directives rejected. Live elevation/tunneling not exercised.");return 0;
   }
   if(args.Length==1&&args[0]=="--verify-runtime") {string root=Path.GetDirectoryName(typeof(KinanVpnBroker).Assembly.Location);foreach(string name in new[]{"wireguard.exe","wg.exe"})if(!Signed(Path.Combine(root,name)))return 1;Console.WriteLine("PASS runtime WinVerifyTrust verification of both bundled WireGuard executables.");return 0;}
   if(args.Length==3&&args[0]=="--elevated"){Elevated(args[1],uint.Parse(args[2]));return 0;}
   if(args.Length==1&&(args[0]=="--cleanup"||args[0]=="--cleanup-elevated"))return Cleanup(args[0]=="--cleanup-elevated");
   if(args.Length==1&&args[0]=="--client")return Client();
   return 2;
  }catch(Exception e){Console.WriteLine(Json.Serialize(new{ok=false,error=e.Message}));return 1;}
 }
}
