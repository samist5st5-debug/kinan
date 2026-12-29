'use strict';
// npm run check:live — the live checks, one after another, in a real KINAN (Electron) each, and exit 1 if any fails.
// `npm run check` only verifies that these checks are registered and present (scripts/qa.js); it does not open KINAN,
// because together they take several minutes and need a display. Run this after `npm run check` (owner audit
// 2026-12-12, docs/OWNER-2026-12-12-REPORT.ar.md section 6).
// Plain Node, the same on Windows: no shell, no python, no xvfb inside. On Linux without a screen run it under a virtual
// display yourself: `xvfb-run -a npm run check:live` (ELECTRON_DISABLE_SANDBOX=1 where the sandbox is unavailable).
// Only some: `npm run check:live -- check:media-clip check:fullscreen-esc`. List them: `npm run check:live -- --list`.
// KINAN editor (owner's editor work, integrated 2026-12-12): the picture editor tool by tool (check:kinan-editor-tools,
// scripts/kinan-editor-audit-runtime.js, was the «before» audit and passes since the integration) and «Open with» a
// picture or PDF (check:editor-open-with). check:pdf-pro-tools is not here: it reads the saved PDFs with poppler
// (pdftotext, pdfinfo), which a Windows PC does not have; run it on its own where poppler is installed.
const {spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs');
const root=path.join(__dirname,'..');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
// [npm script, extra environment, label]. Each one passed on the Linux test machine on 2026-12-12 (xvfb).
const LIVE=[
 ['check:shortcuts-map'],
 ['check:address-bar-layout'],
 ['check:site-info-account-menu'],
 ['check:address-bar-sides',{KINAN_LANG:'ar'},'Arabic'],
 ['check:address-bar-sides',{KINAN_LANG:'en'},'English'],
 ['check:coupons-real-dom',{KINAN_LANG:'ar'},'Arabic'],
 ['check:coupons-real-dom',{KINAN_LANG:'en'},'English'],
 ['check:coupons-stores'],
 ['check:coupon-sources',{KINAN_LANG:'ar'},'Arabic'],
 ['check:coupon-sources',{KINAN_LANG:'en'},'English'],
 ['check:media-clip'],
 ['check:media-clip-drag'],
 ['check:media-save-stream'],
 ['check:media-clip-preview'],
 ['check:window-backing'],
 ['check:window-background'],
 ['check:popups'],
 ['check:popup-square-page',{},'100%'],
 ['check:popup-square-page',{KINAN_POPUP_DSF:'1.25'},'125%'],
 ['check:popup-square-page',{KINAN_POPUP_DSF:'1.5'},'150%'],
 ['check:page-corner-seal'],
 ['check:fullscreen-esc'],
 ['check:find-bar-language'],
 ['check:standalone'],
 ['check:kinan-editor-tools'],
 ['check:editor-open-with'],
 ['check:download-image-edit',{KINAN_LANG:'ar'},'Arabic'],
 ['check:download-image-edit',{KINAN_LANG:'en'},'English'],
 ['check:field-history-selection'],
 ['check:autofill-picker-flow'],
 ['check:autofill-picker-visual'],
 ['check:editor-resize-keys'],
 ['check:editor-modifiers'],
 ['check:pdf-modifiers'],
 ['check:toolbar-more-labels'],
 ['check:addons-registry',{KINAN_LANG:'ar'},'Arabic'],
 ['check:addons-registry',{KINAN_LANG:'en'},'English'],
 ['check:pdf-essentials'],
 ['check:toolbar-hover-no-flash'],
 ['check:settings-hover'],
 ['check:pdf-floating-bars'],
 ['check:pdf-thumbs'],
 ['check:picture-rail'],
 ['check:insert-image-view'],
 ['check:picture-controls'],
 ['check:editor-zoom-steady',{},'100%'],
 ['check:editor-zoom-steady',{KINAN_ZOOM_DSF:'1.25'},'125%'],
 ['check:editor-zoom-steady',{KINAN_ZOOM_DSF:'1.5'},'150%'],
 ['check:picture-panel-fit'],
 ['check:picture-panel-layout'],
 ['check:pdf-picture-link'],
 ['check:pdf-element-control'],
 ['check:pdf-rail-tools'],
 ['check:pdf-signature-dialog'],
 ['check:pdf-context-bar'],
 ['check:pdf-inserted-items'],
 ['check:pdf-system-fonts'],
 ['check:pdf-open-pictures'],
 ['check:pdf-colour-triggers'],
 ['check:record-strip'],
 ['check:vtabs-peek-size'],
 ['check:vtabs-site-colour'],
 ['check:pdf-text-order'],
 ['check:pdf-text-select'],
];
const PER_CHECK_MS=6*60*1000;
// "electron scripts/x.js --flag && node scripts/y.js" → steps run without a shell (Windows and Linux alike).
function steps(command){
 return command.split('&&').map(part=>part.trim().split(/\s+/)).map(([tool,...args])=>{
  if(tool==='electron')return {file:require('electron'),args}; // the Electron binary's path when required from Node
  if(tool==='node')return {file:process.execPath,args};
  throw Error('check:live runs only electron/node steps, not: '+tool);
 });
}
function runStep(step,env){
 return new Promise(resolve=>{
  const started=Date.now();
  const child=spawn(step.file,step.args,{cwd:root,env:{...process.env,...env},stdio:'inherit',windowsHide:false});
  const timer=setTimeout(()=>{console.error('check:live: time limit ('+PER_CHECK_MS/60000+' min) reached, stopping');child.kill()},PER_CHECK_MS);
  child.on('error',error=>{clearTimeout(timer);console.error('check:live: could not start '+step.file+': '+error.message);resolve({code:1,ms:Date.now()-started})});
  child.on('exit',(code,signal)=>{clearTimeout(timer);resolve({code:code===null?1:code,signal,ms:Date.now()-started})});
 });
}
async function main(){
 const wanted=process.argv.slice(2).filter(a=>!a.startsWith('--'));
 if(process.argv.includes('--list')){for(const [name,,label] of LIVE)console.log(name+(label?' ('+label+')':''));return}
 const unknown=wanted.filter(w=>!LIVE.some(([name])=>name===w));
 if(unknown.length){console.error('check:live: not a live check here: '+unknown.join(', '));process.exitCode=2;return}
 const list=wanted.length?LIVE.filter(([name])=>wanted.includes(name)):LIVE;
 const results=[];
 for(const [name,env={},label] of list){
  const title=name+(label?' ('+label+')':'');
  const command=pkg.scripts[name];
  if(!command){results.push([title,false,0,'not in package.json']);continue}
  console.log('\n=== check:live: '+title+' — '+command+'\n');
  let ok=true,ms=0,why='';
  for(const step of steps(command)){const r=await runStep(step,env);ms+=r.ms;if(r.code!==0){ok=false;why='exit '+r.code+(r.signal?' '+r.signal:'');break}}
  results.push([title,ok,ms,why]);
 }
 console.log('\n=== check:live summary');
 for(const [title,ok,ms,why] of results)console.log((ok?'PASS ':'FAIL ')+title+'  '+Math.round(ms/1000)+' s'+(why?'  ('+why+')':''));
 const failed=results.filter(r=>!r[1]).length;
 console.log(failed?'check:live: '+failed+' of '+results.length+' failed':'check:live: all '+results.length+' passed');
 process.exitCode=failed?1:0;
}
module.exports={LIVE,steps};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1});
