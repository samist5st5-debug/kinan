'use strict';
// Opening files with KINAN like Chrome (owner 2026-12-09): electron/launch-targets.js reads a launch's command line.
// Windows paths are checked on any system (platform 'win32' with a fake file list), posix paths against real files.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {launchTargets,fileTarget,isFileURL}=require('../electron/launch-targets.js');
// Windows: a fake disk (lower-case keys: Windows paths are not case-sensitive).
const disk=new Map([
 ['c:\\users\\k\\desktop\\صفحة محفوظة #1.html','file'],['c:\\users\\k\\desktop\\تقرير 100%.pdf','file'],
 ['c:\\users\\k\\desktop\\رسم.svg','file'],['\\\\nas\\share\\docs\\a b.pdf','file'],['c:\\users\\k\\desktop','dir'],
 ['c:\\users\\k\\desktop\\page.mhtml','file'],['d:\\photos\\x.webp','file']]);
const stat=p=>{const kind=disk.get(String(p).toLowerCase());if(!kind)throw Object.assign(Error('ENOENT'),{code:'ENOENT'});return {isFile:()=>kind==='file',isDirectory:()=>kind==='dir'}};
const win={platform:'win32',stat,cwd:'C:\\Users\\k\\Desktop',isWeb:u=>/^https?:\/\/[^/]/i.test(u)};
const exe='C:\\Program Files\\KINAN Browser\\KINAN Browser.exe';
// A double-click on a saved page: the full path with Arabic letters, spaces and «#» becomes one encoded file:// address.
assert.deepEqual(launchTargets([exe,'C:\\Users\\k\\Desktop\\صفحة محفوظة #1.html'],win),
 ['file:///C:/Users/k/Desktop/%D8%B5%D9%81%D8%AD%D8%A9%20%D9%85%D8%AD%D9%81%D9%88%D8%B8%D8%A9%20%231.html']);
// «%» in a name stays a character, never decoded as an escape.
assert.deepEqual(launchTargets([exe,'C:\\Users\\k\\Desktop\\تقرير 100%.pdf'],win),['file:///C:/Users/k/Desktop/%D8%AA%D9%82%D8%B1%D9%8A%D8%B1%20100%25.pdf']);
// UNC share, forward slashes, a relative name against the launch folder, a folder, a file:// address given as is.
assert.deepEqual(launchTargets([exe,'\\\\nas\\share\\docs\\a b.pdf'],win),['file://nas/share/docs/a%20b.pdf']);
// A share is not asked about first (an offline server would hold KINAN): it opens and Chromium answers for it.
assert.deepEqual(launchTargets([exe,'\\\\offline\\s\\x.html'],{...win,stat:p=>{if(String(p).startsWith('\\\\'))throw Error('asked the share');return stat(p)}}),['file://offline/s/x.html']);
assert.deepEqual(launchTargets([exe,'D:/photos/x.webp'],win),['file:///D:/photos/x.webp']);
assert.deepEqual(launchTargets([exe,'رسم.svg'],win),['file:///C:/Users/k/Desktop/%D8%B1%D8%B3%D9%85.svg']);
assert.deepEqual(launchTargets([exe,'C:\\Users\\k\\Desktop'],win),['file:///C:/Users/k/Desktop']);
assert.deepEqual(launchTargets([exe,'file:///C:/Users/k/Desktop/page.mhtml'],win),['file:///C:/Users/k/Desktop/page.mhtml']);
assert.deepEqual(launchTargets([exe,'file:///c:/users/k/desktop/%D8%B1%D8%B3%D9%85.svg'],win),['file:///c:/users/k/desktop/%D8%B1%D8%B3%D9%85.svg']);
// Several files (a multi-selection opened with KINAN) keep their order; a repeat opens once; web addresses stay as before.
assert.deepEqual(launchTargets([exe,'C:\\Users\\k\\Desktop\\رسم.svg','https://example.com/a','C:\\Users\\k\\Desktop\\رسم.svg','D:\\photos\\x.webp'],win),
 ['file:///C:/Users/k/Desktop/%D8%B1%D8%B3%D9%85.svg','https://example.com/a','file:///D:/photos/x.webp']);
// Never opened: switches, a missing file, other schemes, a refused web address, control characters, the program itself.
assert.deepEqual(launchTargets([exe,'--kinan-private-window','--original-process-start-time=1','-flag','C:\\nope.html','mailto:a@b.c',
 'kinan-pdf://x','https://','C:\\Users\\k\\Desktop\\رسم.svg\u0000.exe'],win),[]);
assert.deepEqual(launchTargets([exe],win),[]);assert.deepEqual(launchTargets(null,win),[]);
// Development: `electron .` and `electron scripts/x.js` put the app path second; skip:2 never opens it.
assert.deepEqual(launchTargets(['electron.exe','C:\\Users\\k\\Desktop','D:\\photos\\x.webp'],{...win,skip:2}),['file:///D:/photos/x.webp']);
// Electron accepts Chromium flags before the development app path. The first positional argument is still the app.
assert.deepEqual(launchTargets(['electron.exe','--no-sandbox','--disable-gpu','.'],{...win,skip:2}),[]);
assert.deepEqual(launchTargets(['electron.exe','--no-sandbox','C:\\Users\\k\\Desktop','D:\\photos\\x.webp'],{...win,skip:2}),['file:///D:/photos/x.webp']);
assert.equal(fileTarget('C:\\nope.pdf',win),'');
assert.equal(isFileURL('file:///C:/a.pdf'),true);assert.equal(isFileURL('https://a.test/'),false);assert.equal(isFileURL('nonsense'),false);
// Real files on this system (posix), relative to a real folder.
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-launch-'));
try{
 const file=path.join(dir,'ملف #2 100%.html');fs.writeFileSync(file,'<p>x</p>');
 const href=pathToFileURL(file).href;
 assert.equal(href.includes('%2523'),false);
 assert.deepEqual(launchTargets(['kinan',path.basename(file)],{cwd:dir,platform:process.platform==='win32'?'win32':'linux'}),[href]);
 assert.deepEqual(launchTargets(['kinan',href],{cwd:'/',platform:process.platform==='win32'?'win32':'linux'}),[href]);
}finally{fs.rmSync(dir,{recursive:true,force:true})}
console.log('PASS launch targets: Windows paths (Arabic, spaces, #, %, UNC, relative, folder, file://), several files in order, switches/missing/other schemes ignored, dev app path skipped.');
