'use strict';
// Static guard for the IPC and native-call surface. It does not prove the handlers are right; it stops a new channel,
// a new window or a new shell call from being added without going through the same checks as the existing ones.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),electronDir=path.join(root,'electron');
const read=file=>fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
const main=read(path.join(electronDir,'main.js'));

// 1. Every UI channel goes through the single wrapper, which throws for any sender that is not a KINAN window.
const wrapper=main.match(/^const handle=guardChannels\(\(name,fn\)=>ipcMain\.handle\('kinan:'\+name,\(e,\.\.\.args\)=>\{if\(!fromTopFrame\(e\)\)throw Error\('untrusted-frame'\);return fn\(floatingSender\(floatingBrowser,name,e\)\|\|findProfile\(e\.sender\),\.\.\.args\)\}\),\{mode:'(shadow|enforce)'\}\);$/m);
assert(wrapper,'The shell wrapper must verify the exact floating sender or ordinary findProfile(sender)');
const floating=read(path.join(electronDir,'floating','floating-browser.js')),feature=read(path.join(electronDir,'floating','floating-browser-feature.js'));
assert(feature.includes("new Set(['floating-toggle','floating-navigate','floating-action','floating-collapse'])")&&feature.includes('if(!CHANNELS.has(name))return null')&&feature.includes('if(c.ownsSender(event))'), 'Floating shell may only call its four fixed channels');
assert(floating.includes('event?.sender === bar.webContents')&&floating.includes('event.sender.getURL() === BAR_URL')&&floating.includes('event.senderFrame === event.sender.mainFrame'),'Floating sender must match the owned chrome, URL and main frame');
assert(/^function findProfile\(sender\) \{\n\s*for \(const p of profiles\.values\(\)\) if \(p\.win\.webContents === sender && !p\.win\.isDestroyed\(\)\) return p;\n\s*throw new Error\('Unauthorized UI sender'\);\n\}/m.test(main),'findProfile must fail closed for any sender that is not a shell');
const rawHandles=[...main.matchAll(/ipcMain\.handle\(/g)].length;
assert.equal(rawHandles,1,'ipcMain.handle may only appear inside the wrapper; found '+rawHandles);
// Channel modules (electron/*-ipc.js) receive main's wrapper and may never register a channel on their own.
const channelModules=require('./electron-files.js').electronFiles().filter(name=>/-ipc\.js$/.test(name));
for(const file of channelModules){const source=read(path.join(electronDir,file));assert(!/ipcMain|require\('electron'\)/.test(source),file+' must register channels only through the handle it is given');assert(/function register\w+\(\{(handle|onPage),/.test(source),file+' must take handle (shell channels) or onPage (page channels) as a parameter')}
// The PDF editor's channels have a wrapper of their own (electron/pdf/pdf-editor.js pdfChannelHandle): the top frame only, the
// editor registered for exactly that webContents, otherwise findProfile (fails closed), enforced by the channel policy.
{const pdf=read(path.join(electronDir,'pdf','pdf-editor.js'));
 assert(/function pdfChannelHandle\(\{ipcMain,guardChannels,editorOf,findProfile\}\)\{\n[^\n]*\n return guardChannels\(\(name,fn\)=>ipcMain\.handle\('kinan:'\+name,\(event,\.\.\.args\)=>\{\n  if\(!fromTopFrame\(event\)\)throw Error\('untrusted-frame'\);\n  const editor=editorOf\(event\.sender\);\n  if\(editor\)return fn\(\{editor,p:editor\.p,private:!!editor\.p\.private\},\.\.\.args\);\n  return fn\(findProfile\(event\.sender\),\.\.\.args\);\n \}\),\{mode:'enforce'\}\);\n\}/.test(pdf),'The PDF editor wrapper must check the top frame, the registered editor or findProfile, and enforce the policy');
 assert.equal([...pdf.matchAll(/ipcMain\.handle\(/g)].length,1,'pdf-editor.js may call ipcMain.handle only inside pdfChannelHandle');
 assert(/editorOf\(sender\)\{\n  const e=sender&&editors\.get\(sender\.id\);\n  return e&&!e\.wc\.isDestroyed\(\)&&e\.p\.tabs\.includes\(e\.t\)\?e:null;\n \}/.test(pdf),'editorOf must answer only the live editor of a tab that is still open')}
const names=[main,...channelModules.map(file=>read(path.join(electronDir,file)))].flatMap(source=>[...source.matchAll(/^\s*handle\('([^']+)'/gm)].map(m=>m[1]));
assert(names.length>=190,'The shell channel list was not read (found '+names.length+')');
const duplicates=names.filter((n,i)=>names.indexOf(n)!==i);
assert.deepEqual(duplicates,[],'A channel is registered twice: '+duplicates.join(', '));

// 2. Page and card channels (ipcMain.on) must look their owner up in the first lines, so a site cannot drive them
// from a window that is not the tab, card or helper they belong to. A channel that needs no owner is listed with its reason.
const OWNER=/(findPageOwner|findBrowserPageOwner|autofillOwner|harkCardOf)\(/;
const pageChannels=read(path.join(electronDir,'page-channels-ipc.js'));
const extendedOwners=[...pageChannels.matchAll(/onPage\('([^']+)',[\s\S]*?(?=onPage\(|$)/g)].filter(m=>m[0].includes('findBrowserPageOwner(event.sender)')).map(m=>m[1]);
assert.deepEqual(extendedOwners,['kinan:page-adblock-scripts','kinan:page-adblock-request','kinan:page-zoom-wheel','kinan:page-control-click','kinan:page-link-intent'],'Floating ownership must never extend to vault, autofill or other page channels');
const NO_OWNER_NEEDED={
 'kinan:page-video-request':'the owner is verified inside videoSkipService.request (findOwner), checked below'
};
const sponsorBlock=read(path.join(electronDir,'sponsorblock-service.js'));
assert(/async function request\(wc,payload=\{\}\)\{\n\s*if\(!wc\|\|wc\.isDestroyed\(\)\)return;\n\s*const owner=findOwner\(wc\),videoId=VIDEO\.youtubeVideoId\(wc\.getURL\(\)\);\n\s*if\(!owner\|\|!videoId\|\|payload\.videoId!==videoId\)return;/.test(sponsorBlock),'page-video-request relies on request() checking the owner first');
// Page channels live in main.js (ipcMain.on) and in the channel modules that are given onPage.
// hark-controller.js is not a channel module (it builds the Hark panel) but registers the card's page channels through onPage.
const controllersWithPageChannels=['hark-controller.js'];
for(const file of controllersWithPageChannels){const source=read(path.join(electronDir,file));assert(!/ipcMain|require\('electron'\)/.test(source),file+' must register channels only through onPage')}
const pageSources=[{source:main,prefix:'ipcMain.'},...[...channelModules,...controllersWithPageChannels].map(file=>({source:read(path.join(electronDir,file)),prefix:'onPage('}))];
const onChannels=pageSources.flatMap(({source,prefix})=>[...source.matchAll(new RegExp('^'+(prefix==='ipcMain.'?'ipcMain\\.on':'onPage')+'\\(\'([^\']+)\'','gm'))].map(match=>({0:match[0],1:match[1],index:match.index,source,prefix})));
assert(onChannels.length>=20,'The page channel list was not read ('+onChannels.length+')');
const unchecked=[];
for(const match of onChannels){
 const body=match.source.slice(match.index,match.index+700);
 const nextStart=body.indexOf(match.prefix==='ipcMain.'?'\nipcMain.':'\nonPage(',10);const own=nextStart>0?body.slice(0,nextStart):body;
 if(!OWNER.test(own)&&!/findProfile\(/.test(own)&&!NO_OWNER_NEEDED[match[1]])unchecked.push(match[1]);
}
assert.deepEqual(unchecked,[],'These channels do not look up their owner in their first lines and are not listed with a reason: '+unchecked.join(', '));
const sendNames=onChannels.map(m=>m[1]);
assert.equal(new Set(sendNames).size,sendNames.length,'A page channel is registered twice');

// 3. Native calls: only fixed arguments or values read back from the store by id. A new use needs a reviewed entry here.
// The arguments of every call to `prefix`, with balanced parentheses.
const argumentsOf=(source,prefix)=>{const found=[];let at=source.indexOf(prefix);while(at>=0){let depth=1,i=at+prefix.length;while(i<source.length&&depth>0){if(source[i]==='(')depth++;else if(source[i]===')')depth--;i++}found.push(source.slice(at+prefix.length,i-1).trim());at=source.indexOf(prefix,i)}return found};
const ALLOWED_OPEN_EXTERNAL=[/^WARP_TERMS_URL$/,/^freeWarp\.downloadUrl$/,/^'https:\/\/protonvpn\.com\/support\/wireguard-configurations'$/,/^'ms-settings:network-vpn'$/,/^'ms-settings:defaultapps'$/,
 // defaultAppsUri(): KINAN's own page in Default apps, a fixed ms-settings address (app-preferences-ipc.js).
 /^defaultAppsUri\(\)$/,
 // href: external-links.js, a listed app scheme (mail, Store, Teams...) after a real click and the person's yes.
 /^href$/,
 // mailto: diagnostics-ipc.js, a new message to the fixed FEEDBACK_EMAIL with a translated subject and body.
 /^mailto$/];
// Every file of the main process is read (the channel modules and the controllers moved out of main.js included).
const nativeSource=require('./electron-files.js').electronFiles().filter(name=>name.endsWith('.js')).map(file=>read(path.join(electronDir,file))).join('\n');
const openExternalCalls=argumentsOf(nativeSource,'shell.openExternal(');assert(openExternalCalls.length>=5,'openExternal calls were not read');
for(const arg of openExternalCalls)assert(ALLOWED_OPEN_EXTERNAL.some(re=>re.test(arg)),'shell.openExternal with an unreviewed argument: '+arg);
const ALLOWED_OPEN_PATH=[/^entry\.path$/,/^app\.getPath\('downloads'\)$/,/^exe$/,/^item\.path$/,/^installer$/,/^folder\(\)$/,/^languagePacks\.dir$/];
const openPathCalls=argumentsOf(nativeSource,'shell.openPath(');assert(openPathCalls.length>=5,'openPath calls were not read');
for(const arg of openPathCalls)assert(ALLOWED_OPEN_PATH.some(re=>re.test(arg)),'shell.openPath with an unreviewed argument: '+arg);// Child processes are started with an argument list (execFile/spawn), never a command string through a shell.
for(const file of require('./electron-files.js').electronFiles().filter(name=>name.endsWith('.js'))){
 const source=read(path.join(electronDir,file));
 assert(!/\{[^}]*\bexec(Sync)?\b[^}]*\}\s*=\s*require\('(node:)?child_process'\)/.test(source)&&!/child_process'\)\.exec(Sync)?\(/.test(source),file+': exec()/execSync() starts a shell string; use execFile or spawn with an argument list');
}
assert(!/shell\s*:\s*true/.test(require('./electron-files.js').electronFiles().filter(n=>n.endsWith('.js')).map(n=>read(path.join(electronDir,n))).join('\n')),'A child process must never be started through a shell');

// 4. Every window and page view is sandboxed, isolated and without Node.
for(const file of require('./electron-files.js').electronFiles().filter(name=>name.endsWith('.js'))){
 const source=read(path.join(electronDir,file));
 for(const match of source.matchAll(/webPreferences\s*:\s*(?:\{|[A-Za-z_$][\w$]*\()/g)){
  const body=source.slice(match.index,match.index+420);
  if(!/webPreferences\s*:\s*\{/.test(body.slice(0,40)))continue; // a call such as harkWebPreferences(p), checked below
  assert(/sandbox\s*:\s*true/.test(body)&&/contextIsolation\s*:\s*true/.test(body)&&/nodeIntegration\s*:\s*false/.test(body),file+': a window without sandbox, contextIsolation and no Node: '+body.slice(0,120).replace(/\n/g,' '));
 }
}
assert(/function harkWebPreferences\(p\)\{return\{[^}]*contextIsolation:true,nodeIntegration:false,sandbox:true\}\}/.test(main+read(path.join(electronDir,'hark-controller.js'))),'Hark views must be sandboxed and isolated');
assert(!/webviewTag\s*:\s*true/.test(main),'webviewTag must stay off');
const preloadPage=read(path.join(electronDir,'page-preload.js'));
assert(!/exposeInMainWorld/.test(preloadPage),'Site pages must get no API object from the preload');

// 5. The shell page keeps its Content-Security-Policy with no inline scripts.
const html=read(path.join(root,'ui','index.html'));
const csp=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
assert(csp,'The shell page must carry a Content-Security-Policy');
assert(/script-src 'self' file:;/.test(csp[1])&&!/script-src[^;]*unsafe-inline/.test(csp[1])&&!/script-src[^;]*unsafe-eval/.test(csp[1]),'No inline or eval scripts in the shell');
assert(/object-src 'none'/.test(csp[1])&&/frame-src 'none'/.test(csp[1])&&/base-uri 'none'/.test(csp[1]),'No objects, frames or base URI in the shell');
console.log('PASS IPC surface: '+names.length+' shell channels (main and '+channelModules.length+' channel module(s)) all behind findProfile, no duplicates, '+onChannels.length+' page channels check their owner, native calls limited to reviewed arguments, every window sandboxed and isolated, no site API object, shell CSP without inline scripts.');
