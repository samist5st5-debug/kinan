'use strict';
// Chromium decodes passive image bytes only, in a short-lived isolated window.
// No page navigation, profile cookies, KINAN preload or Node capabilities.
function createIconDecoder(BrowserWindow){
 let queue=Promise.resolve();
 return function decode(bytes,mime){
  const job=async()=>{
   if(!Buffer.isBuffer(bytes)||bytes.length>350000||!['image/x-icon','image/svg+xml','image/gif','image/webp'].includes(mime))return '';
   let win,timer;
   try{
    win=new BrowserWindow({show:false,width:64,height:64,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,offscreen:true,partition:'kinan-passive-icon-decoder'}});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',event=>event.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    const work=(async()=>{
     await win.loadURL('data:text/html,'+encodeURIComponent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'none\'"><canvas width="48" height="48"></canvas>'));
     const src='data:'+mime+';base64,'+bytes.toString('base64');
     return win.webContents.executeJavaScript('new Promise(resolve=>{const image=new Image();image.onerror=()=>resolve(\"\");image.onload=()=>{try{const c=document.querySelector(\"canvas\");c.getContext(\"2d\").drawImage(image,0,0,48,48);resolve(c.toDataURL(\"image/png\"))}catch{resolve(\"\")}};image.src='+JSON.stringify(src)+'})');
    })();
    return await Promise.race([work,new Promise(resolve=>{timer=setTimeout(()=>resolve(''),4000)})]);
   }catch{return ''}
   finally{clearTimeout(timer);if(win&&!win.isDestroyed())win.destroy()}
  };
  const result=queue.then(job,job);queue=result.catch(()=>{});return result;
 };
}
module.exports={createIconDecoder};
