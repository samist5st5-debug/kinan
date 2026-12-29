'use strict';
// Windows test item 6 (owner 2026-12-11): the page media panel («وسائط الصفحة») had no entry at all on the owner's profile:
// no toolbar icon and no tile in Customize. The settings' toolbar normaliser (ui/kinan-experience.js ensure) and the
// Customize list did not know 'mediaPanel', so the first time Settings opened it dropped the icon the one-time migration
// had added, and saved that. Guards:
//  1. every toolbar item the shell knows (ui/app.js KNOWN_TOOLBAR_ITEMS) is known to the settings normaliser, has a
//     Customize tile with a label key in both languages and an icon in ui/kinan-icons.js, a shell node, and the same
//     default side in both places;
//  2. the media panel joins once more for profiles that lost it (kinan-media-panel-toolbar-v2);
//  3. every Arabic string names its {placeholders} as the English one does;
//  4. every script, style sheet and page the HTML pages load is inside package.json build.files (the Windows build).
// Run: node scripts/toolbar-build-qa.js (in npm run check)
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const app=read('ui/app.js'),kx=read('ui/kinan-experience.js'),icons=read('ui/kinan-icons.js'),html=read('ui/index.html');
// The default sides read the add-ons launcher's tools from the one add-ons registry (electron/internal-addons.js).
const ADDONS=require(path.join(root,'electron/internal-addons.js'));
const list=(src,re,what)=>{const m=src.match(re);assert(m,what+' not found');return Function('KINAN_ADDONS','window','return '+m[1])(ADDONS,{KINAN_ADDONS:ADDONS})};
// 1. Toolbar items.
const known=list(app,/const KNOWN_TOOLBAR_ITEMS=(\[[^\]]*\])/,'KNOWN_TOOLBAR_ITEMS');
const shellSides=list(app,/const DEFAULT_TOOLBAR_SIDES=(\{[^}]*\})/,'DEFAULT_TOOLBAR_SIDES');
const kxToolbar=list(kx,/const toolbar=(\[[^\]]*\]);\r?\n\s*x\.toolbarItems=/,'settings toolbar list');
const kxSides=list(kx,/defaultSides=(\{[^}]*\});/,'settings default sides');
const tiles=list(kx,/const x=ensure\(\),items=(\[\[[\s\S]*?\]\]);/,'Customize tiles');
const I18N=require(path.join(root,'ui/i18n.js'));
for(const id of known){
 assert(kxToolbar.includes(id),'the settings drop the toolbar item «'+id+'» (ui/kinan-experience.js ensure)');
 assert.equal(kxSides[id]||'menu',shellSides[id]||'menu','toolbar item «'+id+'» has a different default side in Settings');
 if(id==='bookmark')continue; // the star lives in the address field (owner 2026-12-09)
 const tile=tiles.find(t=>t[0]===id);
 assert(tile,'Customize has no tile for «'+id+'»');
 assert(I18N.translations.ar[tile[1]]&&I18N.translations.en[tile[1]],'Customize tile «'+id+'» label key '+tile[1]+' missing in a language');
 assert(icons.includes('"'+tile[2]+'":'),'Customize tile «'+id+'» icon '+tile[2]+' is not in ui/kinan-icons.js');
}
assert(/id="mediaPanelToolbar"/.test(html),'the media panel button is in ui/index.html');
assert(/mediaPanel:\$\('mediaPanelToolbar'\)/.test(app),'the media panel button is a toolbar node');
// 2. A second, one-time join for profiles that lost the icon.
assert(/kinan-media-panel-toolbar-v2/.test(app),'profiles that lost the media panel icon get it back once (kinan-media-panel-toolbar-v2)');
console.log('OK toolbar items: '+known.length+' items known to Settings and Customize with labels and icons');
// 3. Placeholders: the Arabic string names each {placeholder} as the English one does.
const names=s=>[...String(s).matchAll(/\{([\p{L}\p{M}\p{N}_]{1,24})\}/gu)].map(m=>m[1]);
for(const lang of ['ar','en'])assert.deepEqual(names(I18N.translations[lang].mediaPanelZipDone).sort(),['n','total'],lang+' ZIP completion needs both saved and total counts');
const bad=[];
for(const key of Object.keys(I18N.translations.en)){
 const en=new Set(names(I18N.translations.en[key])),ar=names(I18N.translations.ar[key]);
 const stray=ar.filter(n=>!en.has(n));if(stray.length)bad.push(key+': {'+stray.join('},{')+'} not in English {'+[...en].join('},{')+'}');
}
assert.deepEqual(bad,[],'Arabic strings with placeholders the code does not fill');
console.log('OK i18n placeholders: every Arabic {placeholder} is the English one');
// 4. Build files: what the pages load is packaged.
const {minimatch}=require('minimatch');
const pkg=JSON.parse(read('package.json')),globs=pkg.build.files;
const packaged=rel=>{let inside=false;for(const g of globs){const neg=g.startsWith('!');if(minimatch(rel,neg?g.slice(1):g,{dot:true}))inside=!neg}return inside};
const pages=['ui','electron'].flatMap(dir=>{const out=[];const walk=d=>{for(const e of fs.readdirSync(path.join(root,d),{withFileTypes:true})){const r=d+'/'+e.name;if(e.isDirectory())walk(r);else if(r.endsWith('.html'))out.push(r)}};walk(dir);return out});
// The PDF editor's page is served as kinan-pdf://app/editor/index.html (electron/pdf/pdf-editor.js): its addresses resolve
// there, through the routes and shared files that scheme answers.
const PDF=require(path.join(root,'electron/pdf/pdf-editor.js'));
const resolve=(page,ref)=>{
 if(page==='ui/pdf-editor/index.html'){const url=new URL(ref,'kinan-pdf://app/editor/index.html');const file=PDF.resolveAsset(url.pathname);return file?path.relative(root,file).split(path.sep).join('/'):'(not served by kinan-pdf: '+url.pathname+')'}
 return path.posix.normalize(path.posix.join(path.posix.dirname(page),ref.split(/[?#]/)[0]));
};
const missing=[];let count=0;
for(const page of pages){
 assert(packaged(page),page+' is not in build.files');
 for(const m of read(page).matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)){
  const ref=m[1];if(/^(?:[a-z]+:|\/\/|#|data:)/i.test(ref))continue;
  const file=resolve(page,ref);count++;
  if(!fs.existsSync(path.join(root,file)))missing.push(page+' loads '+ref+' (no such file)');
  else if(!packaged(file))missing.push(page+' loads '+ref+' (not in build.files)');
 }
}
assert.deepEqual(missing,[],'pages load files the Windows build leaves out');
for(const f of ['ui/media-panel.js','ui/media-panel.css','electron/media-panel.js','vendor/qr','ui/editor-tools.js','ui/app-site-apps.js','electron/site-apps.js','electron/coupons.js','electron/page-behavior.js','electron/link-prefetch.js','electron/network-diagnostics.js'])
 if(fs.existsSync(path.join(root,f)))assert(packaged(fs.statSync(path.join(root,f)).isDirectory()?f+'/x.js':f),f+' is not in build.files');
console.log('OK build files: '+pages.length+' pages, '+count+' local scripts and style sheets, all in build.files');
