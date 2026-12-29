'use strict';
// The PDF editor page's bridge (ui/pdf-editor/): only the editor's own channels, each answered by main for this
// tab alone (pdf-editor-ipc.js). Sandboxed: no Node in the page; a file dropped on the page is named by its path
// only, so main reads it itself.
const {contextBridge,ipcRenderer,webUtils}=require('electron');
const CHANNELS=['kinan:pdf-load','kinan:pdf-theme','kinan:pdf-command'];
const listeners=new Map(CHANNELS.map(channel=>[channel,new Set()]));
for(const channel of CHANNELS)ipcRenderer.on(channel,(_event,payload)=>{for(const fn of listeners.get(channel))try{fn(payload)}catch{}});
contextBridge.exposeInMainWorld('kinanPdf',Object.freeze({
 doc:token=>ipcRenderer.invoke('kinan:pdf-doc',String(token||'')),
 theme:()=>ipcRenderer.invoke('kinan:pdf-theme'),
 openDialog:()=>ipcRenderer.invoke('kinan:pdf-open-dialog'),
 openPath:(file,options)=>ipcRenderer.invoke('kinan:pdf-open-path',String(file||''),{newTab:options?.newTab===true}),
 fetchImage:url=>ipcRenderer.invoke('kinan:pdf-fetch-image',String(url||'')),
 openUrl:url=>ipcRenderer.invoke('kinan:pdf-open-url',String(url||'')),
 recentDownloads:()=>ipcRenderer.invoke('kinan:pdf-recent-downloads'),
 downloadThumb:(id,drawn)=>ipcRenderer.invoke('kinan:pdf-download-thumb',String(id||''),drawn?{stamp:String(drawn.stamp||''),png:drawn.png instanceof Uint8Array?drawn.png:null,
  meta:drawn.meta&&typeof drawn.meta==='object'?{pages:Number(drawn.meta.pages)||0,w:Number(drawn.meta.w)||0,h:Number(drawn.meta.h)||0,empty:drawn.meta.empty===true,draft:drawn.meta.draft===true}:null}:null),
 latestScreenshot:open=>ipcRenderer.invoke('kinan:pdf-latest-screenshot',open===true),
 openSettings:()=>ipcRenderer.invoke('kinan:pdf-open-settings'),
 pasteImage:()=>ipcRenderer.invoke('kinan:pdf-paste-image'),
 openDownload:id=>ipcRenderer.invoke('kinan:pdf-open-download',String(id||'')),
 fonts:()=>ipcRenderer.invoke('kinan:pdf-fonts'),
 fontBytes:id=>ipcRenderer.invoke('kinan:pdf-font-bytes',String(id||'')),
 save:(bytes,mode,name)=>ipcRenderer.invoke('kinan:pdf-save',{bytes,mode,name}),
 saveTarget:()=>ipcRenderer.invoke('kinan:pdf-save-target'),
 pickFolder:current=>ipcRenderer.invoke('kinan:pdf-pick-folder',String(current||'')),
 fileExists:(folder,name)=>ipcRenderer.invoke('kinan:pdf-file-exists',{folder:String(folder||''),name:String(name||'')}),
 saveTo:(bytes,options)=>ipcRenderer.invoke('kinan:pdf-save-to',{bytes,folder:String(options?.folder||''),name:String(options?.name||''),original:options?.original===true,overwrite:options?.overwrite===true,becomes:options?.becomes===true,clean:options?.clean===true}),
 pickFiles:(kind,multi)=>ipcRenderer.invoke('kinan:pdf-pick-files',{kind:String(kind||''),multi:multi===true}),
 convertImage:(bytes,name)=>ipcRenderer.invoke('kinan:pdf-convert-image',{bytes,name:String(name||'')}),
 folderFiles:()=>ipcRenderer.invoke('kinan:pdf-folder-files'),
 folderRead:name=>ipcRenderer.invoke('kinan:pdf-folder-read',String(name||'')),
 openBytes:(bytes,name,options)=>ipcRenderer.invoke('kinan:pdf-open-bytes',{bytes,name:String(name||''),newTab:options?.newTab===true,fit:options?.fit==='page'?'page':''}),
 imageEditor:options=>ipcRenderer.invoke('kinan:pdf-image-editor',{focus:options?.focus==='bg'?'bg':'',...(options?.picture?{picture:{dataUrl:String(options.picture.dataUrl||''),name:String(options.picture.name||'')}}:{})}),
 saveImage:(bytes,options)=>ipcRenderer.invoke('kinan:pdf-save-image',{bytes,folder:String(options?.folder||''),name:String(options?.name||''),overwrite:options?.overwrite===true}),
 scanners:()=>ipcRenderer.invoke('kinan:pdf-scanners'),
 scan:options=>ipcRenderer.invoke('kinan:pdf-scan',{deviceId:String(options?.deviceId||''),dpi:Number(options?.dpi)||200,color:String(options?.color||'color'),source:String(options?.source||'flatbed')}),
 ocrAvailable:()=>ipcRenderer.invoke('kinan:pdf-ocr',null),
 ocrPage:bytes=>ipcRenderer.invoke('kinan:pdf-ocr',bytes),
 signatures:()=>ipcRenderer.invoke('kinan:pdf-signatures'),
 signatureSave:data=>ipcRenderer.invoke('kinan:pdf-signature-save',String(data||'')),
 signatureDelete:id=>ipcRenderer.invoke('kinan:pdf-signature-delete',String(id||'')),
 saveText:(text,name)=>ipcRenderer.invoke('kinan:pdf-save-text',{text,name}),
 print:bytes=>ipcRenderer.invoke('kinan:pdf-print',bytes),
 state:state=>ipcRenderer.invoke('kinan:pdf-state',state),
 close:options=>ipcRenderer.invoke('kinan:pdf-close',{discard:options?.discard===true}),
 copyText:text=>ipcRenderer.invoke('kinan:pdf-copy-text',String(text||'')),
 translate:text=>ipcRenderer.invoke('kinan:pdf-translate',String(text||'')),
 translateGoogle:text=>ipcRenderer.invoke('kinan:pdf-translate-google',String(text||'')),
 openLink:url=>ipcRenderer.invoke('kinan:pdf-open-link',String(url||'')),
 pathOf:file=>{try{return webUtils.getPathForFile(file)||''}catch{return ''}},
 on:(name,fn)=>{const set=listeners.get('kinan:pdf-'+name);if(set&&typeof fn==='function')set.add(fn)}
}));
