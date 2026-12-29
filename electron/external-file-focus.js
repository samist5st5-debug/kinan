'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {spawn}=require('node:child_process');
// Arm before shell.openPath, not after its promise: that promise is not a window-ready signal.
// The observer identifies a visible document window of the associated executable AND document title.
// We lower only KINAN; no SetForegroundWindow, minimization, topmost flag or repeated focus stealing.
function watchFileWindow(win,file,{platform=process.platform,spawnProcess=spawn,readyTimeout=5000,signal=null}={}){
 if(signal?.aborted||platform!=='win32'||!win||win.isDestroyed()||!win.isFocused?.())return Promise.resolve({cancel(){}});
 return new Promise(resolve=>{
  let child,timer,lifetime,settled=false,cancelled=false,buffer='';
  const finish=()=>{if(timer)clearTimeout(timer);if(!settled){settled=true;resolve({cancel})}};
  const cancel=()=>{signal?.removeEventListener('abort',cancel);if(lifetime)clearTimeout(lifetime);cancelled=true;try{child?.kill()}catch{}finish()};
  signal?.addEventListener('abort',cancel,{once:true});
  try{
   const bytes=win.getNativeWindowHandle();
   const handle=(bytes.length===8?bytes.readBigUInt64LE():BigInt(bytes.readUInt32LE())).toString();
   // Node can read inside app.asar; PowerShell cannot execute a -File inside that archive.
   const script=fs.readFileSync(path.join(__dirname,'windows','file-window-watch.ps1'),'utf8');
   const quotedFile=String(file).replace(/'/g,"''");
   const encoded=Buffer.from('& {\n'+script+"\n} '"+handle+"' '"+quotedFile+"'",'utf16le').toString('base64');
   child=spawnProcess('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',encoded],
   {windowsHide:true,stdio:['ignore','pipe','ignore']});
   timer=setTimeout(cancel,readyTimeout);
   lifetime=setTimeout(cancel,26000);
   child.on('error',cancel);child.on('exit',()=>{signal?.removeEventListener('abort',cancel);if(lifetime)clearTimeout(lifetime);finish()});
   child.stdout.on('data',chunk=>{
    buffer+=String(chunk);
    let index;
    while((index=buffer.indexOf('\n'))>=0){
     const line=buffer.slice(0,index).trim();buffer=buffer.slice(index+1);
     if(line==='READY')finish();
     const match=/^WINDOW:(\d+)$/.exec(line);
     if(match&&!cancelled){
      try{if(!win.isDestroyed()&&win.isFocused()){
       win.moveBelow('window:'+match[1]+':0');win.blur();
      }}catch{}
      cancel();
     }
    }
   });
   // A second launch supersedes this observer; caller owns cancellation after an open error.
  }catch{cancel()}
 });
}
module.exports={watchFileWindow};
