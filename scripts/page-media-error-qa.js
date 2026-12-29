'use strict';
// kinan:page-media-error (0.9.118): only a page's top frame may report; a subframe (an ad or embed iframe) can no
// longer fill the error log or count towards turning hardware video decoding off. Runs the real handler from
// electron/main.js against stand-ins for what it calls.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const main=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
const block=(main.match(/ipcMain\.on\('kinan:page-media-error',[\s\S]*?\n\}\);/)||[])[0];
assert(block,'kinan:page-media-error handler not found in electron/main.js');
const run=event=>{
 const writes=[],decodes=[];
 const ipcMain={on:(_name,fn)=>fn(event,{code:3,message:'decode'})};
 new Function('ipcMain','findPageOwner','floatingBrowser','errorLog','HARDWARE_VIDEO_DECODE','mediaDecodeFailed','GPU','let mediaErrorsLogged=0;'+block)(
  ipcMain,()=>({}),null,{write:(...a)=>writes.push(a)},true,e=>{decodes.push(e);return false},{MEDIA_DECODE_FAILURES_BEFORE_OFF:3});
 return {writes,decodes};
};
const mainFrame={url:'https://example.com/'},sub={url:'https://ads.example/'};
const sender={mainFrame,getURL:()=>'https://example.com/'};
const top=run({sender,senderFrame:mainFrame});
assert.deepEqual(top.writes,[['media-error',3,'hw-decode']]);
assert.deepEqual(top.decodes,[{code:3,message:'decode'}]);
const child=run({sender,senderFrame:sub});
assert.deepEqual(child,{writes:[],decodes:[]},'a subframe report is ignored');
const gone=run({sender,senderFrame:null});
assert.deepEqual(gone,{writes:[],decodes:[]},'a report without a live frame is ignored');
console.log('PASS page media error: top frame reports logged and counted; subframe and frameless reports refused.');
