'use strict';
// Media save (stress/media-save): the page preload finds the real media under a right-click (largest srcset or
// <picture> candidate, lazy-load attributes, background images) and the page context menu offers the right
// save items: a DRM notice instead of stream addresses, audio wording, captured streams for blob:/MSE players
// and "Media on this page" for right-clicks elsewhere. Node only: helpers are run from the real sources.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const preload=fs.readFileSync(path.join(root,'electron','page-preload.js'),'utf8');
const grab=name=>{const m=preload.match(new RegExp('(?:const '+name+'=[^\\n]*|function '+name+'\\([\\s\\S]*?\\n\\})'));assert(m,name+' missing from page-preload.js');return m[0]};
const src=['MEDIA_LAZY','mediaAbs','largestSrcset','bestImageURL'].map(grab).join('\n');
const document={baseURI:'https://shop.example/p/1'};
const {largestSrcset,bestImageURL}=new Function('document',src+'\nreturn{largestSrcset,bestImageURL}')(document);
assert.equal(largestSrcset('a.jpg 320w, b.jpg 1280w, c.jpg 640w'),'https://shop.example/p/b.jpg','largest w candidate');
assert.equal(largestSrcset('/s.jpg 1x, /l.jpg 2x'),'https://shop.example/l.jpg','largest x candidate');
assert.equal(largestSrcset('https://cdn.example/a,b.jpg 100w, https://cdn.example/big.jpg 2000w'),'https://cdn.example/big.jpg','commas inside URLs');
const img=(attrs,current='',parent=null)=>({getAttribute:k=>attrs[k]??null,currentSrc:current,src:current,parentElement:parent});
assert.equal(bestImageURL(img({srcset:'s.jpg 300w, l.jpg 1200w'},'https://shop.example/p/s.jpg')),'https://shop.example/p/l.jpg','srcset: largest, not the one shown');
assert.equal(bestImageURL(img({'data-src':'/real.jpg'},'data:image/gif;base64,R0lGOD')),'https://shop.example/real.jpg','lazy placeholder: data-src');
assert.equal(bestImageURL(img({},'https://shop.example/x.png')),'https://shop.example/x.png','plain image unchanged');
const picture={tagName:'PICTURE',querySelectorAll:()=>[{type:'image/webp',getAttribute:k=>k==='srcset'?'w-800.webp 800w, w-2400.webp 2400w':null},{type:'image/jxl',getAttribute:k=>k==='srcset'?'huge.jxl 9000w':null}]};
assert.equal(bestImageURL(img({srcset:'i-400.jpg 400w'},'https://shop.example/p/i-400.jpg',picture)),'https://shop.example/p/w-2400.webp','<picture>: largest supported source');
assert.match(fs.readFileSync(path.join(root,'package.json'),'utf8'),/"check:media-save": "electron scripts\/media-save-runtime\.js"/,'real-app check registered');
assert(preload.includes('info.drm===true;'),'a DRM video always gets the KINAN notice');
for(const piece of ['elementsFromPoint','toDataURL','XMLSerializer','backgroundImage','mediaKeys','#movie_player','hint:true','urls.length===1'])assert(preload.includes(piece),'preload handles '+piece);
const contextSource=fs.readFileSync(path.join(root,'electron','context-menus.js'),'utf8');
assert(!/getEntriesByType\("resource"\)/.test(contextSource),'video save does not guess from unrelated frame resources');

// Network capture and stream plans.
{
 const M=require(path.join(root,'electron','media-download.js'));
 const c=M.createMediaCatalog();const seen=(url,type,id=3)=>c.observe({webContentsId:id,url,responseHeaders:{'Content-Type':[type]}});
 seen('https://rr1.googlevideo.example/videoplayback?id=1&itag=137&range=0-1000&rn=1','video/mp4');seen('https://rr1.googlevideo.example/videoplayback?id=1&itag=137&range=1001-2000&rn=2','video/mp4');
 seen('https://rr1.googlevideo.example/videoplayback?id=1&itag=140&range=0-500','audio/mp4');seen('https://cdn.example/s/seg-1.m4s','video/mp4');seen('https://cdn.example/s/seg-2.ts','video/mp2t');
 seen('https://cdn.example/m/stream.mpd','application/dash+xml');seen('https://cdn.example/h/master.m3u8','application/vnd.apple.mpegurl');seen('https://ig.example/v.mp4?bytestart=0&byteend=99','video/mp4');
 c.observe({webContentsId:4,url:'https://cdn.example/f.mp4',responseHeaders:{'content-type':['video/mp4'],'Content-Range':['bytes 0-99/5000000'],'Content-Length':['100']}});
 c.observe({webContentsId:4,url:'https://rr.example/videoplayback?itag=22&clen=7000000&range=0-9',responseHeaders:{'Content-Type':['video/mp4']}});
 assert.deepEqual(c.list(4).map(x=>x.size),[7000000,5000000],'whole size from clen and Content-Range, not the range served');
 const kinds=c.list(3).map(x=>x.kind+' '+x.url);
 assert.deepEqual(kinds,['video https://ig.example/v.mp4','hls https://cdn.example/h/master.m3u8','dash https://cdn.example/m/stream.mpd','audio https://rr1.googlevideo.example/videoplayback?id=1&itag=140','video https://rr1.googlevideo.example/videoplayback?id=1&itag=137'],'byte windows collapse to whole tracks; segments are not listed');
 // HLS: a variant with a separate audio rendition is kept, and the audio rendition is known.
 const master=M.parsePlaylist('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="en",DEFAULT=YES,URI="audio/en.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=900000,AUDIO="a"\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,AUDIO="a"\nhigh.m3u8\n','https://cdn.example/h/master.m3u8');
 assert.equal(master.variants[0].url,'https://cdn.example/h/high.m3u8');assert.equal(master.variants[0].audio,'https://cdn.example/h/audio/en.m3u8');
 assert.throws(()=>M.parsePlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://x",KEYFORMAT="com.apple.streamingkeydelivery"\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST','https://cdn.example/'),/media-encrypted/,'encrypted HLS refused');
 // DASH
 const mpd=`<?xml version="1.0"?><MPD type="static" mediaPresentationDuration="PT8S"><Period><BaseURL>https://cdn.example/m/</BaseURL>
 <AdaptationSet mimeType="video/mp4"><SegmentTemplate timescale="1000" initialization="$RepresentationID$/init.mp4" media="$RepresentationID$/seg-$Number%03d$.m4s" startNumber="1" duration="4000"/>
 <Representation id="v360" bandwidth="500000"/><Representation id="v1080" bandwidth="4000000"/></AdaptationSet>
 <AdaptationSet contentType="audio" mimeType="audio/mp4"><Representation id="a1" bandwidth="128000"><SegmentTemplate timescale="10" initialization="a/init.mp4" media="a/$Time$.m4s"><SegmentTimeline><S t="0" d="40" r="1"/></SegmentTimeline></SegmentTemplate></Representation></AdaptationSet></Period></MPD>`;
 const plan=M.parseMPD(mpd,'https://cdn.example/m/stream.mpd');
 assert.equal(plan.video.map,'https://cdn.example/m/v1080/init.mp4');assert.deepEqual(plan.video.segments.map(x=>x.url),['https://cdn.example/m/v1080/seg-001.m4s','https://cdn.example/m/v1080/seg-002.m4s']);
 assert.deepEqual(plan.audio.segments.map(x=>x.url),['https://cdn.example/m/a/0.m4s','https://cdn.example/m/a/40.m4s']);assert.equal(plan.audio.extension,'m4a');
 const single=M.parseMPD('<MPD type="static"><Period><AdaptationSet mimeType="video/mp4"><Representation id="1" bandwidth="1"><BaseURL>v.mp4</BaseURL><SegmentBase indexRange="0-99"/></Representation></AdaptationSet></Period></MPD>','https://cdn.example/x/a.mpd');
 assert.deepEqual(single.video.segments,[{url:'https://cdn.example/x/v.mp4'}],'one file per track');
 assert.throws(()=>M.parseMPD(mpd.replace('<AdaptationSet mimeType="video/mp4">','<AdaptationSet mimeType="video/mp4"><ContentProtection schemeIdUri="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"/>'),'https://cdn.example/'),/media-encrypted/,'Widevine DASH refused');
 assert.throws(()=>M.parseMPD('<MPD type="dynamic"><Period/></MPD>','https://cdn.example/'),/media-live/,'live DASH refused');
}

// Context menu built with stand-ins.
const {createContextMenus}=require(path.join(root,'electron','context-menus.js'));
let built=null;const saved=[];
const catalog={list:()=>[{url:'https://cdn.example/v/master.m3u8',kind:'hls'},{url:'https://cdn.example/v/audio.mp4',kind:'audio'}]};
const wc={id:7,isDestroyed:()=>false,getURL:()=>'https://shop.example/p/1',navigationHistory:{canGoBack:()=>false,canGoForward:()=>false},isFocused:()=>false,executeJavaScript:async()=>{}};
const mediaErrors=[];const p={win:{isDestroyed:()=>false,webContents:{isFocused:()=>false,isDestroyed:()=>false,executeJavaScript:async()=>{},send:(...args)=>mediaErrors.push(args),focus(){}}},tabs:[],activeId:1};
const t={id:1,view:{webContents:wc}};
const {showPageContextMenu}=createContextMenus({getStore:()=>({}),Menu:{buildFromTemplate:items=>{built=items;return{popup(){}}}},nativeText:k=>k,mediaCatalog:catalog,saveMedia:(_p,_t,u)=>saved.push(u),saveTracks:(_p,_t,v,a)=>saved.push(v+' + '+a),safeWebURL:u=>/^https?:\/\//.test(String(u||'')),accountMenuItems:()=>[],forcedImageDownloads:new Map(),forcedPositions:new Map(),copyPageText(){},newTab(){},parseTarget:x=>x,dialog:{}});
const labels=()=>built.flatMap(i=>i.label?[i.label]:[]);
const menu=async params=>{built=null;showPageContextMenu(p,t,{x:1,y:1,...params});await new Promise(r=>setTimeout(r,5));return built};
(async()=>{
 await menu({mediaType:'video',srcURL:'blob:https://shop.example/1',mediaFlags:{canSave:false,drm:true}});
 assert(labels().includes('mediaSaveDrm')&&!labels().includes('ctxSaveStreamAs'),'DRM: notice only');
 await menu({mediaType:'video',srcURL:'blob:https://shop.example/1',mediaFlags:{canSave:false}});
 assert(!labels().includes('ctxSaveVideoAs'),'an MSE blob is not offered as a file');
 // No player answer on an MSE blob: do not guess. Captured addresses remain available below.
 const tick=()=>new Promise(r=>setTimeout(r,5));
 let own=built.find(i=>i.label==='ctxSaveThisVideo');assert(own,'the playing stream is offered first');
 const firstMenu=built;mediaErrors.length=0;own.click();await tick();assert.equal(saved.length,0,'no player answer must not save any source');
 // Bug 13: no track known yet opens the captured sources to choose from instead of a bare error.
 assert(built!==firstMenu&&built[0].label==='ctxMediaChooseVideo'&&built[0].enabled===false&&built.some(i=>/Audio|hls|HLS/i.test(i.label||'')),'no player answer opens the sources list to choose from');
 assert(!mediaErrors.some(args=>args[1]==='mediaSaveFailed'),'the sources list replaces the bare failure notice');
 built=firstMenu;
 const streams=built.find(i=>i.label==='ctxOtherMedia');assert(streams&&streams.submenu.length===2&&streams.submenu.some(i=>/Audio/.test(i.label)),'every stream listed by kind');
 // Only the clicked player's buffer mapping is accepted. Newer captures for an ad or second video are never fallback.
 catalog.list=()=>[{url:'https://ads.example/promo.mp4',kind:'video',size:9e6,at:9},{url:'https://cdn.example/a/master.m3u8',kind:'hls',at:2},{url:'https://cdn.example/b/master.m3u8',kind:'hls',at:1},
  {url:'https://rr.example/videoplayback?itag=137&id=7',kind:'video',size:5e7,at:3}];
 let tracks=[];const frame=()=>({isDestroyed:()=>false,executeJavaScript:async code=>{assert(code.includes('elementsFromPoint')&&code.includes('__kinanMediaTracks'),'selection is queried only from the clicked player');return tracks}});
 const pick=async()=>{await menu({mediaType:'video',srcURL:'blob:https://shop.example/2',mediaFlags:{canSave:false},frame:frame(),pageCoordinates:true});own=built.find(i=>i.label==='ctxSaveThisVideo');assert(own,'save this video item is offered');own.click();await tick();return saved.at(-1)};
 tracks=[{mime:'video/mp4',url:'https://rr.example/videoplayback?itag=137&id=7&range=900-1800&rn=9'}];
 assert.equal(await pick(),'https://rr.example/videoplayback?itag=137&id=7','the clicked player byte window names its whole file');
 tracks=[{mime:'video/mp4',url:'https://cdn.example/b/720/seg-41.ts'}];
 assert.equal(await pick(),'https://cdn.example/b/master.m3u8','the clicked player segment names its matching manifest');
 const beforeNoTrack=saved.length;tracks=[];mediaErrors.length=0;await pick();
 assert.equal(saved.length,beforeNoTrack,'no player answer never saves a different captured stream');
 assert(built[0].label==='ctxMediaChooseVideo'&&!mediaErrors.length,'no player answer offers the captured sources, not an error');
 {const list=catalog.list;await menu({mediaType:'video',srcURL:'blob:https://shop.example/2',mediaFlags:{canSave:false},frame:frame(),pageCoordinates:true});own=built.find(i=>i.label==='ctxSaveThisVideo');
  catalog.list=()=>[];const before=saved.length;mediaErrors.length=0;own.click();await tick();catalog.list=list;assert.equal(saved.length,before);
  // Batch B item 3 (owner 2026-12-12): nothing captured for a blob: player means it streams in pieces; that is said, with
  // the player's address, so the shell offers to record it from the player instead.
  assert(mediaErrors.some(args=>args[0]==='kinan:media-save-error'&&args[1]==='mediaSaveStreamOnly'&&args[2]?.url==='blob:https://shop.example/2'),'nothing captured at all says the video streams in pieces and offers the recorder')}
 // The clicked player's own buffers (page-preload.js __kinanMediaTracks): a reel's two whole files are joined.
 tracks=[{mime:'video/mp4; codecs="avc1"',url:'https://ig.example/v/reel-v.mp4?bytestart=0&byteend=900'},{mime:'audio/mp4',url:'https://ig.example/v/reel-a.mp4?bytestart=0&byteend=90'}];
 assert.equal(await pick(),'https://ig.example/v/reel-v.mp4 + https://ig.example/v/reel-a.mp4','a reel: its video and audio files, joined');
 catalog.list=()=>[{url:'https://video.example/ext/9/pu/pl/next.m3u8',kind:'hls',at:5},{url:'https://video.example/ext/7/pu/pl/shown.m3u8',kind:'hls',at:1}];
 tracks=[{mime:'video/mp4',url:'https://video.example/ext/7/pu/vid/avc1/0/3000/720x1280/s12.m4s'},{mime:'audio/mp4',url:'https://video.example/ext/7/pu/aud/mp4a/0/3000/128000/s12.m4s'}];
 assert.equal(await pick(),'https://video.example/ext/7/pu/pl/shown.m3u8','X: the clicked player names its post manifest');
 tracks=[];
 catalog.list=()=>[{url:'https://cdn.example/v/master.m3u8',kind:'hls'},{url:'https://cdn.example/v/audio.mp4',kind:'audio'}];
 catalog.list=()=>[{url:'https://ads.example/a.mp4',kind:'video',mime:'video/mp4',size:300000},{url:'https://cdn.example/film.mp4',kind:'video',mime:'video/mp4',size:80*1048576},{url:'https://cdn.example/m.m3u8',kind:'hls'}];
 await menu({mediaType:'none'});const page=built.find(i=>i.label==='ctxPageMedia').submenu.map(i=>i.label);
 assert(labels().includes('ctxSaveThisVideo'),'a press beside a video (an overlay over the player) still offers Save this video');
 assert(/^HLS/.test(page[0])&&/^Video MP4 · 80\.0 MB/.test(page[1])&&page.length===4&&page[3]==='ctxMediaShowAll',
  'page media: whole streams, then files by size, a tiny ad clip only under Show all: '+page);
 assert.equal(built.find(i=>i.label==='ctxPageMedia').submenu[3].submenu.length,3,'Show all keeps every captured address');
 const M2=require(path.join(root,'electron','media-download.js'));
 assert.deepEqual(M2.rankMedia([{url:'https://a.example/v1.m3u8',kind:'hls',at:1},{url:'https://a.example/v1-720.m3u8',kind:'hls',at:2},{url:'https://a.example/t.mp4',kind:'audio',size:9e6,at:3},{url:'https://a.example/b.mp4',kind:'video',size:9e6,at:4}]).map(x=>x.url.split('/').pop()),
  ['v1.m3u8','b.mp4','t.mp4'],'one manifest per site (the master), files by size, audio last');
 catalog.list=()=>[{url:'https://cdn.example/v/master.m3u8',kind:'hls'},{url:'https://cdn.example/v/audio.mp4',kind:'audio'}];
 await menu({mediaType:'audio',srcURL:'https://shop.example/a.mp3',mediaFlags:{}});assert(labels().includes('ctxSaveAudioAs'),'audio wording');
 await menu({mediaType:'none'});assert(labels().includes('ctxPageMedia'),'Media on this page');
 await menu({mediaType:'image',srcURL:'data:image/svg+xml;base64,PHN2Zy8+'});assert(labels().includes('ctxSaveImageAs'),'inline SVG saves as an image');
 const i18n=fs.readFileSync(path.join(root,'ui','i18n.js'),'utf8');
 for(const k of ['ctxSaveAudioAs','ctxSaveStreamAs','ctxPageMedia','mediaSaveDrm','mediaSaveTwoTracks'])assert.equal(i18n.split('"'+k+'"').length-1,2,k+' in Arabic and English');
 console.log('PASS media save: catalog collapses byte windows and skips segments; HLS audio rendition; DASH template/timeline/single file; DRM and live refused; srcset/<picture>/lazy pick the largest real image; DRM notice; MSE blob not offered; captured streams by kind; audio wording; Media on this page; SVG data image; strings in ar/en.');
})().catch(e=>{console.error(e);process.exit(1)});
