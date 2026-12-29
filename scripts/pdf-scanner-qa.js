'use strict';
// The PDF editor's scanner (owner 2026-12-08, item 9) without a scanner: the PowerShell/WIA scripts it builds (device
// list, a scan with its resolution, colour and source, quoting), their powershell.exe arguments, the option checks,
// a fake backend through list()/scan(), and one scan at a time.
const assert=require('node:assert/strict'),path=require('node:path');
const SC=require('../electron/pdf/pdf-scanner.js');
const list=SC.buildListScript();
assert(/New-Object -ComObject WIA\.DeviceManager/.test(list)&&/\$d\.Type -eq 1/.test(list)&&/ConvertTo-Json/.test(list)&&/"error":"no-wia"/.test(list),'list: WIA devices of the scanner type as JSON, no-wia reported');
const dir=path.resolve(path.sep,'tmp',"scan 'x'");
const id="{6BDD1FC6-810F-11D0-BEC7-08002BE2092F}\\0000'1";
const s=SC.buildScanScript({deviceId:id,dpi:300,color:'gray',source:'flatbed',dir});
assert(s.includes("$d.DeviceID -eq '"+id.replace(/'/g,"''")+"'"),'the device id is a single-quoted string, quotes doubled');
assert(s.includes("$dir='"+dir.replace(/'/g,"''")+"'"),'the folder too');
assert(s.includes("Properties.Item('6147').Value=300")&&s.includes("Properties.Item('6148').Value=300"),'resolution');
assert(s.includes("Properties.Item('6146').Value=2"),'greyscale intent');
assert(s.includes("Properties.Item('3088').Value=2"),'flatbed chosen');
assert(s.includes(SC.FORMAT.jpeg)&&!s.includes(SC.FORMAT.png),'grey pages as JPEG');
assert(s.includes(SC.buildFormatScript('jpeg'))&&s.includes("Properties.Item('Quality').Value=95")&&s.includes('WIA.ImageProcess'),'native BMP normalized to JPEG before saving');
assert(SC.buildFormatScript('png').includes(SC.FORMAT.png)&&!SC.buildFormatScript('png').includes('Quality'),'black and white normalized to PNG');
assert(s.indexOf('WIA.ImageProcess')<s.indexOf('$img.SaveFile($f)'),'convert before saving');
assert(/if\(\$true\)\{break\}/.test(s),'flatbed: one page per scan');
const f=SC.buildScanScript({deviceId:'dev',dpi:999,color:'bw',source:'feeder',dir});
assert(f.includes("Properties.Item('3088').Value=1")&&f.includes("Properties.Item('3087')"),'feeder: selected, paper checked before each page');
assert(f.includes("Value=200")&&f.includes("Properties.Item('6146').Value=4")&&f.includes(SC.FORMAT.png),'unknown resolution -> 200, black and white as PNG');
assert(/"error":"no-device"/.test(f)&&/"error":"busy"/.test(f)&&/"error":"failed"/.test(f),'failures reported as JSON');
for(const bad of [{deviceId:'',dir},{deviceId:'a\nb',dir},{deviceId:'x',dir:'relative'},{deviceId:'x'}])assert.throws(()=>SC.buildScanScript(bad),/bad-/);
const args=SC.powershellArgs(s);assert.deepEqual(args.slice(0,4),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass']);
assert.equal(args[4],'-EncodedCommand');assert.equal(Buffer.from(args[5],'base64').toString('utf16le'),s);
assert.equal(SC.psString("it's"),"'it''s'");
(async()=>{
 if(process.platform!=='win32'){assert.deepEqual(await SC.list(),{ok:false,error:'unsupported'},'other systems: unsupported')}
 let release;const seen=[];
 SC.setBackend({list:async()=>({ok:true,devices:[{id:'fake',name:'Fake'}]}),scan:o=>{seen.push(o);return new Promise(r=>{release=()=>r({ok:true,images:[]})})}});
 assert.deepEqual(await SC.list(),{ok:true,devices:[{id:'fake',name:'Fake'}]});
 const first=SC.scan({deviceId:'fake',dpi:'300',color:'gray',source:'feeder'});
 assert.deepEqual(await SC.scan({deviceId:'fake'}),{ok:false,error:'busy'},'one scan at a time');
 release();await first;assert.deepEqual(seen[0],{deviceId:'fake',dpi:300,color:'gray',source:'feeder'});
 SC.setBackend(null);
 console.log('PASS pdf scanner: WIA list/scan scripts (quoting, resolution, colour, flatbed/feeder, JPEG/PNG, failures), -EncodedCommand, bad options refused, fake backend, one scan at a time');
})().catch(e=>{console.error(e);process.exit(1)});

// Scanned PDFs can combine colour JPX layers with JBIG2 masks. Both must decode offline.
const scanFs=require('node:fs'),scanRoot=path.join(__dirname,'../vendor/pdf/pdfjs/wasm');
for(const name of ['jbig2','openjpeg']){
 const binary=scanFs.readFileSync(path.join(scanRoot,name+'.wasm'));
 assert(globalThis.WebAssembly.validate(binary),'invalid PDF scan module: '+name);
 const decoder=path.join(scanRoot,name+'_nowasm_fallback.js');
 assert(scanFs.existsSync(decoder)&&scanFs.statSync(decoder).size>0,'missing offline scan decoder: '+name);
}
const editorSource=scanFs.readFileSync(path.join(__dirname,'../ui/pdf-editor/pdf-editor.js'),'utf8');
assert(editorSource.includes("new URL('../vendor/pdfjs/wasm/',location.href).href"));
assert(editorSource.match(/\.getDocument\(\{[^}]+/g).every(call=>call.includes('...scanDecoders')),'all PDF loaders must include scan decoders');
