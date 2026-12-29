'use strict';
// KINAN offers itself for the files Chrome opens (owner 2026-12-09), the way Chrome registers itself on Windows: the types
// Chrome lists under its Capabilities\FileAssociations (.htm .html .shtml .xht .xhtml .pdf .svg .webp, plus saved
// .mht/.mhtml pages), an «Open with» entry for each (OpenWithProgids), and the program itself under Classes\Applications
// with the wider list of what it shows (pictures, text, sound and video) for «Choose another app». Windows keeps the user's
// choice: nothing here makes KINAN the default for a type (no Classes\.ext default value, no electron-builder
// fileAssociations, which would write one). The remover takes it all back. Only checked as text here: the registry itself
// is a Windows acceptance step (docs/WINDOWS-ACCEPTANCE.ar.md).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const nsh=fs.readFileSync(path.join(root,'windows','installer.nsh'),'utf8').replace(/\r\n/g,'\n');
const pkg=require('../package.json');
const between=(start,end)=>{const a=nsh.indexOf(start);assert(a>=0,'missing '+start);const b=nsh.indexOf(end,a);assert(b>a,'missing end of '+start);return nsh.slice(a,b)};
const install=between('!macro customInstall','!macroend'),cleanup=between('!macro kinanUninstallCleanup','!macroend');
const PROGID='KINANBrowserHTML',CAPS='Software\\Clients\\StartMenuInternet\\KINAN Browser\\Capabilities';
const CHROME_TYPES=['.htm','.html','.shtml','.xht','.xhtml','.pdf','.svg','.webp','.mht','.mhtml'];
const WIDER=['.png','.jpg','.jpeg','.gif','.bmp','.ico','.avif','.txt','.json','.xml','.mp4','.webm','.ogg','.ogv','.mp3','.wav','.m4a','.opus','.flac'];
const esc=s=>s.replace(/[\\.$^*+?()[\]{}|]/g,'\\$&');
for(const ext of CHROME_TYPES){
 assert.match(install,new RegExp('WriteRegStr SHELL_CONTEXT "'+esc(CAPS)+'\\\\FileAssociations" "'+esc(ext)+'" "'+PROGID+'"'),'Capabilities lists '+ext);
 assert.match(install,new RegExp('WriteRegStr SHELL_CONTEXT "Software\\\\Classes\\\\'+esc(ext)+'\\\\OpenWithProgids" "'+PROGID+'" ""'),'«Open with» offers KINAN for '+ext);
 assert.match(cleanup,new RegExp('DeleteRegValue SHELL_CONTEXT "Software\\\\Classes\\\\'+esc(ext)+'\\\\OpenWithProgids" "'+PROGID+'"'),'the remover takes back '+ext);
}
// Pictures (owner 2026-12-12): KINAN is in their «Open with» list too, and opens them in its picture editor.
for(const ext of ['.png','.jpg','.jpeg','.jfif','.gif','.bmp']){
 assert.match(install,new RegExp('WriteRegStr SHELL_CONTEXT "Software\\\\Classes\\\\'+esc(ext)+'\\\\OpenWithProgids" "'+PROGID+'" ""'),'«Open with» offers KINAN for '+ext);
 assert.match(cleanup,new RegExp('DeleteRegValue SHELL_CONTEXT "Software\\\\Classes\\\\'+esc(ext)+'\\\\OpenWithProgids" "'+PROGID+'"'),'the remover takes back '+ext);
}
const APP='Software\\Classes\\Applications\\${APP_EXECUTABLE_FILENAME}';
assert.match(install,new RegExp('WriteRegStr SHELL_CONTEXT "'+esc(APP)+'\\\\shell\\\\open\\\\command" "" \'\\$\\\\"\\$appExe\\$\\\\" \\$\\\\"%1\\$\\\\"\''),'the program opens the chosen file (quoted %1)');
assert.match(install,new RegExp('WriteRegStr SHELL_CONTEXT "'+esc(APP)+'" "FriendlyAppName" "KINAN Browser"'));
for(const ext of [...CHROME_TYPES,...WIDER])assert.match(install,new RegExp('WriteRegStr SHELL_CONTEXT "'+esc(APP)+'\\\\SupportedTypes" "'+esc(ext)+'" ""'),'«Choose another app» knows KINAN opens '+ext);
assert.match(cleanup,new RegExp('DeleteRegKey SHELL_CONTEXT "'+esc(APP)+'"'),'the remover deletes the program entry');
// The ProgId the types point at opens the file it is given, quoted (spaces and Arabic letters in the path).
assert(install.includes('WriteRegStr SHELL_CONTEXT "Software\\Classes\\'+PROGID+'\\shell\\open\\command" "" \'$\\"$appExe$\\" $\\"%1$\\"\''));
// Never the default by itself: no Classes\.ext default value, no builder fileAssociations.
assert(!/WriteRegStr SHELL_CONTEXT "Software\\Classes\\\.[a-z0-9]+" ""/i.test(nsh),'setup never sets the default program of a type');
assert(!pkg.build.fileAssociations&&!pkg.build.nsis?.fileAssociations&&!pkg.build.win?.fileAssociations,'no electron-builder fileAssociations (they take the default)');
// Explorer refreshes its icons and menus after setup and after removal.
assert.match(install,/SHChangeNotify\(i 0x8000000/);assert.match(cleanup,/SHChangeNotify\(i 0x8000000/);
console.log('PASS file associations: Chrome\'s types in Capabilities and «Open with», pictures in «Open with», the program entry with pictures/text/media, quoted %1, never the default by itself, removed on uninstall.');
