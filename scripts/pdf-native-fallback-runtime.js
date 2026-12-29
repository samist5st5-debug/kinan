'use strict';
// Run with Electron. Only the PDF editor is started. Both image sources are local fixtures.
const {app,BaseWindow,WebContentsView,session,protocol,ipcMain,nativeImage}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {setTimeout:pause}=require('node:timers/promises');
const {createPdfEditor,registerPdfScheme,pdfChannelHandle,TAB_URL}=require('../electron/pdf/pdf-editor.js');
const {registerPdfEditorIpc}=require('../electron/pdf/pdf-editor-ipc.js');
const {guardChannels}=require('../electron/channel-policy.js');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-native-pdf-'));
app.setPath('userData',profile);
app.disableHardwareAcceleration();
registerPdfScheme(protocol);
async function run(){
 const calls=[];
 let width=13;
 const source={
  async read(){calls.push('read');return []},
  readImage(){
   calls.push('native');
   const height=8;
   const img=nativeImage.createFromBitmap(Buffer.alloc(width*height*4,Buffer.from([90,120,210,255])),{width,height});
   assert.equal(img.isEmpty(),false);
   assert.deepEqual(img.getSize(),{width,height});
   const encode=img.toPNG.bind(img);
   Object.defineProperty(img,'toPNG',{value:()=>{calls.push('encode');return encode()}});
   return img;
  }
 };
 const notify=()=>{};
 const editor=createPdfEditor({app,session,protocol,WebContentsView,ipcMain,clipboard:source,imageLimits:{edge:12},
  getStore:()=>({language:'en'}),nativeText:key=>key,notify,closeTab:()=>{}});
 const handle=pdfChannelHandle({ipcMain,guardChannels,editorOf:editor.editorOf,findProfile:()=>{throw Error('unexpected sender')}});
 registerPdfEditorIpc({handle,getPdfEditor:()=>editor,notify});
 const win=new BaseWindow({show:false,width:1200,height:800});
 const tab={id:1};
 const view=editor.attach({private:true,tabs:[tab],win,activeId:1},tab,TAB_URL);
 win.contentView.addChildView(view);
 view.setBounds({x:0,y:0,width:1200,height:800});
 const wc=view.webContents;wc.setBackgroundThrottling(false);
 const js=code=>wc.executeJavaScript(code);
 async function waitFor(code){
  for(let i=0;i<200;i++){if(await js(code))return;await pause(50)}
  console.log(await js("JSON.stringify([window.__kpdfState().pages.length,document.querySelector('.kpdf-toast')?.textContent])"));throw Error('Timeout '+code+' '+JSON.stringify(calls));
 }
 const paste=()=>js('document.querySelector("[data-act=quick-paste]").click()');
 const pages='window.__kpdfState().pages.length';
 await waitFor('!!document.querySelector(".kpdf-home .kpdf-tiles[data-ready]")');
 assert.equal(await js(pages),0);
 await paste();
 const message=require('../ui/i18n.js').t('en','pdfImageTooBig');
 await waitFor('document.querySelector(".kpdf-toast")?.textContent==='+JSON.stringify(message));
 assert.deepEqual(calls,['read','native']);
 assert.equal(await js(pages),0);
 console.log('PASS 13x8, edge 12: too-big, zero PNG calls, zero pages');
 calls.length=0;
 width=12;
 await paste();
 await waitFor(pages+'===1 && !!document.querySelector(".kpdf-sheet canvas")');
 assert.deepEqual(calls,['read','native','encode']);
 console.log('PASS 12x8: one PNG call, one rendered PDF page. Electron '+process.versions.electron);
 wc.close();
 win.destroy();
}
app.whenReady().then(run).then(()=>app.exit(0)).catch(error=>{console.error(error);app.exit(1)});
