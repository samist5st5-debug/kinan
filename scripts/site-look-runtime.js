'use strict';
// «مظهر الموقع» as one thing, in the whole app with real input (sendInputEvent: keys on the page's own view, clicks and
// drags on the window): one address-bar button, one shortcut, one window that grows in place, every dark option and
// every style option measured on the open page without a reload, and the one Settings section.
// Run with: npx electron scripts/site-look-runtime.js [--shots=<folder>]
const {app,BrowserWindow,webContents,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-look-'));
app.setPath('userData',path.join(temp,'profile'));
// The file windows are answered here; everything behind them is the real code.
const exportFile=path.join(temp,'styles.json');
dialog.showSaveDialog=async()=>({canceled:false,filePath:exportFile});
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[exportFile]});
// A test window that Windows considers hidden gets no frames, and a drag then arrives all at once on release.
for(const name of ['disable-renderer-backgrounding','disable-backgrounding-occluded-windows','disable-background-timer-throttling'])app.commandLine.appendSwitch(name);
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
require('../electron/main.js');
const shotsDir=(process.argv.find(a=>a.startsWith('--shots='))||'').slice(8);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(read,label,tries=100)=>{let last;for(let n=0;n<tries;n++){try{last=await read();if(last)return last}catch(e){last=e.message}await pause(60)}throw Error(label+' (last: '+JSON.stringify(last)+')')};
const lum=value=>{const m=/rgba?\(([^)]+)\)/.exec(String(value||''));if(!m)return null;const p=m[1].split(/[,/ ]+/).map(Number);
 const f=n=>{n/=255;return n<=0.03928?n/12.92:Math.pow((n+0.055)/1.055,2.4)};return 0.2126*f(p[0])+0.7152*f(p[1])+0.0722*f(p[2])};
const PAGE='<!doctype html><meta charset="utf-8"><title>look</title><body style="margin:0;background:#ffffff;color:#111111;font:16px sans-serif">'+
 '<div id="banner" style="height:120px;background:#ccddee">Banner</div><div id="text" style="width:700px"><p id="p">A paragraph of text.</p></div><div id="second" style="height:80px">second</div>'+
 // Real sites size and colour their text on the text itself, not on <body> (Wikipedia does).
 '<style>.own{font:13px/1 serif;color:#333333}h2.own{font-size:30px}</style><div><p class="own" id="own">own <span class="icon" id="icon" style="font-family:fantasy">i</span></p><h2 class="own" id="head">head</h2></div>';
setTimeout(()=>{console.log('FAIL site look: timed out');app.exit(1)},170000);
const failures=[],timings=[];
(async()=>{try{
 await app.whenReady();
 const server=http.createServer((q,s)=>{s.writeHead(200,{'content-type':'text/html'});
  s.end(q.url==='/dark'?'<!doctype html><title>dark</title><body style="background:#101010;color:#eee"><div id="banner" style="background:#223">x</div>':PAGE)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const port=server.address().port,base='http://127.0.0.1:'+port+'/';
 const shell=await until(()=>BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html')),'the shell window',200);
 shell.show();await pause(1500);shell.unmaximize();await pause(500);shell.setBounds({x:0,y:0,width:1280,height:840});
 const js=code=>shell.webContents.executeJavaScript(code,true);
 await until(()=>js('typeof browser==="object"&&!!browser&&!!window.KINAN_SITE_DARK&&typeof KinanSiteStyles==="object"'),'the bridge',200);
 await js('setLanguage("ar");setTheme("soft")');
 let page=null;
 const go=async url=>{await js('window.kinan.navigate(browser.activeId,'+JSON.stringify(url)+')');
  page=await until(()=>webContents.getAllWebContents().find(c=>c.getURL()===url&&!c.isLoading()),'the page '+url,200);await pause(900)};
 const css=(selector,prop='backgroundColor')=>page.executeJavaScript('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');return e?getComputedStyle(e)['+JSON.stringify(prop)+']:""})()');
 const rect=selector=>js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||!e.getClientRects().length)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom}})()');
 const mouse=(wc,type,x,y)=>wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,modifiers:type==='mouseMove'?['leftButtonDown']:[]});
 let released=0;
 const click=async selector=>{await js('document.querySelector('+JSON.stringify(selector)+')?.scrollIntoView({block:"nearest"})');await pause(60);
  const r=await until(()=>rect(selector),'visible: '+selector,40).catch(async e=>{if(shotsDir)fs.writeFileSync(path.join(shotsDir,'debug.png'),(await shell.webContents.capturePage()).toPNG());console.log('DEBUG',selector,await js('JSON.stringify([!!document.querySelector('+JSON.stringify(selector)+'),activeModal,current()?.url,confirmOpen()])'));throw e});
  mouse(shell.webContents,'mouseDown',r.x+r.w/2,r.y+r.h/2);await pause(30);mouse(shell.webContents,'mouseUp',r.x+r.w/2,r.y+r.h/2);released=Date.now();await pause(120)};
 const choose=async(select,value)=>{await click(select);await pause(250);await click(select+' option[value="'+value+'"]')};
 const type=async(selector,text)=>{await click(selector);await js('document.querySelector('+JSON.stringify(selector)+').select()');
  for(const ch of text)shell.webContents.sendInputEvent({type:'char',keyCode:ch});await pause(150)};
 // A real key on whichever view should have the keyboard.
 const press=async(wc,keyCode,modifiers=[])=>{wc.focus();wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers});await pause(500)};
 // Display scaling leaves lengths like 32.9928px.
 const px=async(selector,prop)=>Math.round(parseFloat(await css(selector,prop)));
 const popoverOpen=()=>js('!document.getElementById("siteDarkPopover").hidden');
 const check=async(name,run)=>{try{await run()}catch(e){failures.push(name+': '+e.message)}};
 // The time is from the last button release (or the call) until the page itself shows the change, polled meanwhile.
 const effect=async(name,act,test)=>check(name,async()=>{released=0;const called=Date.now();let seen=0,done=false;
  const watch=(async()=>{while(!done){if(released&&await Promise.resolve(test()).catch(()=>false)){seen=Date.now();return}await pause(15)}})();
  try{await act();if(!released)released=called;await until(()=>seen,'no effect on the page',50);timings.push(name+' '+Math.max(0,seen-released)+'ms')}finally{done=true;await watch}});
 const darkOn=async selector=>lum(await css(selector))<0.2,lightOn=async selector=>lum(await css(selector))>0.6;

 await go(base);
 // 2026-12-12 (Sami's Chrome-like bar): the one entry for both features is the «مظهر الموقع» row in «معلومات الموقع»;
 // its address-bar button stays as the offered state and the anchor of its handler, out of the bar.
 await check('one entry for both features, in «معلومات الموقع»',async()=>{
  const found=await js('[...document.querySelectorAll("#browserChrome button")].filter(b=>b.getClientRects().length&&[t("siteStyles"),t("siteDarkTitle")].includes(b.getAttribute("aria-label"))).map(b=>b.id)');
  assert.deepEqual(found,[]);
  assert.equal(await js('!document.getElementById("siteDarkButton").hidden'),true,'offered on the page');
  await js('openSiteInfo();1');await until(()=>js('!document.getElementById("siteInfoPopover").hidden'),'site info did not open',30);
  assert.equal(await js('document.querySelectorAll("#siteInfoPopover button.site-info-row-main[data-site-info-go=look]").length'),1,'one «مظهر الموقع» row');
  await js('closeSiteInfo();1');
  assert.equal(await js('document.getElementById("siteDarkButton").dataset.kTip===t("siteStyles")'),true)});
 await check('one command with one shortcut',async()=>{
  assert.deepEqual(await js('KINAN_SHORTCUTS.commands.filter(c=>/^site(Dark|Styles)$/.test(c.id)).map(c=>[c.id,c.defaultKey])'),[['siteStyles','Ctrl+Shift+Y']])});
 await check('the shortcut opens the window with the keyboard in the page, and closes it',async()=>{
  await press(page,'Y',['control','shift']);await until(popoverOpen,'it did not open',30);
  await press(shell.webContents,'Y',['control','shift']);await until(async()=>!await popoverOpen(),'it did not close',30)});
 await check('the shortcut works with the keyboard in the window itself',async()=>{
  await press(shell.webContents,'Y',['control','shift']);await until(popoverOpen,'it did not open',30);await press(shell.webContents,'Escape');await until(async()=>!await popoverOpen(),'Escape did not close it',30)});
 await check('the old Ctrl+Alt+G does nothing now',async()=>{await press(page,'G',['control','alt']);assert.equal(await popoverOpen(),false)});

 await press(page,'Y',['control','shift']);await until(popoverOpen,'the window opens');
 const slidersMatch=darkened=>js(`(()=>{
  const panel=document.getElementById('siteDarkPopover');
  const dark=[...panel.querySelectorAll('input[type=range][data-site-dark-slider]')];
  const text=panel.querySelectorAll('input[type=range][data-site-text-slider]');
  return dark.length===3&&['brightness','contrast','sepia'].every(name=>dark.some(r=>r.dataset.siteDarkSlider===name&&r.disabled===!${darkened}))
   &&text.length===1&&!text[0].disabled;
 })()`);
 await check('only darkening sliders are disabled with darkening off',()=>until(()=>slidersMatch(false),'three disabled dark sliders and enabled text size'));
 await effect('dark switch on',()=>click('[data-site-dark-toggle]'),()=>darkOn('body'));
 await until(()=>slidersMatch(true),'dark sliders and text size enabled').catch(e=>failures.push(e.message));
 for(const [name,to] of [['brightness',0.95],['contrast',0.05],['sepia',0.95]]){
  await check('drag '+name+' paints the page while dragging',async()=>{
   await pause(400);const before=await css('#banner')+await css('body')+await css('#p','color');
   const r=await rect('[data-site-dark-slider="'+name+'"]'),y=r.y+r.h/2,start=name==='sepia'?0.03:0.5;
   mouse(shell.webContents,'mouseDown',r.x+r.w*start,y);
   const probe=()=>js('document.querySelector("[data-site-dark-slider='+name+']").value+" "+document.querySelector("[data-site-dark-slider='+name+']").disabled');
   for(let i=1;i<=8;i++){await pause(40);mouse(shell.webContents,'mouseMove',r.x+r.w*(start+(to-start)*i/8),y)}
   const began=Date.now();
   try{await until(async()=>await css('#banner')+await css('body')+await css('#p','color')!==before,'nothing changed with the button still down',25).catch(async e=>{throw Error(e.message+' value '+await probe()+' '+JSON.stringify(await js('window.kinan.siteDarkSites()'))+' '+await css('body'))});timings.push('drag '+name+' (button still down) '+(Date.now()-began)+'ms')}
   finally{mouse(shell.webContents,'mouseUp',r.x+r.w*to,y);await pause(300)}});
 }
 await effect('dark switch off',()=>click('[data-site-dark-toggle]'),()=>lightOn('body'));
 await effect('follow the general mode button',async()=>{await choose('[data-site-dark-mode]','always');await pause(300);await click('[data-site-dark-auto]')},()=>darkOn('body'));
 await effect('general mode never',()=>choose('[data-site-dark-mode]','never'),()=>lightOn('body'));
 await effect('general mode always',()=>choose('[data-site-dark-mode]','always'),()=>darkOn('body'));
 await effect('general mode with the KINAN theme (light)',()=>choose('[data-site-dark-mode]','auto'),()=>lightOn('body'));
 await effect('KINAN theme turns dark',()=>js('setTheme("midnight")'),()=>darkOn('body'));
 await check('a darkened page stays dark when the mode changes to always',async()=>{await pause(900);await choose('[data-site-dark-mode]','always');await pause(900);assert.ok(await darkOn('body'),'it went light')});
 await choose('[data-site-dark-mode]','auto');await js('setTheme("soft")');await pause(700);

 // The window grows in place.
 await check('the editor unfolds in the same window and its head stays put',async()=>{
  const head=await rect('#siteDarkPopover .chrome-popover-heading'),box=await rect('#siteDarkPopover');
  await js('window.__moves=[];window.__watch=setInterval(()=>{const r=document.querySelector("#siteDarkPopover .chrome-popover-heading").getBoundingClientRect();__moves.push(r.x+":"+r.y+":"+document.getElementById("siteDarkPopover").hidden)},8)');
  await click('[data-site-look-more]');await until(()=>rect('#siteLookEditor [data-ss-save]'),'the editor did not appear',40);await pause(300);
  const moves=await js('clearInterval(__watch),[...new Set(__moves)]');
  assert.deepEqual(moves,[head.x+':'+head.y+':false'],'the head moved or the window blinked');
  const after=await rect('#siteDarkPopover');
  assert.equal(after.x,box.x);assert.equal(after.y,box.y);assert.equal(after.w,box.w);assert.ok(after.h>box.h,'it grew');
  assert.ok(after.bottom<=await js('innerHeight'),'it stays inside the window');
  assert.equal(await js('!!activeModal'),false,'no second dialog');
  await click('[data-site-look-more]');assert.equal(await rect('#siteLookEditor [data-ss-save]'),null,'it folds again');
  await click('[data-site-look-more]');await until(()=>rect('#siteLookEditor [data-ss-save]'),'unfolds again',40)});
 await check('a short window scrolls inside',async()=>{
  shell.setBounds({x:0,y:0,width:1280,height:520});await pause(700);
  const m=await js('(()=>{const p=document.getElementById("siteDarkPopover"),b=p.querySelector(".site-info-body");return {bottom:p.getBoundingClientRect().bottom,h:innerHeight,scroll:b.scrollHeight>b.clientHeight}})()');
  assert.ok(m.bottom<=m.h&&m.scroll,JSON.stringify([m,shell.getBounds(),shell.getContentBounds(),shell.webContents.getZoomFactor(),shell.isMaximized()]));
  shell.setBounds({x:0,y:0,width:1280,height:840});await pause(500)});

 // Every style option, one at a time, on the open page.
 const save=()=>click('#siteLookEditor [data-ss-save]');
 await check('pick an element with the mouse; what was typed comes back with the window unfolded',async()=>{
  await type('#siteLookEditor [data-ss-css]','#second{height:33px!important}');
  await click('#siteLookEditor [data-ss-pick]');await until(async()=>!await popoverOpen(),'the window closes to pick',30);await pause(500);
  const r=await page.executeJavaScript('(()=>{const r=document.getElementById("banner").getBoundingClientRect();return {x:r.x+30,y:r.y+30}})()');
  for(const kind of ['mouseMove','mouseDown','mouseUp']){page.sendInputEvent({type:kind,x:Math.round(r.x),y:Math.round(r.y),button:'left',clickCount:1});await pause(150)}
  await until(()=>js('!document.getElementById("siteDarkPopover").hidden&&document.querySelector("#siteLookEditor [data-ss-selector]")?.textContent==="#banner"'),'the selector did not come back',50);
  assert.equal(await js('document.querySelector("#siteLookEditor [data-ss-css]").value'),'#second{height:33px!important}');
  assert.equal(await js('!!activeModal'),false)});
 await effect('hide the picked element',async()=>{await click('#siteLookEditor .ss-hide');await save()},async()=>await css('#banner','display')==='none');
 await effect('advanced CSS',async()=>{},async()=>await px('#second','height')===33);
 await effect('unhide',async()=>{await click('#siteLookEditor .ss-hide');await save()},async()=>await css('#banner','display')==='block');
 await effect('font size on the picked element',async()=>{await choose('#siteLookEditor [data-ss-opt="fontSize"]','24');await save()},async()=>await css('#banner','fontSize')==='24px');
 await effect('font family',async()=>{await choose('#siteLookEditor [data-ss-opt="fontFamily"]','mono');await save()},async()=>(await css('#banner','fontFamily')).includes('Courier'));
 await effect('text colour',async()=>{await type('#siteLookEditor input[data-ss-opt="color"]','#ff0000');await save()},async()=>await css('#banner','color')==='rgb(255, 0, 0)');
 await effect('background colour',async()=>{await type('#siteLookEditor input[data-ss-opt="background"]','#00ff00');await save()},async()=>await css('#banner')==='rgb(0, 255, 0)');
 await effect('line height',async()=>{await choose('#siteLookEditor [data-ss-opt="lineHeight"]','2');await save()},async()=>await css('#banner','lineHeight')==='48px');
 await effect('width',async()=>{await choose('#siteLookEditor [data-ss-opt="maxWidth"]','560');await save()},async()=>await css('#banner','maxWidth')==='560px');
 await effect('clear a colour',async()=>{await click('#siteLookEditor [data-ss-clear="background"]');await save()},async()=>await css('#banner')==='rgb(204, 221, 238)');
 await effect('back to the whole page',async()=>{await click('#siteLookEditor [data-ss-clear-target]');await until(popoverOpen,'the window closed on a redraw',10);await save()},async()=>await css('body','maxWidth')==='560px');
 await check('whole-page text options reach text the site styles itself, and leave heading sizes and icon fonts',async()=>{
  await until(async()=>await px('#own','fontSize')===24,'size stayed '+await css('#own','fontSize'),30);
  assert.equal(await css('#own','color'),'rgb(255, 0, 0)');assert.ok((await css('#own','fontFamily')).includes('Courier'));
  assert.equal(await px('#own','lineHeight'),48);assert.equal(await px('#head','fontSize'),30);assert.equal(await css('#icon','fontFamily'),'fantasy')});
 await check('an empty target line is not written twice',async()=>assert.equal(await js('document.querySelector("#siteLookEditor [data-ss-count]").textContent'),''));
 await check('the window is still open after all that',async()=>assert.ok(await popoverOpen()));

 await check('delete from the window asks, keeps the window, and restores the page',async()=>{
  await click('#siteLookEditor [data-ss-delete]');await until(()=>js('confirmOpen()'),'no question',30);
  await click('#confirmRoot [data-kinan-confirm="yes"]');
  await until(async()=>await css('body','maxWidth')==='none'&&await px('#second','height')===80,'the page kept the rule',50);
  assert.ok(await popoverOpen(),'the window closed')});

 // Settings: one section.
 await choose('#siteLookEditor [data-ss-opt="fontSize"]','20');await save();await until(async()=>await css('body','fontSize')==='20px','saved again');
 await press(shell.webContents,'Escape');
 const openSection=async key=>{await js('window.kinan.shortcutRun("settings")');await pause(900);await js('kex.openSettings('+JSON.stringify(key)+')');await pause(900)};
 // Settings cards start folded: each one is opened with a click on its heading.
 const unfold=async()=>{for(const group of ['siteDarkTitle','siteTextSizeTitle','siteStyles','siteStylesStepsTitle']){
  const head='[data-kx-group="'+group+'"]>:first-child';
  const open=await js('(()=>{const g=document.querySelector("[data-kx-group='+group+']");return !g||[...g.children].slice(1).some(e=>e.getClientRects().length)})()');
  if(!open){await click(head);await pause(500)}}};
 await openSection('extensions');
 await check('Add-ons no longer carries a dark-mode card',async()=>assert.equal(await js('!!document.getElementById("kxSiteDarkBody")'),false));
 await openSection('siteStyles');
 await check('one section: dark mode, text size, saved looks, then numbered steps naming the shortcut',async()=>{
  await until(()=>js('!!document.querySelector("#kxSiteDarkBody [data-kx-site-dark-mode]")&&!!document.querySelector("[data-kx-ss-edit]")'),'cards',50);
  const order=await js('[...document.querySelectorAll("[data-kx-group]")].filter(e=>e.getClientRects().length).map(e=>e.dataset.kxGroup)');
  assert.deepEqual(order.slice(0,4),['siteDarkTitle','siteTextSizeTitle','siteStyles','siteStylesStepsTitle']);
  assert.equal(await js('document.querySelectorAll(".ss-steps li").length'),6);
  assert.equal(await js('document.querySelector(".ss-steps kbd").textContent'),'Ctrl+Shift+Y')});
 await check('export and import',async()=>{await unfold();
  await click('[data-kx-action="site-styles-export"]');await until(()=>fs.existsSync(exportFile),'no file',40);
  assert.ok(JSON.parse(fs.readFileSync(exportFile,'utf8')).sites['127.0.0.1']);
  await click('.ss-item [data-kx-ss-remove]');await until(()=>js('confirmOpen()'),'no question',30);await click('#confirmRoot [data-kinan-confirm="yes"]');
  await until(()=>js('!document.querySelector("[data-kx-ss-edit]")'),'not deleted',40);
  await click('[data-kx-action="site-styles-import"]');await until(()=>js('!!document.querySelector("[data-kx-ss-edit]")'),'not imported',40)});
 const cardMode=async value=>click('#kxSiteDarkBody [data-kx-site-dark-mode="'+value+'"]');
 const siteChoice=()=>js('window.kinan.siteDarkSites()');
 await check('settings card: the general mode is saved and shown',async()=>{
  for(const value of ['always','never','auto']){await cardMode(value);await until(async()=>(await siteChoice()).mode===value,'not saved '+value,30);
   await until(()=>js('document.querySelector("#kxSiteDarkBody [data-kx-site-dark-mode=\\"'+value+'\\"]").getAttribute("aria-checked")==="true"'),'not shown '+value,30)}});
 // The page open in another tab follows the card at once.
 await js('window.kinan.siteDarkSet({url:'+JSON.stringify(base)+',on:false})');await pause(300);
 await openSection('siteStyles');
 await unfold().catch(e=>failures.push(e.message));
 await effect('settings card: darken a listed site',()=>choose('[data-kx-site-dark-set]','on'),()=>darkOn('body'));
 await effect('settings card: remove the site from the list',()=>click('[data-kx-site-dark-remove]'),()=>lightOn('body'));
 await check('turning a saved look off and on from the list reaches the open page',async()=>{
  await click('.ss-item .browser-switch');await until(async()=>await css('body','fontSize')==='16px','still applied',40);
  await click('.ss-item .browser-switch');await until(async()=>await css('body','fontSize')==='20px','not applied again',40)});
 await check('the shortcut on a page that is not a website says so instead of doing nothing',async()=>{
  await press(shell.webContents,'Y',['control','shift']);await until(popoverOpen,'silent on a settings page',30);
  assert.equal(await js('document.getElementById("siteDarkPopover").textContent.includes(t("siteDarkNotSite"))'),true);
  await press(shell.webContents,'Escape')});

 // Subdomains, with *.localhost names (Chromium resolves them to this computer).
 await check('a rule with subdomains reaches a child host, and without it does not',async()=>{
  const parent='http://kinan.localhost:'+port+'/',child='http://a.kinan.localhost:'+port+'/';
  for(const [sub,size] of [[false,'16px'],[true,'28px']]){
   const out=await js('window.kinan.siteStyleSave({url:'+JSON.stringify(parent)+',options:{fontSize:28},css:"",subdomains:'+sub+'})');assert.equal(out.ok,true,JSON.stringify(out));
   await go(child+'?'+sub);await until(async()=>await css('body','fontSize')===size,'child with subdomains='+sub+' is '+await css('body','fontSize'),40)}});

 await go(base+'dark');
 await check('a site that is dark itself says so; the switch still darkens it',async()=>{
  await js('setTheme("midnight")');await pause(900);
  await press(page,'Y',['control','shift']);await until(popoverOpen,'open',30);
  assert.equal(await js('document.getElementById("siteDarkPopover").textContent.includes(t("siteDarkAlready"))'),true);
  await until(()=>slidersMatch(false),'dark site: darkening off, text size available');
  const before=await css('body');await click('[data-site-dark-toggle]');
  await until(async()=>await css('body')!==before,'an explicit choice did nothing',40);await press(shell.webContents,'Escape')});

 if(shotsDir){
  fs.mkdirSync(shotsDir,{recursive:true});
  await go(base+'?shots');
  for(const [lang,theme] of [['ar','soft'],['ar','midnight'],['en','soft'],['en','midnight']]){
   await js('window.KINAN_SITE_DARK.close();setLanguage('+JSON.stringify(lang)+');setTheme('+JSON.stringify(theme)+')');await pause(900);
   for(const open of ['folded','unfolded']){
    if(open==='folded')await js('window.KINAN_SITE_DARK.open()');else await js('window.KINAN_SITE_DARK.open({expand:true})');
    await pause(900);const r=await rect('#siteDarkPopover');
    const picture=await shell.webContents.capturePage({x:Math.max(0,Math.floor(r.x)-12),y:0,width:Math.ceil(r.w)+24,height:Math.ceil(r.bottom)+12});
    fs.writeFileSync(path.join(shotsDir,'look-'+lang+'-'+theme+'-'+open+'.png'),picture.toPNG());
   }
   await openSection('siteStyles');await unfold();await js('document.querySelector(".ss-steps").scrollIntoView({block:"end"})');await pause(500);fs.writeFileSync(path.join(shotsDir,'settings-'+lang+'-'+theme+'.png'),(await shell.webContents.capturePage()).toPNG());
   await go(base+'?'+lang+theme);
  }
 }
 server.close();
 console.log(timings.join('\n'));
 if(failures.length){console.log('FAIL site look:\n - '+failures.join('\n - '));app.exit(1);return}
 console.log('PASS site look: one button, one shortcut from the page, one window that grows without moving, every dark and style option reaches the open page with no reload, and one Settings section.');
 app.exit(0);
}catch(error){console.log(timings.join('\n'));console.log('FAIL site look:\n - '+failures.join('\n - '));console.log(error&&error.stack||error);app.exit(1)}})();
