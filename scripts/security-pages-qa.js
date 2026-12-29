'use strict';
// Security gate, warning pages and download safety, without a window: harmful sites are cancelled and get the red
// page with a session-only proceed; a proceed/back link works once; HTTPS first upgrades only public http names and
// falls back to the http page but never a form submit; certificate errors get their page and are allowed only after
// "continue"; a provider-style reset on https gets the "blocked in your country" page; a harmful site's frames are
// cancelled and its address keeps its page even with a #fragment or after the block record is gone, and isFlagged
// stays true after a proceed so nothing is saved from it; Defender's answers are read right; the internet mark is
// written only when missing; executables are recognised.
const assert=require('node:assert');
const I18N=require('../ui/i18n.js');
const {createSecurityGate,upgradeable,PROCEED_HOST}=require('../electron/security-pages.js');
const safety=require('../electron/download-safety.js');
let backs=[];const store={};
const gate=createSecurityGate({badware:url=>/(^|\.)bad\.example$/.test(new URL(url).hostname)?'bad.example':'',getStore:()=>store,onBack:id=>backs.push(id)});
const tr=I18N.t;
// Harmful site.
assert.deepEqual(gate.gate({url:'https://www.bad.example/x',webContentsId:1}),{cancel:true});
const bad=gate.page({url:'https://www.bad.example/x',code:-20,description:'ERR_BLOCKED_BY_CLIENT',lang:'ar',translate:tr});
assert.equal(bad.kind,'badware');assert.match(bad.markup,/هذا الموقع قد يضر جهازك/);assert.match(bad.markup,/www.bad.example|bad.example/);assert.match(bad.markup,/rtl/);
assert.match(bad.markup,/لهذه الجلسة فقط/,'the harmful page says the proceed is for this session, like the certificate page');
assert.doesNotMatch(bad.markup,/<script/i,'no script in a warning page');
const links=[...bad.markup.matchAll(/href="([^"]+)"/g)].map(m=>m[1].replace(/&amp;/g,'&'));
const back=links.find(h=>h.startsWith('https://'+PROCEED_HOST)),proceed=links[links.length-1];
assert.notEqual(back,proceed);
assert.deepEqual(gate.gate({url:proceed,webContentsId:1}),{redirectURL:'https://www.bad.example/x'});
assert.deepEqual(gate.gate({url:proceed,webContentsId:1}),{cancel:true},'a token works once');
assert.equal(gate.gate({url:'https://www.bad.example/y',webContentsId:1}),null,'passed for this session');
assert.deepEqual(gate.gate({url:back,webContentsId:7}),{cancel:true});
setTimeout(()=>{assert.deepEqual(backs,[7],'back runs');finish()},10);
// The address keeps its page: a #fragment, or a block record dropped from the map, is still the harmful site's page.
const frag=createSecurityGate({badware:url=>/(^|\.)bad\.example$/.test(new URL(url).hostname)?'bad.example':'',getStore:()=>store});
assert.deepEqual(frag.gate({url:'https://www.bad.example/x?a=1#top',webContentsId:1}),{cancel:true});
assert.equal(frag.page({url:'https://www.bad.example/x?a=1#top',code:-20,description:'ERR_BLOCKED_BY_CLIENT',lang:'ar',translate:tr}).kind,'badware','the fragment does not lose the page');
assert.equal(frag.page({url:'https://www.bad.example/other?b=2',code:-20,description:'ERR_BLOCKED_BY_CLIENT',lang:'ar',translate:tr}).kind,'badware','the list answers again for a dropped record');
assert.equal(frag.page({url:'https://www.bad.example/x?a=1',code:-3,description:'ERR_ABORTED',lang:'ar',translate:tr}),null,'a record already used by its page is not replayed');
frag.gate({url:'https://www.bad.example/slow',webContentsId:1});
assert.equal(frag.page({url:'https://www.bad.example/slow',code:-3,description:'ERR_ABORTED',lang:'ar',translate:tr}).kind,'badware','a cancelled navigation still names the site');
assert.equal(frag.page({url:'https://fine.example/plain',code:-3,description:'ERR_ABORTED',lang:'ar',translate:tr}),null,'an ordinary cancelled navigation keeps its page');
assert.equal(frag.page({url:'https://fine.example/',code:-20,description:'ERR_BLOCKED_BY_CLIENT',lang:'ar',translate:tr}),null,'an ordinary block keeps the plain network page');
// A frame of a harmful site is cancelled (no page); the session proceed covers the whole host, frames included.
assert.deepEqual(frag.gate({url:'https://www.bad.example/frame',method:'GET',resourceType:'subFrame',webContentsId:1}),{cancel:true});
assert.equal(frag.gate({url:'https://fine.example/frame',method:'GET',resourceType:'subFrame',webContentsId:1}),null);
// After a proceed for the session, the host's frames load too (the same session allow as its pages).
assert.equal(gate.gate({url:'https://www.bad.example/frame',method:'GET',resourceType:'subFrame',webContentsId:1}),null,'a proceeded host keeps its frames');
// Nothing is saved from a harmful site, even after the person proceeded for the session.
assert.equal(frag.isFlagged('https://www.bad.example/x'),true);
assert.equal(frag.isFlagged('https://fine.example/x'),false);
// A form submit is never upgraded to https: a redirect would lose what was typed and the sign-in would fail.
assert.equal(frag.gate({url:'http://plain.example.org/login',method:'POST',resourceType:'mainFrame',webContentsId:1}),null,'a POST is left alone');
assert.deepEqual(frag.gate({url:'http://plain.example.org/login',method:'GET',resourceType:'mainFrame',webContentsId:1}),{redirectURL:'https://plain.example.org/login'},'a GET is still upgraded');
// English page.
const badEn=createSecurityGate({badware:()=>'x.example'});badEn.gate({url:'https://x.example/',webContentsId:1});
assert.match(badEn.page({url:'https://x.example/',code:-20,description:'ERR_BLOCKED_BY_CLIENT',lang:'en',translate:tr}).markup,/This site may harm your computer/);
// HTTPS first.
for(const [u,ok] of [['http://news.example.org/a',true],['http://127.0.0.1:8080/',false],['http://localhost/',false],['http://router/',false],['http://printer.local/',false],['https://a.org/',false],['http://a.org:8080/',false]])
 assert.equal(upgradeable(u),ok,u);
assert.deepEqual(gate.gate({url:'http://plain.example.org/p?q=1',webContentsId:1}),{redirectURL:'https://plain.example.org/p?q=1'});
const http=gate.page({url:'https://plain.example.org/p?q=1',code:-102,description:'ERR_CONNECTION_REFUSED',lang:'ar',translate:tr});
assert.equal(http.kind,'http');assert.match(http.markup,/لا يدعم الاتصال الآمن/);
const go=[...http.markup.matchAll(/href="([^"]+)"/g)].map(m=>m[1].replace(/&amp;/g,'&'))[0];
assert.deepEqual(gate.gate({url:go,webContentsId:1}),{redirectURL:'http://plain.example.org/p?q=1'});
assert.equal(gate.gate({url:'http://plain.example.org/other',webContentsId:1}),null,'http allowed for that host now');
store.httpsFirst=false;assert.equal(gate.gate({url:'http://off.example.org/',webContentsId:1}),null,'HTTPS first can be turned off');
// Certificate: the exception belongs to one session, one certificate and one kind of error.
const sessionA={},sessionB={};
const failed={session:sessionA,url:'https://mail.example.net/',error:'net::ERR_CERT_DATE_INVALID',fingerprint:'sha256/AAA',isMainFrame:true};
assert.equal(gate.certificateError(failed),false);
const cert=gate.page({session:sessionA,url:'https://mail.example.net/',code:-201,description:'ERR_CERT_DATE_INVALID',lang:'ar',translate:tr});
assert.equal(cert.kind,'cert');assert.match(cert.markup,/الشهادة منتهية/);assert.match(cert.markup,/لهذه الجلسة فقط/);
assert.equal(gate.certificateError(failed),false);
const certGo=[...cert.markup.matchAll(/href="([^"]+)"/g)].map(m=>m[1].replace(/&amp;/g,'&')).pop();
gate.gate({url:certGo,webContentsId:1});
assert.equal(gate.certificateError({...failed,url:'https://mail.example.net/x'}),true,'the same certificate passes in the same session');
assert.equal(gate.certificateError({...failed,url:'https://mail.example.net/logo.png',isMainFrame:false}),true,'and for the page\'s own files');
assert.equal(gate.certificateError({...failed,session:sessionB}),false,'not in another session');
assert.equal(gate.certificateError({...failed,fingerprint:'sha256/BBB'}),false,'not for another certificate');
assert.equal(gate.certificateError({...failed,error:'net::ERR_CERT_AUTHORITY_INVALID'}),false,'not for another kind of error');
assert.equal(gate.certificateError({...failed,url:'https://other.example.net/'}),false,'not for another host');
assert.equal(gate.certificateError({...failed,session:undefined}),false,'a request with no session is refused');
assert.equal(gate.certificateError({...failed,fingerprint:''}),false,'a certificate with no fingerprint is refused');
const unseen=gate.page({session:sessionB,url:'https://unseen.example.net/',code:-201,description:'ERR_CERT_DATE_INVALID',lang:'ar',translate:tr});
assert.equal(unseen.kind,'cert');assert.equal([...unseen.markup.matchAll(/href="([^"]+)"/g)].length,1,'no certificate on record: only Back, no continue link');
// Blocked-looking reset on https; a refused connection stays the plain network page.
assert.equal(gate.page({url:'https://blocked.example/',code:-101,description:'ERR_CONNECTION_RESET',lang:'ar',translate:tr}).kind,'country');
assert.match(gate.page({url:'https://blocked.example/',code:-101,description:'ERR_CONNECTION_RESET',lang:'ar',translate:tr}).markup,/قد يخالف الأنظمة المحلية/);
assert.equal(gate.page({url:'https://down.example/',code:-105,description:'ERR_NAME_NOT_RESOLVED',lang:'ar',translate:tr}),null);
// Every key used by the pages exists in both languages.
for(const l of ['ar','en'])for(const k of Object.keys(I18N.translations.ar).filter(k=>/^(sec|downloadRun|downloadScan|downloadAgain|multiDownload)/.test(k)))assert.ok(I18N.translations[l][k],l+' '+k);
// Download safety.
for(const name of ['patch.MSP','tool.appref-ms','help.chm','fix.diagcab','addin.xll'])assert.equal(safety.executableKind(name),true,name+' runs code when opened');
assert.equal(safety.executableKind('setup.EXE'),true);assert.equal(safety.executableKind('a.ps1'),true);assert.equal(safety.executableKind('report.pdf'),false);
assert.deepEqual(safety.interpret(0,'Scan finished.',false),{state:'missing'},'missing file is never clean');
assert.deepEqual(safety.interpret(2,'Scan could not open file',false),{state:'missing'},'missing is not unverified malware');
assert.deepEqual(safety.interpret(0,'Threat : Synthetic:Test',true),{state:'threat',threat:'Synthetic:Test',removed:false});
assert.deepEqual(safety.interpret(0,'Scanning C:\\x\\a.zip found no threats.',true),{state:'clean'});
const threat=safety.interpret(2,'Scan starting...\nScan finished.\nScanning C:\\x\\a.exe found 1 threats.\n\n<===========================LIST OF DETECTED THREATS==========================>\n----------------------------- Threat information ------------------------------\nThreat                  : Trojan:Win32/Wacatac.B!ml\nResources               : 1 total\n',false);
assert.deepEqual(threat,{state:'threat',threat:'Trojan:Win32/Wacatac.B!ml',removed:true});
assert.deepEqual(safety.interpret(2,'CmdTool: Failed with hr = 0x800106BA. Check C:\\...\\MpCmdRun.log',true),{state:'unavailable'},'Defender off is not malware');
assert.equal(safety.findMpCmdRun({env:{ProgramData:'C:\\PD',ProgramFiles:'C:\\PF'},list:()=>['4.18.2307.7-0','4.18.24090.11-0','notes'],exists:f=>/24090/.test(f)}),'C:\\PD\\Microsoft\\Windows Defender\\Platform\\4.18.24090.11-0\\MpCmdRun.exe');
assert.equal(safety.findMpCmdRun({env:{},list:()=>{throw Error('no')},exists:f=>/Program Files/.test(f)}),'C:\\Program Files\\Windows Defender\\MpCmdRun.exe');
let pending=2;function finish(){if(--pending)return;console.log('PASS security pages: harmful site, certificate, HTTPS first and blocked-looking pages in Arabic and English with one-use session-only proceed links; Defender answers, internet mark and executables.')}
(async()=>{
 const writes=[];await safety.markOfTheWeb('C:\\d\\a.zip','https://files.example/a.zip','https://files.example/',{platform:'win32',read:async()=>{throw Error('none')},write:async(f,v)=>writes.push([f,v])});
 assert.equal(writes.length,1);assert.equal(writes[0][0],'C:\\d\\a.zip:Zone.Identifier');assert.match(writes[0][1],/ZoneId=3/);
 await safety.markOfTheWeb('C:\\d\\b.zip','https://f.example/b.zip','',{platform:'win32',read:async()=>'[ZoneTransfer]\r\nZoneId=3\r\n',write:async()=>writes.push('x')});
 assert.equal(writes.length,1,'an existing mark is kept');
 assert.equal(await safety.markOfTheWeb('/tmp/a','https://x/','',{platform:'linux'}),false);
 const off=safety.createDefenderScanner({platform:'linux'});assert.deepEqual(await off.scan('/tmp/a'),{state:'unavailable'});
 const order=[];const fake=safety.createDefenderScanner({platform:'win32',locate:()=>'C:\\MpCmdRun.exe',exists:()=>true,run:(exe,args,_o,cb)=>{order.push(args[4]);setTimeout(()=>cb(null,'found no threats',''),5)}});
 const [a,b]=await Promise.all([fake.scan('one'),fake.scan('two')]);assert.deepEqual([a.state,b.state,order],['clean','clean',['one','two']]);
 finish();
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
