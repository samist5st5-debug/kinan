'use strict';
// Page media panel checks (لوحة وسائط الصفحة), plain Node: extraction normalisation, reverse image
// search addresses, clip ranges over HLS/DASH plans and a synthetic fragmented MP4, the vendored QR
// decoder loading, and the wiring that must stay together (channels in policy + private contract,
// i18n keys in both languages, icons present). Run: node scripts/media-panel-qa.js
const assert=require('node:assert');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const mp=require(path.join(root,'electron/media-panel.js'));
const md=require(path.join(root,'electron/media-download.js'));
const mm=require(path.join(root,'electron/mp4-merge.js'));

// Reverse image search: only the image address, only to engines that take it as a parameter.
assert.equal(mp.reverseSearchUrl('google','https://x.test/a.jpg?b=1'),
 'https://lens.google.com/uploadbyurl?url=https%3A%2F%2Fx.test%2Fa.jpg%3Fb%3D1');
assert.equal(mp.reverseSearchUrl('yandex','https://x.test/a.jpg'),
 'https://yandex.com/images/search?rpt=imageview&url=https%3A%2F%2Fx.test%2Fa.jpg');
assert.equal(mp.reverseSearchUrl('tineye','https://x.test/a.jpg'),
 'https://tineye.com/search?url=https%3A%2F%2Fx.test%2Fa.jpg');
assert.equal(mp.reverseSearchUrl('bing','https://x.test/a.jpg'),''); // imgurl link no longer works
assert.equal(mp.reverseSearchUrl('google','data:image/png;base64,AA'),'');
assert.equal(mp.reverseSearchUrl('google','https://user:pass@x.test/a.jpg'),'');

// Clip ranges.
assert.deepEqual(mp.cleanClip({start:'2',end:5}),{start:2,end:5});
assert.equal(mp.cleanClip({start:5,end:5}),null);
assert.equal(mp.cleanClip({start:-1,end:5}),null);
assert.equal(mp.cleanClip(null),null);

// HLS segment durations and cutting on segment boundaries.
const hls=['#EXTM3U','#EXT-X-MAP:URI="init.mp4"','#EXTINF:4,','s0.m4s','#EXTINF:4,','s1.m4s',
 '#EXTINF:4,','s2.m4s','#EXTINF:4,','s3.m4s','#EXT-X-ENDLIST'].join('\n');
const plan=md.parsePlaylist(hls,'https://x.test/v/');
assert.deepEqual(plan.segments.map(s=>s.duration),[4,4,4,4]);
assert.deepEqual(mp.clipPlan(plan,{start:5,end:9}).segments.map(s=>s.url.split('/').pop()),
 ['s1.m4s','s2.m4s']);
assert.equal(mp.clipPlan(plan,null),plan);
assert.throws(()=>mp.clipSegments([{url:'a'}],{start:0,end:1}),/media-clip-unsupported/);
assert.throws(()=>mp.clipSegments(plan.segments,{start:100,end:110}),/media-clip-empty/);

// DASH timeline durations.
const mpd='<MPD type="static" mediaPresentationDuration="PT12S"><Period>'
 +'<AdaptationSet mimeType="video/mp4" contentType="video">'
 +'<SegmentTemplate timescale="1000" initialization="init-$RepresentationID$.mp4" media="s$Number$.m4s" startNumber="1">'
 +'<SegmentTimeline><S t="0" d="4000" r="2"/></SegmentTimeline></SegmentTemplate>'
 +'<Representation id="v1" bandwidth="100"/></AdaptationSet></Period></MPD>';
const dash=md.parseMPD(mpd,'https://x.test/v/');
assert.deepEqual(dash.video.segments.map(s=>s.duration),[4,4,4]);

// Extraction normalisation: deduplicated, capped, only saveable addresses.
const normalized=mp.normalizeExtracted({
 images:[{url:'https://x.test/a.png',alt:'a',width:10,height:10},
  {url:'javascript:alert(1)'},{url:'https://x.test/a.png'}],
 videos:[{url:'blob:https://x.test/1',kind:'video',duration:9},
  {url:'blob:https://evil.test/1',kind:'video'}],
 links:[{url:'https://x.test/p',text:' hi  there '},{url:'mailto:a@b.c'}]
},'https://x.test/page');
assert.equal(normalized.images.length,1);
assert.equal(normalized.videos.length,1);
assert.deepEqual(normalized.links,[{url:'https://x.test/p',text:'hi there'}]);

// A synthetic fragmented MP4, cut to 5–9s: fragments at 4s and 8s stay, decode times rebased.
const box=(type,body)=>{const h=Buffer.alloc(8);h.writeUInt32BE(8+body.length);
 h.write(type,4,'latin1');return Buffer.concat([h,body])};
const full=(ver,body)=>Buffer.concat([Buffer.from([ver,0,0,0]),body]);
const u32=v=>{const b=Buffer.alloc(4);b.writeUInt32BE(v);return b};
const mvhd=box('mvhd',full(0,Buffer.concat([u32(0),u32(0),u32(1000),u32(16000),Buffer.alloc(80)])));
const tkhd=box('tkhd',full(0,Buffer.concat([u32(0),u32(0),u32(1),u32(0),u32(16000),Buffer.alloc(52)])));
const mdhd=box('mdhd',full(0,Buffer.concat([u32(0),u32(0),u32(1000),u32(16000),Buffer.alloc(4)])));
const hdlr=box('hdlr',full(0,Buffer.concat([u32(0),Buffer.from('vide','latin1'),Buffer.alloc(12)])));
const trak=box('trak',Buffer.concat([tkhd,box('mdia',Buffer.concat([mdhd,hdlr]))]));
const trex=box('trex',full(0,Buffer.concat([u32(1),u32(1),u32(0),u32(0),u32(0)])));
const moov=box('moov',Buffer.concat([mvhd,trak,box('mvex',trex)]));
const ftyp=box('ftyp',Buffer.from('isom\0\0\x02\0isomiso6mp41','latin1'));
const frag=(seq,time)=>Buffer.concat([
 box('moof',Buffer.concat([box('mfhd',full(0,u32(seq))),
  box('traf',Buffer.concat([box('tfhd',full(0,u32(1))),box('tfdt',full(0,u32(time)))]))])),
 box('mdat',Buffer.alloc(16,seq))]);
const file=Buffer.concat([ftyp,moov,frag(1,0),frag(2,4000),frag(3,8000),frag(4,12000)]);
const trimmed=mm.trimFragmented(file,{start:5,end:9});
const tops=mm.boxes(trimmed);
assert.deepEqual(tops.map(b=>b.type),['ftyp','moov','moof','mdat','moof','mdat']);
const tfdtOf=moof=>{
 const traf=mm.boxes(trimmed,moof.start+moof.head,moof.end).find(b=>b.type==='traf');
 const tfdt=mm.boxes(trimmed,traf.start+traf.head,traf.end).find(b=>b.type==='tfdt');
 return trimmed.readUInt32BE(tfdt.start+tfdt.head+4);
};
assert.deepEqual(tops.filter(b=>b.type==='moof').map(tfdtOf),[0,4000]);
assert.throws(()=>mm.trimFragmented(Buffer.concat([ftyp,box('moov',mvhd)]),{start:0,end:1}),
 /mp4-not-fragmented/);

// The vendored QR decoder loads and answers on a blank picture without throwing.
const jsQR=require(path.join(root,'vendor/qr/jsQR.js'));
assert.equal(typeof jsQR,'function');
assert.equal(jsQR(new Uint8ClampedArray(4*4*4).fill(255),4,4),null);
assert.ok(fs.existsSync(path.join(root,'vendor/qr/LICENSE')));

// Wiring that must stay together.
const policy=fs.readFileSync(path.join(root,'electron/channel-policy.js'),'utf8');
const preload=fs.readFileSync(path.join(root,'electron/preload.js'),'utf8');
const contract=JSON.parse(fs.readFileSync(
 path.join(root,'scripts/contracts/private-channels.json'),'utf8'));
for(const channel of['media-panel-list','media-panel-save','media-panel-save-zip',
 'media-panel-clip','media-panel-image-data','media-panel-screenshot-data']){
 assert.ok(policy.includes("'"+channel+"':{private:'session',writes:'none'}"),channel+' policy');
 assert.ok(preload.includes("'"+channel+"'"),channel+' preload');
 assert.deepEqual(contract[channel],{module:'media-panel-ipc.js',writesProfile:false},
  channel+' contract');
}
for(const source of [policy,preload,fs.readFileSync(path.join(root,'electron/media-panel-ipc.js'),'utf8')])
 assert(!source.includes("'media-panel-save-many'"),'retired batch path stays unavailable');
assert(!Object.hasOwn(contract,'media-panel-save-many'));
const i18n=require(path.join(root,'ui/i18n.js'));
for(const key of['mediaPanelTitle','mediaPanelImages','mediaPanelVideos','mediaPanelLinks',
 'mediaPanelDownloadAll','mediaPanelClip','mediaClipUnsupported','ctxReverseImageSearch','ctxDecodeQr']){
 assert.ok(i18n.translations.ar[key],key+' ar');
 assert.ok(i18n.translations.en[key],key+' en');
}
const icons=fs.readFileSync(path.join(root,'ui/kinan-icons.js'),'utf8');
for(const icon of['media-panel','qr-code','clip'])assert.ok(icons.includes('"'+icon+'":'),icon);
const panel=fs.readFileSync(path.join(root,'ui/media-panel.js'),'utf8');
assert.ok(!panel.includes('innerHTML'),'panel builds with elements only');
// One engine list (electron/media-panel.js): the panel takes each picture's addresses from media-panel-list.
assert.ok(!/lens\.google|yandex\.com|tineye\.com/.test(panel),'the panel keeps no second copy of the reverse-search engines');
assert.ok(fs.readFileSync(path.join(root,'electron/media-panel-ipc.js'),'utf8').includes('reverseSearchUrl(e.id,x.url)'),'media-panel-list builds the reverse-search addresses');
// The QR decoder ships in the installer: the shell loads ../vendor/qr/jsQR.js on first use.
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
assert.ok(pkg.build.files.includes('vendor/qr/**/*'),'vendor/qr is packaged (build.files)');

console.log('media-panel-qa: PASS');
