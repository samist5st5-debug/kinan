'use strict';
// Addresses for other programs, as Chrome does it (hark/app-links): any scheme a program on the computer registered gets
// "Open <program>?" (no allow-list any more); a scheme no program registered opens nothing and says nothing; a hard block
// list (Chrome's blocked schemes, dangerous and ms-* schemes, Office/Steam commands) is refused silently and never asked.
// Background tabs and untouched third-party frames refused; one question per tab; Cancel quiets the site for 30 s;
// "Always allow" is kept per site and scheme and honoured only after a click.
const assert=require('node:assert/strict'),Module=require('node:module'),fs=require('node:fs'),path=require('node:path');
const load=Module._load;Module._load=(name,...rest)=>name==='electron'?{shell:{openExternal:async()=>{throw Error('real shell used')}}}:load(name,...rest);
const E=require('../electron/external-links.js');Module._load=load;
const {createExternalLinks,externalLink,classify,notWeb}=E;
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 // An encoded command is still a command, and no space or quote reaches the handler's command line raw.
 for(const bad of ['ms-word:ofe%7Cu%7Chttps://evil.test/a.docm','ms-excel:ofv%7cu%7chttps://evil.test/a.xlsx','steam://%72un/1'])assert.equal(classify(bad).kind,'blocked','encoded command refused: '+bad);
 assert.ok(!/[ "]/.test(externalLink('zoommtg:x" --probe "y').href),'spaces and quotes are encoded');
 // What counts as another program's address.
 assert.deepEqual(externalLink('zoommtg://zoom.us/join?confno=1'),{href:'zoommtg://zoom.us/join?confno=1',scheme:'zoommtg'});
 for(const ok of ['teamviewer10://control?device=1','tvjoinv8://meeting?id=1','claude://claude.ai/login?code=1','figma://file/abc','notion://www.notion.so/x','discord://discord.com/channels/1','teamviewer8://control?device=1','tvsignin://x','zoommtg://zoom.us/join?confno=1','zoomus://zoom.us/join','msteams:/l/meetup-join/x','mailto:a@b.c','tel:+966','slack://open',
  'spotify:track:1','steam://store/10','ms-word:','ms-excel:','ms-powerpoint:','whatsapp://send?phone=1','tg://resolve?domain=x',
  // no allow-list: any other scheme is a candidate (asked only if a program registered it)
  'myapp://open?x=1','tvoneweblogin://x','vscode://file/x','kinantest://x','unknown-app://x'])
  assert(externalLink(ok),'external app address: '+ok);
 for(const web of ['https://example.com','http://x.test/','about:blank','blob:https://a.test/1','data:text/plain,x','javascript:alert(1)','file:///C:/x.exe']){
  assert.equal(classify(web).kind,'web','left to the tab: '+web);assert.equal(notWeb(web),false);
 }
 for(const bad of ['ms-settings:privacy','ms-msdt:/id PCWDiagnostic','search-ms:query=x','search:query=calc','ms-officecmd:{}','shell:startup','res://x','mk:@MSITStore:x','its:x','ms-its:x','hcp://x',
  'ms-cxh://x','ms-cxh-full://x','ms-appinstaller:?source=http://evil.test/a.msix','steam://run/1','vbscript:msgbox(1)','ms-word:ofe|u|https://evil.test/a.docx','ms-excel:ofv|u|http://evil.test/a.xlsx',
  'ms-powerpoint:nft|u|http://evil.test/a','zoommtg://x\nInjected','teamviewer8://'+'a'.repeat(2100),
  // every other ms-* scheme, Steam commands
  'ms-windows-store://pdp/?ProductId=1','ms-photos:','ms-calculator:','ms-officeapp:x','steam://rungameid/10','steam://install/10','steam:run/10',
  // Chrome's blocked schemes (those that are not web documents here)
  'afp://x/y','disk:x','disks:x','ie.http://x','ms-help://x','nntp://news.example/x','vnd.ms.radio:x','res://x','shell:x','hcp://x','vbscript:x']){
  assert.equal(classify(bad).kind,'blocked','refused: '+bad.slice(0,40));assert.equal(classify(bad).unlisted,undefined,'no allow-list escape: '+bad.slice(0,40));assert.equal(notWeb(bad),true,'stopped in the tab: '+bad.slice(0,40));assert.equal(externalLink(bad),null);
 }
 assert.equal(classify('').kind,'invalid');assert.equal(classify('not a url').kind,'invalid');

 let clock=100000,answer={response:1,checkboxChecked:false};const asked=[],opened=[],saved={};
 const dialog={showMessageBox:async(_win,o)=>{asked.push(o);return answer}};
 const apps={teamviewer8:'TeamViewer.exe',slack:'Slack',zoommtg:'Zoom'};
 const links=createExternalLinks({dialog,nativeText:k=>({externalAppTitle:'Open {app}?',externalAppOpen:'Open {app}',externalAppDetail:'{site} wants to open this application.',externalAppAlways:'Always allow {site} to open links of this type in {app}',externalAppMissingTitle:'App not installed',externalAppMissingDetail:'{site} wants to open a ({scheme}) link, but no app on this computer can open it.',cancel:'Cancel',close:'Close'})[k]||k,
  appNameFor:href=>apps[new URL(href).protocol.slice(0,-1)]||'',openExternal:async href=>{opened.push(href)},now:()=>clock,
  permissionFor:(origin,key)=>saved[origin]?.[key],savePermission:(origin,key)=>{(saved[origin]||(saved[origin]={}))[key]='allow'}});
 const win={isDestroyed:()=>false};
 const tab=()=>({id:1,controlClickAt:0});
 const P=(t,extra={})=>({win,activeId:t.id,...extra});
 const src='https://www.teamviewer.com/en/login/done';
 // 1. A redirect after sign-in (no click): asked, named after the program and the site; Open hands it over.
 let t=tab();
 assert.equal(links.request(P(t),t,'https://www.teamviewer.com/x',src),false,'web addresses are left to the tab');
 assert.equal(links.request(P(t),t,'teamviewer8://control?device=1',src),true);await tick();
 assert.equal(asked.length,1,'asked without a click');assert.equal(asked[0].message,'Open TeamViewer?','the program name, without .exe');
 assert.match(asked[0].detail,/www\.teamviewer\.com wants to open/);assert.equal(asked[0].cancelId,0);assert.match(asked[0].checkboxLabel,/Always allow www\.teamviewer\.com/);
 assert.deepEqual(opened,['teamviewer8://control?device=1']);
 // 2. One question at a time per tab.
 clock+=5000;answer={response:0};
 let release;const slow={showMessageBox:()=>new Promise(r=>{release=r})};
 const slowLinks=createExternalLinks({dialog:slow,nativeText:k=>k,appNameFor:()=>'App',openExternal:async h=>opened.push(h),now:()=>clock});
 const t2=tab();slowLinks.request(P(t2),t2,'slack://a',src);assert.equal(slowLinks.request(P(t2),t2,'slack://b',src),true);release({response:0});await tick();await tick();
 // 3. Cancel quiets the same site in that tab for 30 seconds, not another site, and not after.
 t=tab();asked.length=0;
 links.request(P(t),t,'slack://x',src);await tick();await tick();assert.equal(asked.length,1);
 clock+=2000;links.request(P(t),t,'slack://x',src);await tick();assert.equal(asked.length,1,'quiet after cancel');
 links.request(P(t),t,'slack://x','https://other.example/');await tick();await tick();assert.equal(asked.length,2,'another site still asks');
 clock+=31000;links.request(P(t),t,'slack://x',src);await tick();await tick();assert.equal(asked.length,3,'asked again after 30 s');
 // a fresh click asks again after Cancel (only a script or redirect without a click stays quiet)
 answer={response:0};t=tab();asked.length=0;links.request(P(t),t,'slack://x',src);await tick();await tick();assert.equal(asked.length,1);
 clock+=2000;t.controlClickAt=clock;links.request(P(t),t,'slack://x',src);await tick();await tick();assert.equal(asked.length,2,'a fresh click asks again after Cancel');
 // 4. Always allow: saved per site and scheme, then opened without a question; never in a private window.
 answer={response:1,checkboxChecked:true};clock+=40000;t=tab();opened.length=0;
 links.request(P(t),t,'zoommtg://zoom.us/join?confno=1',src);await tick();await tick();
 assert.deepEqual(saved,{'https://www.teamviewer.com':{'external:zoommtg':'allow'}});assert.equal(opened.length,1);
 clock+=2000;asked.length=0;t.controlClickAt=clock;links.request(P(t),t,'zoommtg://zoom.us/join?confno=2',src);await tick();await tick();
 assert.equal(asked.length,0,'always allowed: no question on a click');assert.equal(opened.length,2);
 // ...but a script with no click is still asked (it was silent and unlimited before)
 clock+=2000;answer={response:1,checkboxChecked:false};links.request(P(t),t,'zoommtg://zoom.us/join?confno=3',src);await tick();await tick();
 assert.equal(asked.length,1,'always allowed, no click: asked');asked.length=0;
 clock+=2000;links.request(P(t),t,'teamviewer8://y',src);await tick();await tick();assert.equal(asked.length,1,'another scheme still asks');
 clock+=2000;const tp=tab();asked.length=0;links.request(P(tp,{private:true}),tp,'zoommtg://z',src);await tick();await tick();
 assert.equal(asked.length,1,'a private window does not use saved choices');assert.equal(asked[0].checkboxLabel,undefined,'nor offers to save one');
 // 5. Refused quietly: no program registered, a background tab, an iframe nobody clicked, a window.open without a click.
 answer={response:1};asked.length=0;clock+=5000;
 // a scheme with no program registered: nothing opens and nothing is shown (Chrome), with or without a click
 t=tab();opened.length=0;assert.equal(links.request(P(t),t,'spotify:track:1',src),true);await tick();await tick();
 assert.equal(asked.length,0,'no program: silent');assert.equal(opened.length,0,'nothing opened');
 t=tab();t.controlClickAt=clock;links.request(P(t),t,'nosuchapp://x',src);await tick();await tick();assert.equal(asked.length,0,'no program, clicked: silent');assert.equal(opened.length,0);
 t=tab();assert.equal(links.request({win,activeId:99},t,'slack://bg',src),true,'background tab');
 t=tab();assert.equal(links.request(P(t),t,'slack://frame','https://site.example/',{isMainFrame:false,frameUrl:'https://ads.example/f'}),true,'third-party frame, no click');
 t=tab();assert.equal(links.request(P(t),t,'slack://win',src,{requireClick:true}),true,'window.open without a click');
 for(const bad of ['ms-settings:privacy','steam://run/1','search-ms:query=x']){t=tab();t.controlClickAt=clock;links.request(P(t),t,bad,src)}
 await tick();await tick();assert.equal(asked.length,0,'none of these asked');
 // 6. ...but a frame the person just clicked in may ask, naming the frame's site.
 t=tab();t.controlClickAt=clock-100;t.controlClick={frame:'https://meet.example',top:false,kind:'control'};
 links.request(P(t),t,'slack://frame-click','https://site.example/',{isMainFrame:false,frameUrl:'https://meet.example/room'});await tick();await tick();
 assert.equal(asked.length,1);assert.match(asked[0].detail,/meet\.example/);
 // a click elsewhere (on the page itself) does not let a frame ask
 clock+=5000;t=tab();t.controlClickAt=clock-100;t.controlClick={frame:'https://site.example',top:true,kind:'control'};
 links.request(P(t),t,'slack://frame2','https://site.example/',{isMainFrame:false,frameUrl:'https://ads.example/x'});await tick();assert.equal(asked.length,1);
 // the test hook is off unless both variables are set
 assert.equal(E.systemAppName({getApplicationNameForProtocol:()=>'Real'})('slack://x'),'Real');

 // Wiring: navigations, windows, redirects/iframes (Electron's openExternal permission) all reach the same question.
 const read=f=>fs.readFileSync(path.join(__dirname,'..','electron',f),'utf8');
 const tabs=read('tabs-controller.js'),main=read('main.js'),dl=read('downloads-controller.js');
 assert(tabs.includes('if(isMainFrame&&!_sameDocument&&!notWeb(_url))'),'did-start-navigation keeps the click for the question (it fires before will-navigate)');
 assert(tabs.includes('if(notWeb(dest)){event.preventDefault();externalLinks.request(p,t,dest,sourceURL);return}'),'will-navigate asks');
 assert(/if\(notWeb\(popup\)\)\{\s*(?:try\{)?externalLinks\.request\(p,t,popup,sourceURL,\{requireClick:true/.test(tabs),'window.open asks, only after a click');
 assert(dl.includes("if(permission==='openExternal'){try{onOpenExternal?.(wc,details)}catch{}callback(false);return}"),'Electron never opens it itself');
 assert(main.includes('onOpenExternal:externalFromPermission')&&main.includes("isMainFrame:!fromFrame&&details.isMainFrame!==false"),'redirects and iframes ask through the permission');
 assert(main.includes("[key]:'allow'")&&main.includes('sitePermissionTimes[origin]'),'"Always allow" is a site permission with its time (cleared with them)');
 const perms=read('history-permissions-ipc.js');assert(perms.includes('/^external:[a-z][a-z0-9+.-]{0,63}$/'),'listed in Settings > Site permissions');
 // Chrome's principle (hark/app-links): no allow-list. An unlisted scheme a program registered is asked about.
 assert.equal(E.ALLOWED,undefined,'no allow-list exported');assert.equal(E.isListedProgram,undefined,'no program list exported');
 {const qs=[],opens=[],kept={};let now3=900000,reply={response:1,checkboxChecked:true};
  const reg={myapp:'MyApp.exe',tvoneweblogin:'TeamViewer 15.exe',shell:'Explorer',vbscript:'Windows Script Host','search-ms':'Explorer','ms-settings':'SystemSettings',
   'ms-word':'Word','ms-excel':'Excel',steam:'Steam',javascript:'Nope',afp:'Finder',nntp:'News'};
  const nt=k=>({externalAppTitle:'Open {app}?',externalAppOpen:'Open {app}',externalAppDetail:'{site} wants to open this application.',
   externalAppAlways:'Always allow {site} to open links of this type in the associated app',close:'Close',cancel:'Cancel'})[k]||k;
  const pl=createExternalLinks({dialog:{showMessageBox:async(_w,o)=>{qs.push(o);return reply}},nativeText:nt,
   appNameFor:href=>reg[String(href).split(':')[0]]||'',openExternal:async h=>{opens.push(h)},now:()=>now3,
   permissionFor:(o,k)=>kept[o]?.[k],savePermission:(o,k)=>{(kept[o]||(kept[o]={}))[k]='allow'}});
  const pt=()=>({id:3,controlClickAt:0}),site2='https://dev.example/page',V={win,activeId:3};
  // asked from the top frame of the visible tab, no click needed for the question
  assert.equal(pl.request(V,pt(),'myapp://open?x=1',site2),true);await tick();await tick();
  assert.equal(qs.length,1,'unlisted registered scheme: asked, not blocked');assert.equal(qs[0].type,'question');assert.equal(qs[0].message,'Open MyApp?');
  assert.match(qs[0].detail,/dev\.example wants to open/);assert.equal(qs[0].checkboxLabel,'Always allow dev.example to open links of this type in the associated app');
  assert.deepEqual(opens,['myapp://open?x=1']);assert.deepEqual(kept,{'https://dev.example':{'external:myapp':'allow'}},'Always allow saved per origin and scheme');
  // Always allow reused after a click (no question), but a script alone is asked again
  now3+=5000;qs.length=0;let ct=pt();ct.controlClickAt=now3;pl.request(V,ct,'myapp://open?x=2',site2);await tick();await tick();
  assert.equal(qs.length,0,'always allowed + click: no question');assert.deepEqual(opens,['myapp://open?x=1','myapp://open?x=2']);
  now3+=5000;reply={response:0};pl.request(V,pt(),'myapp://open?x=3',site2);await tick();await tick();assert.equal(qs.length,1,'always allowed, no click: asked');
  // TeamViewer's newer scheme: asked as any other registered scheme
  now3+=40000;qs.length=0;pl.request(V,pt(),'tvoneweblogin://x',site2);await tick();await tick();assert.equal(qs[0].message,'Open TeamViewer?');
  // unregistered: nothing, silently
  now3+=40000;qs.length=0;opens.length=0;ct=pt();ct.controlClickAt=now3;assert.equal(pl.request(V,ct,'nosuchapp://x',site2),true);await tick();await tick();
  assert.equal(qs.length,0,'unregistered: no dialog');assert.equal(opens.length,0,'unregistered: nothing opened');
  // hard block list: never asked even when registered and clicked
  for(const bad of ['shell:startup','vbscript:msgbox(1)','search-ms:query=x','ms-settings:privacy','afp://x/y','nntp://n/x','ms-word:ofe|u|https://evil.test/a.docx',
   'ms-excel:ofv|u|http://evil.test/a.xlsx','steam://run/10','steam://install/10','myapp://'+'a'.repeat(2100),'myapp://x\ny']){
   now3+=40000;ct=pt();ct.controlClickAt=now3;assert.equal(pl.request(V,ct,bad,site2),true,'stopped: '+bad.slice(0,30));}
  await tick();await tick();assert.equal(qs.length,0,'blocked schemes and commands never asked');assert.equal(opens.length,0,'nor opened');
  // javascript: is a web document, left to the tab
  ct=pt();ct.controlClickAt=now3;assert.equal(pl.request(V,ct,'javascript:alert(1)',site2),false,'javascript: handled as web');
  // background tab refused, no question
  now3+=40000;ct=pt();assert.equal(pl.request({win,activeId:99},ct,'myapp://bg',site2),true);await tick();await tick();assert.equal(qs.length,0,'background tab refused');
  // the old "not on the list" refusal is gone
  const srcText=read('external-links.js');assert(!/externalAppBlocked|externalAppMissing|ALLOWED|PROGRAMS/.test(srcText),'no allow-list or refusal notice left');
  const I18=require('../ui/i18n.js');assert.match(I18.translations.en.externalAppAlways,/in the associated app$/);
  assert(!/[A-Za-z]/.test(I18.translations.ar.externalAppAlways.replace(/\{[^}]*\}/g,'')),'Arabic without Latin letters');}
 {
  const href='ms-windows-store://pdp/?ProductId=9WZDNCRFHVJL';
  assert.equal(classify(href).kind,'external','a canonical Store product detail link is supported');
  const source='https://apps.microsoft.com', asks=[], launches=[];
  const links=createExternalLinks({dialog:{showMessageBox:async(_win,o)=>{asks.push(o);return {response:1,checkboxChecked:true}}},nativeText:k=>k,
    appNameFor:()=> 'Microsoft Store',openExternal:async url=>launches.push(url),permissionFor:()=> 'allow',
    savePermission:()=>assert.fail('Store permission is never persisted'),now:()=>1000});
  const p={win:{isDestroyed:()=>false},activeId:1};
  const tab={id:1,controlClickAt:900,controlClick:{top:true,frame:source}};
  links.request(p,tab,href,source);
  await tick();
  assert.equal(asks.length,1,'Store asks even when a general permission exists');
  assert.equal(asks[0].checkboxLabel,undefined,'Store consent is for this launch only');
  assert.deepEqual(launches,[href]);
  const reported=[];const other='https://example.test';
  const boundary=createExternalLinks({
   dialog:{showMessageBox:async()=>assert.fail('an unsupported source never shows confirmation')},nativeText:k=>k,
   appNameFor:()=> 'Microsoft Store',openExternal:()=>assert.fail('an unsupported source never opens the Store'),
   onRefused:(reason,_scheme,context)=>{if(context.storeClick)reported.push(reason)},now:()=>1000
  });
  boundary.request(p,{id:1},href,other);
  assert.deepEqual(reported,[],'no notice for an unsolicited external request');
  boundary.request(p,{id:1,controlClickAt:900,controlClick:{top:true,frame:other,kind:'control'}},href,other);
  assert.deepEqual(reported,['origin-not-supported'],'a deliberately clicked Store product link gets a bounded refusal notice');
 }
 // A confirmed, ordinary Store link can still fail at the OS boundary.
 {
  const target='ms-windows-store://pdp/?ProductId=9WZDNCRFHVJL',source='https://apps.microsoft.com';
  const notices=[],p={win:{isDestroyed:()=>false},activeId:1};let now=1000,launches=0;
  const links=createExternalLinks({
   dialog:{showMessageBox:async()=>({response:1})},nativeText:k=>k,appNameFor:()=> 'Microsoft Store',
   openExternal:async()=>{launches++;throw Error('handler unavailable')},
   onRefused:(reason,scheme,context)=>{if(context.storeClick)notices.push([reason,scheme])},now:()=>now
  });
  const request=()=>links.request(p,{id:++p.activeId,controlClickAt:now-100,controlClick:{top:true,frame:source,kind:'control'}},target,source);
  request();await tick();await tick();
  assert.deepEqual(notices,[['launch-failed','ms-windows-store']],'notify for an authorized handoff that fails');
  request();await tick();await tick();
  assert.equal(launches,2,'genuine subsequent confirmation is still handled');
  assert.equal(notices.length,1,'notice delivery is rate-limited across tabs in the same window');
 }
 {
  const value='ms-windows-store://pdp/?productid=9NM0JDC2R1PC&cid=x-conv-eu-light',url='https://glasslineapp.com/#features';
  async function run({cancel=false,reload=false,retry=false,modalFocus=false,cta=value,source=url,id='9NM0JDC2R1PC'}={}){
   const asks=[],navigations=[];
   const {EventEmitter}=require('node:events');let focused=true;
   const wc=Object.assign(new EventEmitter(),{mainFrame:{url:source},getURL:()=>source,isDestroyed:()=>false});
   const tab={id:1,view:{webContents:wc},readerDocument:1,controlClickAt:900,controlClick:{top:true,kind:'control',frame:new URL(source).origin}};
   const p={win:{isDestroyed:()=>false,isFocused:()=>focused},tabs:[tab],activeId:1};
   const links=createExternalLinks({dialog:{showMessageBox:async(_win,o)=>{asks.push(o);if(reload)wc.emit('did-start-navigation',{},url,false,true);
    if(retry)wc.emit('did-start-navigation',{},value,false,true);if(modalFocus)focused=false;return {response:cancel?0:1}}},
    openStoreProductPage:(owner,source,href)=>{assert.equal(owner,p);assert.equal(source,tab);navigations.push(href)},
    nativeText:k=>k==='externalStoreProductDetail'?'Requested by {site}':k,appNameFor:()=>assert.fail('Third party does not inspect native handlers'),openExternal:()=>assert.fail('Glassline does not launch the native Store'),
    permissionFor:()=>assert.fail('Glassline does not read saved permissions'),savePermission:()=>assert.fail('Glassline does not persist consent'),now:()=>1000});
   assert.equal(links.request(p,tab,cta,source),true);
   await tick();
   assert.equal(asks.length,1);
   assert.equal(asks[0].detail,'Requested by '+new URL(source).hostname);
   assert.equal(wc.listenerCount('did-start-navigation')+wc.listenerCount('did-navigate'),0);
   assert.deepEqual(navigations,cancel||reload?[]:['https://apps.microsoft.com/detail/'+id]);
  }
  await run();await run({cancel:true});await run({reload:true});await run({retry:true,modalFocus:true});
  await run({source:'https://vendor-one.test/product',cta:'ms-windows-store://pdp/?ProductId=ABC123DEF456',id:'ABC123DEF456'});
  await run({source:'https://vendor-two.test/apps',cta:'ms-windows-store://pdp/?cid=launch_week&mode=mini&productid=XYZ456DEF123',id:'XYZ456DEF123'});
  assert.equal(classify('https://apps.microsoft.com/detail/9NM0JDC2R1PC').kind,'web');
 }
 console.log('PASS external app links (Chrome): any registered scheme asked for, no program -> nothing (silent), Chrome block list and dangerous/ms-*/Office/Steam commands refused silently, one question per tab, 30 s quiet after cancel, always-allow per site, background tabs and untouched frames refused.');
})().catch(e=>{console.error('FAIL external links',e);process.exit(1)});
