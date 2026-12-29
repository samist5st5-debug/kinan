'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const api={
 toggle:value=>ipcRenderer.invoke('kinan:floating-toggle',value),
 navigate:value=>ipcRenderer.invoke('kinan:floating-navigate',typeof value==='string'?value.slice(0,8192):''),
 action:(value,data)=>ipcRenderer.invoke('kinan:floating-action',typeof value==='string'?value:'',data),
 close:()=>ipcRenderer.invoke('kinan:floating-collapse'),
 onFocusAddress:fn=>{if(typeof fn!=='function')return()=>{};const listener=()=>fn();ipcRenderer.on('floating:focus-address',listener);return()=>ipcRenderer.removeListener('floating:focus-address',listener)},
 onToast:fn=>{if(typeof fn!=='function')return()=>{};const listener=(_event,value)=>fn(value);ipcRenderer.on('floating:toast',listener);return()=>ipcRenderer.removeListener('floating:toast',listener)},
 onState:fn=>{if(typeof fn!=='function')return()=>{};const listener=(_event,value)=>fn(value);ipcRenderer.on('floating:state',listener);return()=>ipcRenderer.removeListener('floating:state',listener)}
};
// The main browser's corner setting (look.radius: sharp | soft | round), sent by main on load and whenever it changes:
// html and body carry data-look-radius as the main window's body does, so floating-surface.css scales --r-k the same way.
let corners='soft';
function markCorners(){for(const node of [document.documentElement,document.body])if(node)node.dataset.lookRadius=corners}
ipcRenderer.on('floating:corners',(_event,value)=>{corners=['sharp','soft','round'].includes(value)?value:'soft';markCorners()});
document.addEventListener('DOMContentLoaded',markCorners,{once:true});
// Close motion (floating-surfaces.js leave): the card leaves on floating-motion.css km-win-out before main closes it.
ipcRenderer.on('floating:leave',()=>document.body?.classList.add('km-leave'));
contextBridge.exposeInMainWorld('floating',Object.freeze(api));
