'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// Real Electron renderers and isolated temporary profile; synthetic pages only.
// This is not a Windows DPAPI/device/tunnel acceptance test.
const {app,BrowserWindow,session,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-audit-fixes-')),downloads=path.join(profile,'downloads');fs.mkdirSync(downloads);
app.setPath('userData',profile);app.setPath('downloads',downloads);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP *.fixture.test ~NOTFOUND, MAP app.hark.com ~NOTFOUND');
const unavailable={version:1,method:'safeStorage',data:Buffer.from('synthetic-unreadable-ciphertext').toString('base64')};
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({vault:unavailable,language:'en'}));
let failDisk=false;const persistence=require('../electron/profile-store.js'),durableSave=persistence.saveProfileStoreAsync;
persistence.saveProfileStoreAsync=(...args)=>{if(failDisk)throw Error('synthetic disk unavailable');return durableSave(...args)};
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));let win,server;
const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout '+label)}
const deadline=setTimeout(()=>{console.error('FAIL audit recovery runtime deadline');app.exit(1)},90000);
const fixture=request=>new Response('<!doctype html><meta charset=utf-8><title>'+new URL(request.url).hostname+'</title><h1>Isolated fixture</h1><input name=sample>',{headers:{'content-type':'text/html; charset=utf-8'}});
(async()=>{try{
 await app.whenReady();await session.defaultSession.protocol.handle('https',fixture);await session.fromPartition('persist:hark').protocol.handle('https',fixture);
 await until('shell ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 assert.equal(await js('kinan.vaultSave({origin:"https://new.fixture.test",username:"new",password:"synthetic"})'),false);
 assert.deepEqual((await readFixtureProfile(profile)).vault,unavailable,'unreadable ciphertext survives a real IPC save attempt');
 assert.equal(await js('kinan.vaultList().then(()=>false,()=>true)'),true,'UI receives a read failure instead of an empty list');
 const a=await js('kinan.newTab("https://alpha.fixture.test/")'),b=await js('kinan.newTab("https://beta.fixture.test/")');
 await js('kinan.activate('+a+')');await until('alpha loaded',()=>js('browser.activeId==='+a+'&&!current().loading'));
 await js('openNotePanel()');await until('alpha editor',()=>js('!!document.getElementById("siteNoteText")&&!document.getElementById("notePopover").hidden'));
 await js('document.getElementById("siteNoteText").value="ALPHA ONLY";document.getElementById("siteNoteText").dispatchEvent(new Event("input",{bubbles:true}));kinan.activate('+b+')');
 await until('note durable at alpha',async()=>{const notes=await js('kinan.notesList()');return notes.some(n=>n.key==='site:alpha.fixture.test'&&n.text==='ALPHA ONLY')});
 assert(!(await js('kinan.notesList()')).some(n=>n.key==='site:beta.fixture.test'));
 // Same race after navigation within one tab: the draft still belongs to the old address.
 await js('kinan.activate('+a+')');await until('alpha active again',()=>js('browser.activeId==='+a));await js('openNotePanel()');
 await js('document.getElementById("siteNoteText").value="ALPHA AFTER NAVIGATION";document.getElementById("siteNoteText").dispatchEvent(new Event("input",{bubbles:true}));kinan.navigate(browser.activeId,"https://gamma.fixture.test/")');
 await until('navigation draft saved',async()=>{const notes=await js('kinan.notesList()');return notes.some(n=>n.key==='site:alpha.fixture.test'&&n.text==='ALPHA AFTER NAVIGATION')});
 assert(!(await js('kinan.notesList()')).some(n=>n.key==='site:gamma.fixture.test'));
 // Failed note write is retained, reported, and retried before another site's editor opens.
 await until('gamma ready',()=>js('current().url==="https://gamma.fixture.test/"&&!current().loading'));await js('openNotePanel()');failDisk=true;
 await js('document.getElementById("siteNoteText").value="GAMMA RETRY";document.getElementById("siteNoteText").dispatchEvent(new Event("input",{bubbles:true}));kinan.activate('+b+')');
 await until('failed draft retained',()=>js('noteSaveQueue.then(ok=>!ok&&!!notePending&&notePending.text==="GAMMA RETRY"&&document.getElementById("notePopover").hidden)'));
 assert(!(await js('kinan.notesList()')).some(n=>n.key==='site:gamma.fixture.test'));
 failDisk=false;await js('openNotePanel()');
 assert((await js('kinan.notesList()')).some(n=>n.key==='site:gamma.fixture.test'&&n.text==='GAMMA RETRY'));await js('closeNotePanel()');
 // Permission queries: a normal tab with nothing saved reads prompt (KINAN asks on request); Hark stays denied.
 const query='Promise.all(["geolocation","notifications","camera","microphone"].map(async name=>({name,state:(await navigator.permissions.query({name})).state})))';
 const normal=webContents.getAllWebContents().find(w=>w.getURL()==='https://beta.fixture.test/');{const states=await normal.executeJavaScript(query);assert(states.every(p=>p.state==='prompt'),JSON.stringify(states))} // nothing saved: KINAN asks on request
 await js('kinan.harkToggle()');let hark;await until('Hark ready',()=>{hark=webContents.getAllWebContents().find(w=>w.getURL()==='https://app.hark.com/');return hark&&!hark.isLoading()});
 const permissions=await hark.executeJavaScript(query);assert(permissions.every(p=>p.state==='denied'),JSON.stringify(permissions));
 // A normal Hark attachment is visible as a normal download and reaches disk.
 server=http.createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="hark-fixture.txt"'});res.end('KINAN isolated download fixture')});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port+'/download';
 await hark.executeJavaScript('(()=>{const a=document.createElement("a");a.href='+JSON.stringify(url)+';document.body.append(a);a.click()})()');
 await until('Hark attachment tracked',async()=>{const state=await js('kinan.state()');return state.downloads?.some(d=>d.filename==='hark-fixture.txt'&&d.status==='completed'&&!d.private)});
 assert.equal(fs.readFileSync(path.join(downloads,'hark-fixture.txt'),'utf8'),'KINAN isolated download fixture');
 assert.deepEqual(await hark.executeJavaScript('({node:typeof require,bridge:typeof kinan})'),{node:'undefined',bridge:'undefined'});
 console.log('PASS audit recovery Electron runtime: ciphertext preserved, failed vault read exposed, notes pinned through tab/navigation races, failed note retry, Hark permissions denied and normal attachment saved; website has no privileged bridge.');
 clearTimeout(deadline);server.close();await pause(100);app.exit(0);
 }catch(error){console.error('FAIL audit recovery runtime',error.stack);clearTimeout(deadline);server?.close();await pause(100);app.exit(1)}})();
