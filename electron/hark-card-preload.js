'use strict';
// Preload of the Hark card frame (drag bar and resize edges). It can only ask the main process to
// move, resize, pop out or close this window's card; the main process checks who is asking.
const {contextBridge,ipcRenderer}=require('electron');
const query=new URLSearchParams(location.search),lang=query.get('lang')==='en'?'en':'ar';
const theme=['soft','midnight','system'].includes(query.get('theme'))?query.get('theme'):'soft';
const accent=/^#[0-9a-f]{6}$/i.test(query.get('accent')||'')?query.get('accent'):'#5848e8';
const bg=/^#[0-9a-f]{6}$/i.test(query.get('bg')||'')?query.get('bg'):'';
const radiusOf=value=>['sharp','soft','round'].includes(value)?value:'soft';
const washOf=value=>/^(rgb\(\d+ \d+ \d+ \/ [\d.]+\) [\d.]+%,?)+$/.test(value||'')?value:'';
contextBridge.exposeInMainWorld('harkCard',{
  lang,theme,accent,bg,wash:washOf(query.get('wash')),radius:radiusOf(query.get('radius')),
  move:(dx,dy)=>ipcRenderer.send('kinan:hark-card-move',{dx,dy}),
  resize:(edge,dx,dy)=>ipcRenderer.send('kinan:hark-card-resize',{edge,dx,dy}),
  pop:()=>ipcRenderer.send('kinan:hark-card-pop'),
  close:()=>ipcRenderer.send('kinan:hark-card-close'),
  collapse:value=>ipcRenderer.send('kinan:hark-card-collapse',!!value),
  onMode:fn=>{ipcRenderer.on('kinan:hark-card-mode',(_event,collapsed)=>fn(!!collapsed))},
  onLoading:fn=>{ipcRenderer.on('kinan:hark-card-loading',(_event,loading)=>fn(!!loading))},
  onLang:fn=>{ipcRenderer.on('kinan:hark-card-lang',(_event,value)=>fn(value==='en'?'en':'ar'))},
  onTheme:fn=>{ipcRenderer.on('kinan:hark-card-theme',(_event,value)=>fn(String(value?.theme||''),String(value?.accent||''),String(value?.bg||''),washOf(value?.wash),radiusOf(value?.radius)))}
});
