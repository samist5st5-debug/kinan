'use strict';
// Only the bounded, sandboxed menu view loads this preload. No contextBridge,
// no API is exposed to the renderer. Electron's before-mouse-event does not
// report native mouse wheels; the trusted DOM wheel is the single ingress.
const {ipcRenderer}=require('electron');
let ownerEpoch=0;
ipcRenderer.on('kinan-menu-wheel-owner',(_event,epoch)=>{ownerEpoch=Number.isSafeInteger(epoch)&&epoch>0?epoch:0});
window.addEventListener('wheel',e=>{
 const panel=e.target?.closest?.('.kinan-menu-mirror');
 if(!panel)return;
 // Never let the mirror independently scroll away from its source.
 e.preventDefault();
 if(!e.isTrusted||!ownerEpoch||e.ctrlKey||e.altKey||e.metaKey)return;
 const mode=e.deltaMode,line=parseFloat(getComputedStyle(e.target).lineHeight)||16;
 const dx=e.deltaX*(mode===1?line:mode===2?panel.clientWidth:1),dy=e.deltaY*(mode===1?line:mode===2?panel.clientHeight:1);
 if(!Number.isFinite(dx)||!Number.isFinite(dy)||(!dx&&!dy))return;
 ipcRenderer.send('kinan-menu-wheel',{epoch:ownerEpoch,panel:panel.id,x:e.clientX,y:e.clientY,dx,dy,at:Date.now()});
},{capture:true,passive:false});
