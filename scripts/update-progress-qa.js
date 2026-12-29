'use strict';
// Update download card (hark/update-progress): when the user starts the download (Settings > System), a floating card
// in the corner (not a modal: browsing goes on) shows a progress ring with the percent, the version change and
// "{done} of {total}" in megabytes, with close (continue in the background) and "Cancel download"; when it is ready
// it offers "Install update" / "Later". Settings keeps a
// one-line status with "Show progress". Runs the real markup from ui/app-boot.js and ui/kinan-experience.js with stub
// helpers, in Arabic and English. Theme variables only; no motion under reduced motion; high contrast draws the track.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n'); // either line ending
const kx=read('ui/kinan-experience.js'),boot=read('ui/app-boot.js'),{translations}=require(path.join(root,'ui','i18n.js'));
function block(src,start){
 const at=src.indexOf(start);assert(at>=0,'missing '+start);
 let depth=0,i=src.indexOf('{',at);for(;i<src.length;i++){if(src[i]==='{')depth++;else if(src[i]==='}'&&--depth===0)break}
 return src.slice(at,i+1);
}
const line=(src,m)=>{const l=src.split('\n').find(x=>x.includes(m));assert(l,m);return l.trim()};
const KEYS=['kxUpdateDialogTitle','kxUpdateDialogDownloading','kxUpdateDialogVerify','kxUpdateDialogReady','kxUpdateDialogReadyNote','kxUpdateDialogBackground','kxUpdateShowProgress','kxUpdateProgress'];
const feed={phase:'downloading',progress:42,current:'0.9.160',canCheck:false,auto:true,available:{version:'0.9.161',size:98041856,notes:''}};
for(const lang of ['ar','en']){
 const dict=translations[lang],t=k=>{assert(k in dict,lang+': missing key '+k);return dict[k]};
 for(const k of KEYS){t(k);if(lang==='ar')assert(!/[A-Za-z]/.test(dict[k].replace(/\{[^{}]+\}/g,'')),'no Latin letters in Arabic '+k)}
 const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const box={t,esc,tr:k=>esc(t(k)),note:k=>'<p class="kx-note">'+esc(t(k))+'</p>',toggle:()=>'',feedErrorKey:()=>'kxUpdateError',
  KinanIcons:{svg:n=>'<svg data-icon="'+n+'"></svg>'},locale:lang};
 vm.createContext(box);
 // Settings: a one-line status with the percent and "Show progress"; no bar drawn in the card any more.
 vm.runInContext(line(kx,'const unit=(key,n)=>')+'\n'+line(kx,'const feedSize=')+'\n'+(kx.includes('function feedProgress(')?block(kx,'function feedProgress(')+'\n':'')+block(kx,'function feedMarkup(feed)')+';this.feedMarkup=feedMarkup;this.unit=unit;',box);
 const card=box.feedMarkup(feed);
 assert(!card.includes('role="progressbar"'),lang+': the settings card shows no progress bar of its own');
 assert(card.includes('data-kx-action="update-feed-show"')&&card.includes(esc(t('kxUpdateShowProgress'))),lang+': the card offers Show progress');
 assert(/role="status">[^<]*42%/.test(card),lang+': the card status carries the percent');
 // The card.
 vm.runInContext(block(boot,'function updateDialogMarkup(state)')+';this.updateDialogMarkup=updateDialogMarkup;',box);
 const dl=box.updateDialogMarkup(feed);
 assert(dl.includes(esc(t('kxUpdateDialogTitle'))),lang+': card title');
 assert(/dir="ltr"[^>]*>0\.9\.160.*0\.9\.161/.test(dl),lang+': from and to versions, left to right');
 const ring=/class="kx-upd-ring" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="42" aria-label="([^"]+)" style="--p:42"/.exec(dl);
 assert(ring&&ring[1].includes('0.9.161'),lang+': a named progress ring with its value');
 assert(/<circle[^>]*class="kx-upd-ring-fill"[^>]*pathLength="100"/.test(dl),lang+': the ring is drawn on a 100-unit path');
 assert(/>42<small>%<\/small></.test(dl),lang+': the percent inside the ring');
 const done=box.unit('unitMB','39.3'),total=box.unit('unitMB','93.5');
 assert(dl.includes(esc(t('kxUpdateProgress')).replace(/\{[^{}]+\}/,done).replace(/\{[^{}]+\}/,total)),lang+': done of total');
 assert(/data-update-dialog="background"[^>]*aria-label="/.test(dl)&&dl.includes('data-update-dialog="cancel"'),lang+': close (background) and cancel');
 const ready=box.updateDialogMarkup({...feed,phase:'ready',progress:99,canInstall:true});
 assert(ready.includes(esc(t('kxUpdateDialogReady').replace(/\{[^{}]+\}/,'0.9.161')))&&ready.includes('data-update-dialog="install"')&&ready.includes('data-update-dialog="later"'),lang+': ready offers install and later');
 assert(!ready.includes('role="progressbar"'),lang+': no ring value once ready');
}
// Opening: the Settings download button and Show progress open the dialog; states redraw it in place.
const action=kx.slice(kx.indexOf("if(name==='update-feed-download')"),kx.indexOf('\n',kx.indexOf("if(name==='update-feed-download')")));
assert(/openUpdateDialog/.test(action),'starting the download from Settings opens the dialog');
assert(/if\(name==='update-feed-show'\)[^\n]*openUpdateDialog/.test(kx),'Show progress opens the dialog');
assert(/function syncUpdateToolbar\(state\)\{[\s\S]{0,600}refreshUpdateDialog\(state\)/.test(boot),'each state redraws an open card');
const open=block(boot,'function openUpdateDialog(auto=false)');
assert(!open.includes('showDialog')&&open.includes("'updateCard'"),'the card is its own floating element, not a modal');
// It is seen: it opens by itself when a download starts (the automatic one too), once per version; it raises the shell
// above the website (or it is drawn under the page); and, since a raised shell takes the page's clicks, it leaves by
// itself after a while or on a press outside it. The download goes on.
const appJs=read('ui/app.js'),sync=block(boot,'function syncUpdateToolbar(state)');
assert(/state\?\.phase==='downloading'[\s\S]*?openUpdateDialog\(true\)/.test(sync)&&/!==updateCardAutoVersion/.test(sync),'a download that starts opens the card, once per version');
assert(block(appJs,'function hasOpenOverlay()').includes("'updateCard'"),'an open card raises the shell above the page');
assert(block(appJs,'function passiveOverlayOnly()').includes("$('updateCard')?.hidden===false"),'without taking the keyboard from the page');
assert(open.includes('overlay()')&&block(boot,'function closeUpdateCard()').includes('overlay()'),'opening and closing sync the layers');
assert(/updateCardTimer=setTimeout\(closeUpdateCard,12000\)/.test(open),'the card that opened by itself leaves by itself');
assert(/addEventListener\('pointerdown',e=>\{if\(!e\.target\.closest\?\.\('#updateCard'\)\)closeUpdateCard\(\)\}/.test(boot),'a press outside closes it');
// Styles: own file, before the design files (design-v2-qa), copied into the web preview; theme variables only.
const html=read('ui/index.html'),css=read('ui/update-dialog.css');
assert(html.indexOf('href="update-dialog.css"')>0&&html.indexOf('href="update-dialog.css"')<html.indexOf('href="design-v2.css"'),'update-dialog.css loads before design-v2.css');
assert(read('scripts/build-web-preview.js').includes("'update-dialog.css'"),'the web preview copies update-dialog.css');
for(const l of css.split(/\r?\n/))assert(!/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(l.replace(/\/\*.*?\*\//g,'')),'theme variables only: '+l);
assert(/prefers-reduced-motion[\s\S]*kx-upd-ring-fill[\s\S]*transition:none/.test(css),'no motion under reduced motion');
assert(/kx-high-contrast[^\n]*kx-upd-ring/.test(css),'high contrast draws the ring');
assert(/#updateCard\{[^}]*position:fixed[^}]*inset-inline-end/.test(css),'the card floats at the end corner');
assert(!read('ui/zen-sheet.css').includes('kinan-update'),'no dialog exception is needed any more');
console.log('PASS update card: the download shows a floating corner card with a named ring, the percent, versions and done of total, close/cancel, then install/later; Settings keeps one line with Show progress; Arabic and English; theme variables only.');
// The card's "Install update" is the user's yes: the main process installs without a second question. The toolbar
// button and Settings keep the confirmation. Fake service and installer; nothing is launched.
(async()=>{
 const {registerUpdateFeedIpc}=require('../electron/update-feed-ipc.js');
 const {EventEmitter}=require('node:events');
 const make=()=>{
  const handlers={},asked=[],launches=[];
  const candidate=Object.freeze({file:'C:\\updates\\setup.exe',version:'0.9.161'});
  const service={state:()=>({phase:'ready',available:{version:'0.9.161'},canInstall:true}),check:async()=>service.state(),download:async()=>service.state(),cancel:()=>service.state(),verifiedInstaller:async()=>candidate};
  registerUpdateFeedIpc({handle:(n,f)=>{handlers[n]=f},app:{on(){},removeListener(){},quit(){}},profiles:new Map(),nativeText:k=>k+' {v}',
   dialog:{showMessageBox:async(_w,o)=>{asked.push(o);return {response:0}}},updateServiceFactory:()=>service,autoCheck:false,getAutoUpdate:()=>true,
   execPath:'C:\\Program Files\\KINAN Browser\\KINAN Browser.exe',env:{ProgramFiles:'C:\\Program Files'},
   execFileImpl:(file,args)=>{launches.push(args);const child=new EventEmitter();queueMicrotask(()=>child.emit('spawn'));return child},setTimeoutImpl:()=>({unref(){}})});
  return {handlers,asked,launches};
 };
 const win={win:{isDestroyed:()=>false}};
 const card=make();
 assert.equal((await card.handlers['update-feed-install'](win,{userInitiated:true,confirmed:true})).ok,true);
 assert.equal(card.asked.length,0,'the card install asks no second question');
 assert.equal(card.launches.length,1,'the card install starts the verified installer');
 const plain=make();
 await plain.handlers['update-feed-install'](win,{userInitiated:true});
 assert.equal(plain.asked.length,1,'the toolbar and Settings still confirm');
 const forged=make();
 assert.equal((await forged.handlers['update-feed-install'](win,{confirmed:true})).ok,false,'confirmed alone is not a user request');
 assert.equal(forged.launches.length,0);
 assert(/data-update-dialog="install"/.test(boot)&&/updateFeedInstall\(\{userInitiated:true,confirmed:true\}\)/.test(block(boot,"document.addEventListener('click',e=>{\n const b=e.target.closest?.('[data-update-dialog]')")),'the card sends its yes with the install');
 console.log('PASS update card install: one question only (the card), toolbar and Settings still confirm, confirmed alone is refused.');
})().catch(e=>{console.error('UPDATE CARD INSTALL QA FAILED:',e);process.exitCode=1});
