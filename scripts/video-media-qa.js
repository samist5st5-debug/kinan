'use strict';
// Static checks for the video / Picture-in-Picture fixes.
// Node only. The behaviour itself is checked by scripts/media-save-runtime.js and scripts/pip-runtime.js.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
// V8: every web page surface follows Chrome's autoplay policy (sound only after a click on the page).
for(const f of ['electron/tabs-controller.js','electron/floating/floating-browser.js']){
 const src=read(f);let count=0;
 for(const m of src.matchAll(/__dirname,\s*(?:'\.\.',\s*)?'page-preload\.js'/g)){const at=m.index;count++;const block=src.slice(Math.max(0,src.lastIndexOf('webPreferences',at)),at+400);
  assert(/autoplayPolicy\s*:\s*'document-user-activation-required'/.test(block),f+': a page webPreferences without autoplayPolicy near offset '+at)}
 assert(count>0,f+': no page webPreferences found')}
// Strings: each new key once per language, Arabic without Latin words.
const i18n=read('ui/i18n.js');
for(const key of ['ctxMediaChooseVideo','pipKeepPlayingSetting','pipKeepPlayingNote','pipReplaced','mediaSaveLive']){
 const found=[...i18n.matchAll(new RegExp('"'+key+'":\\s*"([^"]*)"','g'))].map(m=>m[1]);
 assert.equal(found.length,2,key+' must exist once in Arabic and once in English');
 assert(!/[A-Za-z]/.test(found[0]),key+': Latin letters in the Arabic text');assert(/[A-Za-z]/.test(found[1]),key+': English text missing')}
// Notices reach the shell only through its allow-list.
for(const key of ['pipReplaced','mediaSaveLive'])assert(new RegExp("'"+key+"'").test(read('ui/app-boot.js')),key+' is not in the notice allow-list');
// V10: a live stream's error is told as such.
assert(/media-live-or-incomplete'\?'mediaSaveLive'/.test(read('electron/page-actions.js')),'live streams are not told apart');
// V3: the track map and the media right-click lookup run in every frame, not only the top one.
const preload=read('electron/page-preload.js'),top=preload.indexOf('if(window===window.top){');
for(const marker of ['const mediaTracks=','executeJavaScript(mediaTracks)',"window.addEventListener('contextmenu'","window.addEventListener('enterpictureinpicture'"])
 assert(preload.indexOf(marker)>0&&preload.indexOf(marker)<top,marker+' must run in every frame (before the top-only block)');
// Bug 14 setting: allowed by main and shown in Settings.
assert(/pipKeepPlaying:\[true,false\]/.test(read('electron/app-preferences-ipc.js')),'pipKeepPlaying not allowed');
assert(/toggle\('pipKeepPlaying'/.test(read('ui/kinan-experience.js')),'pipKeepPlaying switch missing in Settings');
// V12: a stream's header-only mp4 (HLS EXT-X-MAP / fMP4 init) is not listed under All sources; real files are.
{const {createMediaCatalog}=require('../electron/media-download.js'),c=createMediaCatalog();
 const seen=(url,length)=>c.observe({webContentsId:1,url,statusCode:200,responseHeaders:{'Content-Type':['video/mp4'],'Content-Length':[String(length)]}});
 seen('https://cdn.example/v/xinit.mp4',1200);seen('https://cdn.example/v/seg_init.mp4',0);seen('https://cdn.example/v/film.mp4',8e6);
 assert.deepEqual(c.list(1).map(x=>x.url),['https://cdn.example/v/film.mp4'],'header-only entries listed')}
// V11: saved names from the page title without the site's name; opaque CDN and generic stream names replaced.
{const {cleanPageTitle,describedDownloadFilename}=require('../electron/download-state.js');
 assert.equal(cleanPageTitle('(3) Sunset run • Instagram'),'Sunset run');assert.equal(cleanPageTitle('Match highlights - YouTube'),'Match highlights');
 assert.equal(cleanPageTitle('Ahmed on Instagram: "Sunset at the beach"'),'Ahmed - Sunset at the beach');
 assert.equal(describedDownloadFilename('AQNx3kP9vQz1LmN2oP4qR5sT6uV.mp4','video/mp4','Sunset run • Instagram'),'Sunset run.mp4');
 assert.equal(describedDownloadFilename('hls.mp4','video/mp4','News clip'),'News clip.mp4');
 assert.equal(describedDownloadFilename('holiday-2024.mp4','video/mp4','Other'),'holiday-2024.mp4','a readable name is kept')}
console.log('PASS video media: page-title file names; header-only mp4 entries hidden; autoplay policy on every page surface; new strings in ar/en; PiP notice allowed; media helpers in every frame; PiP setting wired.');
