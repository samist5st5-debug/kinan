'use strict';
// Arabic video subtitles (electron/subtitles/video-subtitles*.js, subtitle-*.js, video-title.js, ui/app-video-subtitles.js), Node only.
// No network: every provider answer is a mocked fetch, every page a synthetic one (linkedom), every translation a fake
// translator. Covers: SRT/VTT/ASS parsing and Windows-1256, zips; title extraction per site; ranking; the auto-sync
// fit (offset, 23.976/25 drift, noise, missing cues, a wrong release) with its measured error; the renderer's cue
// lookup; the page engine's sources (the site's tracks whole and ahead of the playhead, player-drawn captions,
// Arabic tracks untouched, a file only without captions); SubDL and OpenSubtitles request shapes, errors, the proxy and
// the fallback between them; the cache; secrets (encrypted, never sent to a page or to Settings) and a scan of the
// repository for key-like literals. Never prints a provider answer.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),zlib=require('node:zlib');
const {execFileSync}=require('node:child_process');
const {parseHTML}=require('linkedom');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const CORE=require('../electron/subtitles/subtitle-core.js');
const FORMAT=require('../electron/subtitles/subtitle-format.js');
const {identifyVideo,titleKey}=require('../electron/subtitles/video-title.js');
const PROVIDERS=require('../electron/subtitles/subtitle-providers.js');
const SUBS=require('../electron/subtitles/video-subtitles.js');
const PAGE=require('../electron/subtitles/video-subtitles-page.js');
const results=[];
const ok=(name,detail='')=>{results.push(name);console.log('  ok  '+name+(detail?'  ('+detail+')':''))};
// A key-shaped value made at run time, so no key-like literal sits in this file.
const FAKE_KEY=['qa',Math.random().toString(36).slice(2),Date.now().toString(36),'k'].join('x').padEnd(28,'z');
const FAKE_OS_KEY=['os',Math.random().toString(36).slice(2),'key'].join('y').padEnd(26,'w');
let seed=12345;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};

(async()=>{
// ---------------------------------------------------------------- files
{
 const srt='1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Hello</i> there\r\nsecond line\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\n{\\an8}Top text\r\n\r\n3\r\n00:01:02,5 --> 00:01:04,250\r\nThree\r\n';
 const p=FORMAT.parseSubtitle(srt);
 assert.equal(p.format,'srt');assert.equal(p.cues.length,3);
 assert.deepEqual(p.cues[0],{id:0,start:1,end:3.5,text:'Hello there\nsecond line'});
 assert.equal(p.cues[1].text,'Top text');assert.equal(p.cues[2].start,62.5);
 const vtt='WEBVTT\n\nNOTE a comment\n\nSTYLE\n::cue{color:red}\n\nintro\n00:01.000 --> 00:02.500 line:90% align:center\n<v Bob>Hi <c.yellow>you</c></v>\n\n01:00:00.000 --> 01:00:01.000\nLate\n';
 const v=FORMAT.parseSubtitle(vtt);
 assert.equal(v.format,'vtt');assert.equal(v.cues.length,2);assert.equal(v.cues[0].text,'Hi you');assert.equal(v.cues[0].start,1);assert.equal(v.cues[1].start,3600);
 const ass='[Script Info]\nTitle: x\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,{\\i1}Hey, you\\Nthere\n';
 const a=FORMAT.parseSubtitle(ass);assert.equal(a.format,'ass');assert.deepEqual(a.cues[0],{id:0,start:1.5,end:3,text:'Hey, you\nthere'});
 ok('SRT, WebVTT (header, NOTE/STYLE, cue settings, voice/class tags, short times) and ASS dialogue parse');
 // Encodings: UTF-8 BOM, UTF-16 LE BOM, and Windows-1256 Arabic (built with a reverse table of the codec itself).
 const arabic='مرحبا بك في كنان';
 const table=new Map();const dec=new TextDecoder('windows-1256');for(let b=0x80;b<=0xFF;b++)table.set(dec.decode(Uint8Array.of(b)),b);
 const enc1256=s=>Uint8Array.from([...s].map(ch=>ch.charCodeAt(0)<0x80?ch.charCodeAt(0):table.get(ch)));
 const body='1\r\n00:00:01,000 --> 00:00:02,000\r\n'+arabic+'\r\n';
 const bytes1256=enc1256(body);
 assert(!FORMAT.validUtf8(bytes1256));
 const d1=FORMAT.decodeText(bytes1256);assert.equal(d1.encoding,'windows-1256');assert(d1.text.includes(arabic));
 const d2=FORMAT.decodeText(Buffer.concat([Buffer.from([0xEF,0xBB,0xBF]),Buffer.from(body,'utf8')]));assert.equal(d2.encoding,'utf-8');assert(d2.text.startsWith('1'));
 const d3=FORMAT.decodeText(Buffer.concat([Buffer.from([0xFF,0xFE]),Buffer.from(body,'utf16le')]));assert.equal(d3.encoding,'utf-16le');assert(d3.text.includes(arabic));
 const d4=FORMAT.decodeText(Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nCafé crème\n','latin1'));assert.equal(d4.encoding,'windows-1252');assert(d4.text.includes('Café crème'));
 const parsed1256=await FORMAT.readSubtitleFile(bytes1256);assert.equal(parsed1256.cues[0].text,arabic);
 ok('encodings: UTF-8 BOM, UTF-16 LE BOM, Windows-1256 Arabic detected when not UTF-8, Latin files as 1252');
 // A season pack zip: the wanted episode's file is picked; a pack without it is refused.
 const zip=makeZip([['Show.S01E01.WEB.srt',Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nEpisode one\n')],['Show.S01E02.WEB.srt',Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nEpisode two\n')],['readme.txt',Buffer.from('x')]]);
 assert(FORMAT.isZip(zip));
 assert.equal((await FORMAT.readSubtitleFile(zip,{season:1,episode:2})).cues[0].text,'Episode two');
 await assert.rejects(FORMAT.readSubtitleFile(zip,{season:1,episode:5}),/not-in-pack/);
 assert.equal((await FORMAT.readSubtitleFile(makeZip([['Movie.2020.srt',Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nOnly\n')]]))).cues[0].text,'Only');
 ok('zip packs: the wanted SxxEyy file is chosen, a pack without the episode is refused');
}
// ---------------------------------------------------------------- titles
{
 const page=(html,url)=>{const {document}=parseHTML('<!doctype html><html><head>'+html.head+'</head><body>'+(html.body||'')+'</body></html>');return identifyVideo(document,url)};
 const cases=[
  ['Netflix episode',{head:'<title>Netflix</title>',body:'<div data-uia="video-title"><h4>Dark</h4><span>S2:E5</span><span>Lost and Found</span></div><div class="player-timedtext"></div>'},'https://www.netflix.com/watch/80100172',{site:'netflix',type:'tv',show:'Dark',season:2,episode:5,episodeTitle:'Lost and Found'}],
  ['Netflix movie',{head:'<title>Netflix</title>',body:'<div data-uia="video-title"><h4>Extraction</h4></div>'},'https://www.netflix.com/watch/80230399',{site:'netflix',type:'movie',title:'Extraction'}],
  ['Netflix Arabic labels',{head:'',body:'<div data-uia="video-title"><h4>Money Heist</h4><span>م٣:ح٤</span><span>x</span></div>'},'https://www.netflix.com/watch/1',{type:'tv',show:'Money Heist',season:3,episode:4}],
  ['Prime Video episode',{head:'<title>Prime Video: The Boys</title>',body:'<div class="atvwebplayersdk-title-text">The Boys</div><div class="atvwebplayersdk-subtitle-text">Season 1, Ep. 3 Get Some</div><div class="atvwebplayersdk-captions-overlay"></div>'},'https://www.primevideo.com/detail/0KRGHGZCHKS920ZQGY5LBRF7MA',{site:'prime',type:'tv',show:'The Boys',season:1,episode:3}],
  ['Prime Video movie (amazon.com)',{head:'<title>Prime Video: Road House</title>',body:'<div class="atvwebplayersdk-title-text">Road House</div>'},'https://www.amazon.com/gp/video/detail/B0CH5YQPZQ',{site:'prime',type:'movie',title:'Road House'}],
  ['Disney+ episode',{head:'',body:'<div class="title-field">Loki</div><div class="subtitle-field">S1:E2 The Variant</div>'},'https://www.disneyplus.com/video/abc',{site:'disney',type:'tv',show:'Loki',season:1,episode:2}],
  ['YouTube with SxxEyy in the title',{head:'<title>Some Show S02E07 Full Episode - YouTube</title><meta property="og:title" content="Some Show S02E07 Full Episode">',body:''},'https://www.youtube.com/watch?v=dQw4w9WgXcQ',{site:'youtube',type:'tv',show:'Some Show',season:2,episode:7}],
  ['YouTube film',{head:'<title>Night of the Living Dead (1968) - YouTube</title>',body:'<h1 class="title">Night of the Living Dead (1968)</h1>'},'https://www.youtube.com/watch?v=abcdefghijk',{site:'youtube',type:'movie',year:1968}],
  ['Shahid Arabic episode',{head:'<meta property="og:title" content="مسلسل العميل الموسم ١ الحلقة ٥ | شاهد">',body:''},'https://shahid.mbc.net/ar/player/episodes/x/id-1',{site:'shahid',type:'tv',show:'العميل',season:1,episode:5}],
  ['OSN+ episode',{head:'<meta property="og:title" content="House of the Dragon S2 E3 | OSN+">',body:''},'https://osnplus.com/en-sa/series/x/watch',{site:'osn',type:'tv',show:'House of the Dragon',season:2,episode:3}],
  ['generic JSON-LD TVEpisode',{head:'<script type="application/ld+json">{"@context":"https://schema.org","@type":"TVEpisode","name":"Pilot","episodeNumber":1,"partOfSeason":{"@type":"TVSeason","seasonNumber":1},"partOfSeries":{"@type":"TVSeries","name":"Breaking Bad","startDate":"2008-01-20"},"sameAs":"https://www.imdb.com/title/tt0959621/"}</script>',body:'<video></video>'},'https://tv.example.org/watch/1',{site:'generic',type:'tv',show:'Breaking Bad',season:1,episode:1,episodeTitle:'Pilot',year:2008,imdbId:'tt0959621'}],
  ['generic JSON-LD Movie in @graph',{head:'<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":"Movie","name":"Sintel","datePublished":"2010-09-27"}]}</script>',body:''},'https://films.example.net/sintel',{type:'movie',title:'Sintel',year:2010}],
  ['generic og:title movie',{head:'<meta property="og:title" content="Big Buck Bunny"><meta property="og:type" content="video.movie">',body:''},'https://videos.example.com/v/1',{type:'movie',title:'Big Buck Bunny'}],
  ['generic document.title 1x02',{head:'<title>Watch Some Series 1x02 – Example</title>',body:''},'https://x.example/v',{type:'tv',show:'Some Series',season:1,episode:2}],
  ['Internet Archive item',{head:'<title>His Girl Friday : Free Download, Borrow, and Streaming : Internet Archive</title>',body:''},'https://archive.org/details/his_girl_friday',{type:'movie',title:'His Girl Friday'}],
  ['a colon inside the title is kept',{head:'<title>Star Wars: Episode IV - A New Hope</title>',body:''},'https://films.example/sw',{type:'movie',title:'Star Wars: Episode IV - A New Hope'}],
  ['Vimeo-style page with imdb link',{head:'<title>Charade (1963) on Vimeo</title>',body:'<a href="https://www.imdb.com/title/tt0056923/">IMDb</a>'},'https://vimeo.com/123',{type:'movie',year:1963,imdbId:'tt0056923'}]
 ];
 for(const [name,html,url,want] of cases){
  const got=page(html,url);
  for(const [k,v] of Object.entries(want))assert.deepEqual(got[k],v,name+': '+k+' was '+JSON.stringify(got[k]));
 }
 assert.equal(titleKey({type:'tv',show:'Breaking Bad',season:1,episode:1}),'tv:breaking bad:s1e1');
 assert.equal(titleKey({type:'movie',title:'Sintel!',year:2010}),'movie:sintel:2010');
 assert.equal(titleKey({type:'movie',title:''}),'');
 ok('title extraction: '+cases.length+' synthetic pages (Netflix, Prime Video, Disney+, YouTube, Shahid, OSN+, JSON-LD, og:, document.title, imdb)');
}
// ---------------------------------------------------------------- ranking
{
 const info={type:'tv',show:'Dark',season:2,episode:5,site:'netflix'};
 const list=[
  {id:'a',lang:'en',release:'Dark.S02E05.1080p.BluRay.x264',episode:5,episodeFrom:5,episodeEnd:5,downloads:900},
  {id:'b',lang:'ar',release:'Dark.S02E05.720p.NF.WEB-DL.DDP5.1',episode:5,episodeFrom:5,episodeEnd:5,downloads:10},
  {id:'c',lang:'ar',release:'Dark.S02.COMPLETE.WEBRip',fullSeason:true,episode:null,downloads:50},
  {id:'d',lang:'ar',release:'Dark.S02E05.WEB-DL',episode:5,episodeFrom:5,episodeEnd:5,machine:true},
  {id:'e',lang:'en',release:'Dark.S02E05.NF.WEB-DL',episode:5,episodeFrom:5,episodeEnd:5}
 ];
 const ranked=PROVIDERS.rankCandidates(list,info,{site:'netflix'}).map(c=>c.id);
 assert.equal(ranked[0],'b','Arabic NF WEB-DL of the exact episode first');
 assert(ranked.indexOf('d')>ranked.indexOf('c'),'machine translated below a human season pack');
 assert(ranked.indexOf('e')<ranked.indexOf('a'),'an English NF WEB-DL above an English BluRay on Netflix');
 assert.equal(PROVIDERS.coversEpisode({season:3,episode:8,episodeFrom:8,episodeEnd:8},{type:'tv',season:1,episode:1}),false);
 assert.equal(PROVIDERS.coversEpisode({season:1,episode:2,episodeFrom:2,episodeEnd:4},{type:'tv',season:1,episode:3}),true);
 assert.equal(PROVIDERS.coversEpisode({season:1,fullSeason:true},{type:'tv',season:1,episode:9}),true);
 const cues=n=>[{start:1,end:2,text:'x'},{start:n-5,end:n,text:'y'}];
 assert.equal(PROVIDERS.spanScore(cues(2600),2700),20);
 assert.equal(PROVIDERS.spanScore(cues(2700/(25/23.976)),2700),5);
 assert(PROVIDERS.spanScore(cues(3300),2700)<0);
 ok('ranking: episode match, Arabic, the site\'s WEB-DL tag, machine translation, running time against video.duration');
}
// ---------------------------------------------------------------- sync
const syncReport=[];
{
 const subs=[];let t=4;for(let i=0;i<650;i++){t+=1.2+rnd()*5;subs.push(t)}
 function scenario(name,{scale,offset,noise,drop,extra,window,tolerance,minPairs,expectLow}){
  let refs=[];for(const s of subs){const v=s*scale+offset;if(window&&(v<window[0]||v>window[1]))continue;if(rnd()<drop)continue;refs.push(v+(rnd()*2-1)*noise)}
  const nExtra=Math.round(refs.length*extra);for(let i=0;i<nExtra;i++)refs.push((window?window[0]:0)+rnd()*((window?window[1]-window[0]:3000)));
  const fit=CORE.fitTiming(subs,refs,{tolerance,minPairs});
  let max=0,sum=0,n=0;
  for(const s of subs){const truth=s*scale+offset;if(window&&(truth<window[0]-600||truth>window[1]+600))continue;const e=Math.abs(s*fit.scale+fit.offset-truth);max=Math.max(max,e);sum+=e;n++}
  syncReport.push({name,confidence:+fit.confidence.toFixed(2),inliers:fit.inliers,maxErrMs:+(max*1000).toFixed(1),meanErrMs:+(sum/n*1000).toFixed(1)});
  if(expectLow)assert(fit.confidence<0.3,name+': confidence '+fit.confidence);
  return {fit,max};
 }
 let r=scenario('pure offset +2.5 s, 30 ms jitter, 20% missing, 10% extra',{scale:1,offset:2.5,noise:0.03,drop:0.2,extra:0.1});
 assert(r.fit.confidence>0.7&&r.max<0.02,'pure offset');
 r=scenario('25 fps file on 23.976 video (x1.0427) -1.2 s',{scale:25/23.976,offset:-1.2,noise:0.03,drop:0.3,extra:0.1});
 assert(Math.abs(r.fit.scale-25/23.976)<1e-4&&r.max<0.02,'drift 1.0427');
 r=scenario('23.976 file on 25 video (x0.959) +7 s, 50% missing, 30% extra',{scale:23.976/25,offset:7,noise:0.05,drop:0.5,extra:0.3});
 assert(r.max<0.03&&r.fit.confidence>0.4,'drift 0.959');
 r=scenario('captions seen for 5 minutes only (player-drawn), offset -0.8 s',{scale:1,offset:-0.8,noise:0.04,drop:0.15,extra:0.05,window:[600,900]});
 assert(r.max<0.03&&r.fit.confidence>0.6,'window');
 r=scenario('speech onsets: 150 ms jitter, 40% missing, 60% extra onsets',{scale:1,offset:1.7,noise:0.15,drop:0.4,extra:0.6,tolerance:0.6,minPairs:15});
 assert(r.max<0.08,'audio onsets');
 // Wrong release: another cut entirely.
 const other=[];let u=2;for(let i=0;i<400;i++){u+=1+rnd()*6.5;other.push(u)}
 const wrong=CORE.fitTiming(subs,other);
 syncReport.push({name:'wrong release (unrelated cue times)',confidence:+wrong.confidence.toFixed(2),inliers:wrong.inliers,maxErrMs:null,meanErrMs:null});
 assert(wrong.confidence<0.3,'wrong release must score low: '+wrong.confidence);
 assert.equal(CORE.fitTiming(subs.slice(0,3),subs.slice(0,3)).confidence,0,'too few cues: no claim');
 assert.equal(CORE.durationScale(2700/(25/23.976),2700).toFixed(4),(25/23.976).toFixed(4));
 assert.equal(CORE.durationScale(2650,2700),1);assert.equal(CORE.durationScale(1000,2700),1);
 const det=CORE.createOnsetDetector({});const onsets=[];
 for(let i=0;i<600;i++){const time=i*0.02,speech=(time>2&&time<3.2)||(time>5&&time<6)||(time>8.1&&time<9);const o=det.push(time,speech?0.4:0.01+rnd()*0.005);if(o!=null)onsets.push(+o.toFixed(2))}
 assert.deepEqual(onsets.map(Math.round),[2,5,8]);
 ok('auto-sync fit: '+syncReport.length+' scenarios, max residual '+Math.max(...syncReport.filter(x=>x.maxErrMs!=null).map(x=>x.maxErrMs))+' ms; wrong release confidence '+wrong.confidence.toFixed(2));
 for(const s of syncReport)console.log('       '+s.name+': confidence '+s.confidence+', inliers '+s.inliers+(s.maxErrMs!=null?', max error '+s.maxErrMs+' ms, mean '+s.meanErrMs+' ms':''));
}
// ---------------------------------------------------------------- renderer lookup
{
 const cues=[];let t=0;for(let i=0;i<3000;i++){t+=rnd()*4;cues.push({id:i,start:t,end:t+0.5+rnd()*(i%50===0?30:4),text:'c'+i})}
 const prep=CORE.prepare(cues);
 const timings=[{scale:1,offset:0},{scale:25/23.976,offset:-2},{scale:1,offset:3.3}];
 let checks=0;
 for(const timing of timings)for(let k=0;k<4000;k++){
  const v=rnd()*t*1.05;const s=(v-timing.offset)/timing.scale;
  const brute=cues.filter(c=>c.start<=s&&c.end>s).sort((a,b)=>a.start-b.start||a.end-b.end).slice(-4).map(c=>c.id);
  const got=CORE.cuesAt(prep,v,timing).map(c=>c.id);
  assert.deepEqual(got,brute,'cue lookup at '+v);checks++;
 }
 // Exact boundaries: shown from start (inclusive) to end (exclusive).
 const one=CORE.prepare([{start:10,end:12,text:'a'}]);
 assert.equal(CORE.cuesAt(one,10,{scale:1,offset:0}).length,1);assert.equal(CORE.cuesAt(one,9.999,{scale:1,offset:0}).length,0);assert.equal(CORE.cuesAt(one,12,{scale:1,offset:0}).length,0);
 assert.equal(CORE.nextChange(one,0,{scale:1,offset:1}),11);
 const t0=process.hrtime.bigint();for(let k=0;k<100000;k++)CORE.cuesAt(prep,rnd()*t,timings[1]);
 const perLookupUs=Number(process.hrtime.bigint()-t0)/1e3/100000;
 ok('renderer lookup: '+checks+' random times against brute force (overlaps, scale, offset), '+perLookupUs.toFixed(2)+' µs per lookup on 3000 cues');
}
// ---------------------------------------------------------------- page engine
function pageEnv(html,url,{tracks=[],duration=2700,paused=false,mediaKeys=null}={}){
 const {document}=parseHTML('<!doctype html><html><head></head><body>'+html+'<video></video></body></html>');
 const video=document.querySelector('video');
 const state={currentTime:0};
 Object.defineProperties(video,{currentTime:{get:()=>state.currentTime,set:v=>{state.currentTime=v}},duration:{value:duration},readyState:{value:4},
  paused:{get:()=>state.paused},textTracks:{value:tracks},mediaKeys:{value:mediaKeys},currentSrc:{get:()=>state.src}});
 state.src='blob:'+url;
 state.paused=paused;
 video.getBoundingClientRect=()=>({left:0,top:0,width:1280,height:720});
 const win={location:{href:url,origin:new URL(url).origin},requestAnimationFrame:()=>0,addEventListener(){},AudioContext:undefined};
 const engine=PAGE.subtitleEngine({window:win,document,CORE:CORE.subtitleCore(),selectors:PAGE.CAPTION_SELECTORS,config:{lang:'ar',translatable:['en','fr'].filter(l=>l!=='fr'),siteOn:true}});
 return {engine,document,video,state,win};
}
function fakeTrack(lang,cues,mode='disabled',label=''){
 return {kind:'subtitles',language:lang,label,mode,cues:cues.map(c=>({startTime:c.start,endTime:c.end,text:c.text}))};
}
function shownText(env){const S=env.engine._.S;return S.box?S.box.textContent:''}
{
 // An English track loaded whole: the cues near the playhead are asked first, then the rest; translated lines show at
 // exactly the cue's start and leave at its end; the site's own track is hidden and restored when turned off.
 const cues=[];for(let i=0;i<300;i++)cues.push({start:5+i*8,end:5+i*8+3,text:'Line number '+i});
 const track=fakeTrack('en',cues,'showing');
 const env=pageEnv('','https://www.example.org/watch',{tracks:[track]});
 env.state.currentTime=600;
 env.engine._.housekeeping();
 assert.equal(track.mode,'hidden','the site\'s rendering is hidden while ours is on');
 const S=env.engine._.S;
 assert.equal(S.status,'native-translated');assert.equal(S.sync.verified,true);
 const first=env.engine._.take();
 assert.equal(first.translate.length,24,'one small batch at a time');
 assert(first.translate.every(x=>x.from==='en'));
 const startOf=id=>cues.find(c=>'t'+c.start.toFixed(3)+':'===id.slice(0,id.indexOf(':')+1)).start;
 assert(startOf(first.translate[0].id)>=595&&startOf(first.translate[0].id)<=605,'the cue at the playhead is asked first');
 let all=[],batch=first.translate;
 while(batch.length){all=all.concat(batch);env.engine.translated(batch.map(x=>({id:x.id,text:'سطر '+x.text.replace(/\D+/g,'')})));batch=env.engine._.take().translate}
 assert(all.length>=290,'the whole track is asked for ahead of playback ('+all.length+')');
 // Timing check over every cue boundary: the line is on screen from start to end exactly (error 0 frames).
 for(const c of cues.slice(70,80)){
  env.state.currentTime=c.start-0.001;env.engine._.tick();assert(!shownText(env).includes('سطر '+(c.start-5)/8),'not before its start');
  env.state.currentTime=c.start;env.engine._.tick();assert.equal(shownText(env),'سطر '+(c.start-5)/8);
  env.state.currentTime=c.end-0.001;env.engine._.tick();assert.equal(shownText(env),'سطر '+(c.start-5)/8);
  env.state.currentTime=c.end;env.engine._.tick();assert.equal(shownText(env),'');
 }
 // Seek backwards and a different speed need nothing of their own: the lookup follows currentTime.
 env.state.currentTime=cues[3].start+1;env.engine._.tick();assert.equal(shownText(env),'سطر 3');
 env.engine.configure({siteOn:false});assert.equal(track.mode,'showing','turning it off gives the site its captions back');
 ok('site captions, English track: translated ahead of the playhead (whole track), on screen from its start to its end (checked 1 ms either side of every boundary), native rendering hidden and restored');
}
{
 // An Arabic track is used as it is: no translation.
 const track=fakeTrack('ar',[{start:1,end:3,text:'مرحبا'}],'disabled');
 const other=fakeTrack('en',[{start:1,end:3,text:'Hello'}],'showing');
 const env=pageEnv('','https://www.example.org/v',{tracks:[other,track]});
 env.state.currentTime=1.5;env.engine._.housekeeping();env.engine._.tick();
 assert.equal(env.engine._.S.status,'native-ar');assert.equal(env.engine._.take().translate.length,0);assert.equal(shownText(env),'مرحبا');
 assert.equal(other.mode,'hidden');assert.equal(track.mode,'hidden');
 // A track without a declared language is read and the text decides (main detects the direction).
 const anon=fakeTrack('',[{start:1,end:3,text:'Hello there'}]);
 const env2=pageEnv('','https://www.example.org/v',{tracks:[anon]});env2.state.currentTime=1;env2.engine._.housekeeping();
 assert.equal(env2.engine._.take().translate[0].from,'auto');
 ok('site captions, Arabic track used untouched; a track with no language is detected by its text');
}
{
 // Player-drawn captions (Netflix markup): read as they appear, translated at once, timed by currentTime.
 const env=pageEnv('<div class="player-timedtext"><div class="player-timedtext-text-container"><span>I am the one<br>who knocks.</span></div></div>','https://www.netflix.com/watch/1');
 env.state.currentTime=100;env.engine._.housekeeping();
 const S=env.engine._.S;
 assert.equal(S.native.kind,'dom');assert(S.hiddenStyle.textContent.includes('.player-timedtext{opacity:0!important}'),'Netflix captions hidden');
 env.engine._.tick();
 const msg=env.engine._.take();assert.equal(msg.translate.length,1);assert.equal(msg.translate[0].text,'I am the one\nwho knocks.');assert.equal(msg.translate[0].from,'auto');
 assert.equal(shownText(env),'I am the one\nwho knocks.','the original shows dimmed until its translation arrives');
 env.engine.translated([{id:msg.translate[0].id,text:'أنا من يطرق الباب.'}]);env.state.currentTime=100.02;env.engine._.tick();
 assert.equal(shownText(env),'أنا من يطرق الباب.');
 env.document.querySelector('span').textContent='';env.state.currentTime=102.5;env.engine._.tick();
 assert.equal(shownText(env),'');assert.equal(S.rawCues[0].start,100);assert.equal(S.rawCues[0].end,102.5);
 // Prime Video markup.
 const prime=pageEnv('<div class="atvwebplayersdk-captions-overlay"><span class="atvwebplayersdk-captions-text">Hello</span></div>','https://www.primevideo.com/detail/x');
 prime.state.currentTime=5;prime.engine._.housekeeping();prime.engine._.tick();
 assert.equal(prime.engine._.S.native.selector,'.atvwebplayersdk-captions-overlay');assert.equal(prime.engine._.take().translate[0].text,'Hello');
 // Arabic in a player's box is shown as it is.
 const ar=pageEnv('<div class="bmpui-ui-subtitle-overlay"><span>مرحبا يا صديقي</span></div>','https://shahid.mbc.net/ar/player/x');
 ar.state.currentTime=1;ar.engine._.housekeeping();ar.engine._.tick();
 assert.equal(ar.engine._.S.status,'native-ar');assert.equal(ar.engine._.take().translate.length,0);assert.equal(shownText(ar),'مرحبا يا صديقي');
 ok('player-drawn captions: Netflix, Prime Video and Bitmovin boxes read with their times, translated, hidden, Arabic kept');
}
{
 // No captions: one request for a file a few seconds into playback; the file loads with the running-time scale.
 const env=pageEnv('','https://tv.example.org/watch/2',{duration:2700});
 const S=env.engine._.S;
 env.engine._.housekeeping();assert.equal(S.needSent,false);
 S.playSince=Date.now()-4000;env.engine._.housekeeping();
 const msg=env.engine._.take();assert(msg.needProvider&&msg.needProvider.duration===2700);assert.equal(env.engine._.take().needProvider,null,'asked once');
 const cues=[];let at=5;for(let i=0;i<400;i++){at+=1.5+rnd()*6;cues.push({id:i,start:at,end:at+1.4,text:'سطر '+i})}
 assert(env.engine.load({cues,lang:'ar',translated:false,source:'provider-ar',release:'X.S01E01.WEB-DL',manual:0}));
 assert.equal(S.status,'provider-ar');assert.equal(S.sync.verified,false);
 // A French track nobody can translate here still gives exact times: the file is fitted to it (offset 1.5 s).
 const fr=fakeTrack('fr',cues.filter((_,i)=>i%3).map(c=>({start:c.start+1.5,end:c.end+1.5,text:'fr'})));
 env.video.textTracks.push(fr);env.engine._.housekeeping();
 assert(S.native&&S.native.untranslatable);env.engine._.refreshTrackCues(0);
 S.fitAt=0;env.engine._.syncRound();
 assert.equal(S.sync.verified,true);assert(Math.abs(S.timing.offset-1.5)<0.005,'fitted offset '+S.timing.offset);
 env.state.currentTime=cues[10].start+1.5;env.engine._.tick();assert.equal(shownText(env),'سطر 10');
 // Hand correction: +0.1 s steps reported to main.
 env.engine._.nudge(0.1);env.engine._.nudge(0.1);const act=env.engine._.take().actions.filter(a=>a.type==='offset').pop();assert.equal(act.offset,1.7,'the fitted 1.5 s and the hand 0.2 s are saved whole');
 ok('no captions: a file is asked for once, loaded, fitted to an untranslatable track (verified), corrected by hand');
}
{
 // The next episode in the same <video> element (a new source or a new address): the last episode's file leaves the
 // screen, a new one is asked for, and a reply that was on its way for the last episode is refused.
 for(const change of [env=>{env.state.src='blob:https://tv.example.org/e2'},env=>{env.win.location.href='https://tv.example.org/watch/3'}]){
  const env=pageEnv('','https://tv.example.org/watch/2'),S=env.engine._.S;
  const ask=()=>{S.playSince=Date.now()-4000;env.engine._.housekeeping();return env.engine._.take()};
  env.engine._.housekeeping();const first=ask();assert(first.needProvider);
  const file={cues:[{id:0,start:1,end:30,text:'الحلقة الأولى'}],lang:'ar',source:'provider-ar',media:first.needProvider.media};
  assert(env.engine.load(file));env.state.currentTime=2;env.engine._.tick();assert.equal(shownText(env),'الحلقة الأولى');
  env.engine._.nudge(0.5);change(env);env.engine._.housekeeping();env.engine._.tick();
  assert.equal(S.mode,'idle');assert.equal(shownText(env),'','the last episode\'s line is gone');
  assert.equal(S.cues.cues.length,0);assert.equal(S.manual,0);assert.equal(S.release,'');
  assert.equal(env.engine.load(file),false,'a late reply for the last episode is refused');
  env.engine.providerStatus({state:'not-found',media:first.needProvider.media});assert.notEqual(S.status,'not-found','a late status is ignored');
  const second=ask();assert(second.needProvider,'asked again');assert.notEqual(second.needProvider.media,first.needProvider.media);
  assert(env.engine.load({...file,media:second.needProvider.media}));
  env.engine._.housekeeping();assert.equal(S.mode,'provider','nothing resets while the same video plays');
 }
 ok('next episode in the same element: captions cleared, asked again, late replies refused');
}
{
 // Audio sync: an element's audio graph can be made only once, so the next episode reuses it with a new onset list.
 const env=pageEnv('','https://tv.example.org/watch/2'),S=env.engine._.S;let graphs=0;
 env.win.AudioContext=class{constructor(){this.sampleRate=48000;this.destination={}}
  createMediaElementSource(){if(++graphs>1)throw Error('already connected');return{connect(){}}}
  createAnalyser(){return{connect(){},frequencyBinCount:512}}};
 const episode=()=>{S.playSince=Date.now()-4000;env.engine._.housekeeping();const m=env.engine._.take();
  assert(env.engine.load({cues:[{id:0,start:1,end:2,text:'سطر'}],lang:'ar',media:m.needProvider.media}));return S.refs};
 env.engine._.housekeeping();const first=episode();assert.equal(S.sync.method,'audio-pending');first.push(5);
 env.state.src='blob:https://tv.example.org/e2';env.engine._.housekeeping();
 const second=episode();assert.equal(graphs,1);assert(!S.audio.failed);assert.notEqual(second,first);assert.equal(second.length,0);
 assert.equal(second,S.onsets.onsets);assert.equal(S.sync.method,'audio-pending');
 ok('next episode with audio sync: one audio graph, fresh onsets');
}
{
 // The look: Netflix's Arabic subtitles (Arial first, white, no box by default, shadow + thin outline, ~42 characters
 // across the picture, line height 1.35, at most two lines); a box only when the user picks a line background.
 const track=fakeTrack('ar',[{start:1,end:4,text:'السطر الأول\nالسطر الثاني'},{start:2,end:4,text:'متحدث آخر'}]);
 const env=pageEnv('','https://www.example.org/v',{tracks:[track]});
 env.state.currentTime=2.5;env.engine._.housekeeping();env.engine._.tick();
 const S=env.engine._.S;
 const css=S.root.querySelector('style').textContent;
 assert(/font-family:Arial,/.test(css)&&/color:#fff/.test(css)&&/line-height:1\.35/.test(css)&&/text-shadow:0 0 4px rgba\(0,0,0,\.9\),0 2px 3px rgba\(0,0,0,\.9\)/.test(css),'Netflix-style text');
 assert.equal(S.box.style.fontSize,Math.round(1280/42*1.1)+'px','about 42 characters across a 1280 px picture');
 const lines=[...S.box.querySelectorAll('.line')];
 assert.equal(lines.length,2,'two lines at most');assert.equal(lines[0].textContent,'السطر الأول السطر الثاني');assert.equal(lines[1].textContent,'متحدث آخر');
 assert(lines.every(l=>!l.querySelector('span').getAttribute('style')),'no box by default');
 assert.equal(lines[0].getAttribute('dir'),'rtl');
 env.engine.configure({background:60,fontSize:'large'});env.engine._.tick();
 assert(S.box.querySelector('.line span').getAttribute('style').includes('rgba(0,0,0,0.6)'),'a box when chosen');
 assert.equal(S.box.style.fontSize,Math.round(1280/42*1.1*1.18)+'px');
 assert.equal(SUBS.normalizeSettings({}).background,0);
 // Tracks in a language that cannot be translated only lend their times: the one the player loaded is taken.
 const vimeo=[fakeTrack('de',[]),fakeTrack('en',[{start:1,end:2,text:'x'}],'hidden')];
 const choice=env.engine._.chooseTrack(vimeo,[]);
 assert.equal(choice.untranslatable,true);assert.equal(choice.track.language,'en');
 ok('look: Netflix-style Arabic subtitles (Arial, white, shadow and outline, no box unless chosen, ~42 characters across, two lines at most)');
}
// ---------------------------------------------------------------- providers (mocked fetch)
function response(status,body,type='application/json'){
 const buf=Buffer.isBuffer(body)?body:Buffer.from(typeof body==='string'?body:JSON.stringify(body));
 return {status,ok:status>=200&&status<300,headers:{get:k=>/content-type/i.test(k)?type:null},text:async()=>buf.toString('utf8'),arrayBuffer:async()=>buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length)};
}
const SRT_AR=Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nمرحبا\n\n2\n00:44:00,000 --> 00:44:02,000\nوداعا\n');
const SRT_EN=Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:44:00,000 --> 00:44:02,000\nGoodbye\n');
function subdlAnswer(key){
 // Shaped like the live answer (2026-11-17): other episodes first, and the key inside every url.
 return {status:true,results:[{sd_id:1,name:'Breaking Bad',type:'tv',imdb_id:'tt0903747',year:2008}],subtitles:[
  {release_name:'Breaking.Bad.S03E08.WEB',name:'x.zip',lang:'Arabic',language:'AR',url:'/subtitle/1-2.zip?api_key='+key,subtitlePage:'/s/info/AAA',season:3,episode:8,episode_from:8,episode_end:8,full_season:false,hi:false,
   unpack_files:[{file_n_id:'F38',name:'Breaking.Bad.S03E08.srt',season:3,episode:8,language:'AR',url:'/subtitle/AAA/F38?api_key='+key}]},
  {release_name:'Breaking.Bad.S01E01.720p.WEB-DL',name:'y.zip',lang:'Arabic',language:'AR',url:'/subtitle/3-4.zip?api_key='+key,subtitlePage:'/s/info/BBB',season:1,episode:1,episode_from:1,episode_end:1,full_season:false,hi:false,
   unpack_files:[{file_n_id:'F11',name:'Breaking.Bad.S01E01.srt',season:1,episode:1,language:'AR',url:'/subtitle/BBB/F11?api_key='+key}]},
  {release_name:'Breaking Bad S01E02-E04',name:'z.zip',lang:'English',language:'EN',url:'/subtitle/5-6.zip?api_key='+key,subtitlePage:'/s/info/CCC',season:1,episode:2,episode_from:2,episode_end:4,full_season:false,hi:true,unpack_files:[]}
 ]};
}
const INFO={type:'tv',show:'Breaking Bad',season:1,episode:1,site:'generic',title:'',year:null,imdbId:null};
{
 const calls=[];
 const fetcher=async(url,init)=>{calls.push({url,init});
  if(url.startsWith('https://api.subdl.com/api/v2/subtitles/search'))return response(200,subdlAnswer(FAKE_KEY));
  if(url.startsWith('https://dl.subdl.com/subtitle/BBB/F11'))return response(200,SRT_AR,'application/x-subrip');
  return response(404,{error:{code:'not_found'}});};
 const request=PROVIDERS.createRequester({fetcher});
 const subdl=PROVIDERS.createSubdl({request,getKey:()=>FAKE_KEY});
 const found=await subdl.search(INFO,{languages:['ar','en']});
 assert.equal(found.result,'ok');
 const u=new URL(calls[0].url);
 assert.equal(u.pathname,'/api/v2/subtitles/search');
 assert.deepEqual(Object.fromEntries(u.searchParams),{film_name:'Breaking Bad',type:'tv',season_number:'1',episode_number:'1',languages:'ar,en',unpack:'1',subs_per_page:'30'});
 assert.equal(calls[0].init.headers.Authorization,'Bearer '+FAKE_KEY);assert(!calls[0].url.includes(FAKE_KEY),'v2 never puts the key in the address');
 assert.deepEqual(found.candidates.map(c=>[c.season,c.episode,c.lang]),[[1,1,'ar']],'S3E8 and S1E2-4 filtered out here');
 assert(!JSON.stringify(found.candidates).includes(FAKE_KEY)&&!/api_key=/.test(JSON.stringify(found.candidates)),'no key in a candidate');
 const got=await subdl.download(found.candidates[0]);
 assert.equal(got.result,'ok');assert(calls.at(-1).url.startsWith('https://dl.subdl.com/subtitle/BBB/F11')&&!calls.at(-1).url.includes(FAKE_KEY));
 assert.equal((await FORMAT.readSubtitleFile(got.bytes)).cues[0].text,'مرحبا');
 // v2 missing -> v1 with the documented api_key query; the result still carries no key.
 const calls1=[];
 const subdl1=PROVIDERS.createSubdl({request:PROVIDERS.createRequester({fetcher:async(url,init)=>{calls1.push(url);
  if(url.includes('/api/v2/'))return response(404,{error:{code:'not_found'}});
  if(url.includes('/api/v1/subtitles'))return response(200,subdlAnswer(FAKE_KEY));return response(404,'')}}),getKey:()=>FAKE_KEY});
 const v1=await subdl1.search(INFO);
 assert.equal(v1.result,'ok');assert(new URL(calls1[1]).searchParams.get('languages')==='AR,EN');assert(!JSON.stringify(v1).includes(FAKE_KEY));
 ok('SubDL: v2 request shape and Bearer header, client-side season/episode filter, keys stripped from urls, direct file download, v1 fallback');
 // Error classes.
 const classify=async(fake)=>(await PROVIDERS.createSubdl({request:PROVIDERS.createRequester({fetcher:fake,timeoutMs:200}),getKey:()=>FAKE_KEY}).search(INFO)).result;
 assert.equal(await classify(async()=>response(401,{error:{code:'unauthorized'}})),'auth');
 assert.equal(await classify(async()=>response(429,{error:{code:'quota_exceeded'}})),'quota');
 assert.equal(await classify(async()=>{throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ENOTFOUND'}})}),'network');
 assert.equal(await classify(async()=>{throw new Error('net::ERR_NAME_NOT_RESOLVED')}),'network');
 assert.equal(await classify(async(url,init)=>new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(Object.assign(new Error('timeout'),{name:'TimeoutError'}))))),'network');
 assert.equal(await classify(async()=>response(403,'<html>blocked</html>','text/html')),'blocked');
 assert.equal(await classify(async()=>response(200,'<html>Access to this site is restricted</html>','text/html')),'blocked');
 assert.equal(await classify(async()=>response(200,{status:true,subtitles:[]})),'not-found');
 assert.equal((await PROVIDERS.createSubdl({request,getKey:()=>''}).search(INFO)).result,'no-key');
 ok('errors: 401 auth, 429 quota, DNS/refused/timeout network, 403 or an HTML page blocked, empty not-found, no key');
 // The proxy base: tried after a direct network failure, in both forms.
 for(const [proxy,expect] of [['https://relay.example/','https://relay.example/https://api.subdl.com/'],['https://relay.example/fetch?u={url}','https://relay.example/fetch?u='+encodeURIComponent('https://api.subdl.com/')]]){
  const seen=[];
  const r=PROVIDERS.createRequester({getProxy:()=>proxy,fetcher:async(url)=>{seen.push(url);if(url.startsWith('https://api.subdl.com'))throw new TypeError('fetch failed');return response(200,subdlAnswer(FAKE_KEY))}});
  const res=await PROVIDERS.createSubdl({request:r,getKey:()=>FAKE_KEY}).search(INFO);
  assert.equal(res.result,'ok');assert(seen[1].startsWith(expect),seen[1]);
 }
 ok('proxy base: used after a direct network failure, as a prefix or with {url}');
}
{
 // OpenSubtitles: sorted lower-case query, Api-Key + User-Agent, sign-in token and base_url for downloads.
 const calls=[];
 const fetcher=async(url,init)=>{calls.push({url,init});
  if(url.startsWith('https://api.opensubtitles.com/api/v1/subtitles'))return response(200,{total_count:2,data:[
   {id:'1',type:'subtitle',attributes:{language:'ar',release:'Breaking.Bad.S01E01.WEB',fps:23.976,hearing_impaired:false,machine_translated:false,download_count:500,feature_details:{season_number:1,episode_number:1},files:[{file_id:111,file_name:'bb.s01e01.srt'}]}},
   {id:'2',type:'subtitle',attributes:{language:'en',release:'Breaking.Bad.S01E02',feature_details:{season_number:1,episode_number:2},files:[{file_id:222,file_name:'x.srt'}]}}]});
  if(url==='https://api.opensubtitles.com/api/v1/login')return response(200,{token:'jwt-'+FAKE_OS_KEY.slice(0,8),base_url:'vip-api.opensubtitles.com',user:{allowed_downloads:100}});
  if(url==='https://vip-api.opensubtitles.com/api/v1/download')return response(200,{link:'https://www.opensubtitles.com/download/abc/bb.srt',remaining:99});
  if(url.startsWith('https://www.opensubtitles.com/download/'))return response(200,SRT_AR,'application/x-subrip');
  return response(404,{});};
 const os1=PROVIDERS.createOpenSubtitles({request:PROVIDERS.createRequester({fetcher}),getKey:()=>FAKE_OS_KEY,getLogin:()=>({username:'sami',password:'pw'}),userAgent:'KINAN Browser v0.9.112'});
 const found=await os1.search(INFO);
 const u=new URL(calls[0].url);
 assert.deepEqual([...u.searchParams.keys()],['episode_number','languages','query','season_number','type']);
 assert.equal(u.search,'?episode_number=1&languages=ar%2Cen&query=breaking+bad&season_number=1&type=episode');
 assert.equal(calls[0].init.headers['Api-Key'],FAKE_OS_KEY);assert.equal(calls[0].init.headers['User-Agent'],'KINAN Browser v0.9.112');
 assert.deepEqual(found.candidates.map(c=>c.fileId),['111']);
 const got=await os1.download(found.candidates[0]);
 assert.equal(got.result,'ok');
 const dl=calls.find(c=>c.url.endsWith('/download'));
 assert(dl.url.startsWith('https://vip-api.opensubtitles.com'),'downloads go to the base_url the sign-in named');
 assert(String(dl.init.headers.Authorization).startsWith('Bearer jwt-'));assert.deepEqual(JSON.parse(dl.init.body),{file_id:111});
 const quota=PROVIDERS.createOpenSubtitles({request:PROVIDERS.createRequester({fetcher:async(url)=>url.endsWith('/download')?response(406,{message:'You have downloaded your allowed 5 subtitles'}):response(404,{})}),getKey:()=>FAKE_OS_KEY});
 assert.equal((await quota.download({fileId:'1'})).result,'quota');
 ok('OpenSubtitles: sorted lower-case query, Api-Key and User-Agent, user sign-in token and base_url, 406 quota');
}
{
 // Fallback between providers, and the status words.
 const fake=(id,result,candidates=[])=>({id,search:async()=>({result,candidates}),download:async()=>({result:'ok',bytes:SRT_AR})});
 let r=await PROVIDERS.searchAll([fake('subdl','network'),fake('opensubtitles','ok',[{id:'o1',lang:'ar',release:'x',episode:1}])],INFO);
 assert.equal(r.status,'found');assert.equal(r.provider,'opensubtitles');assert.deepEqual(r.report,[{provider:'subdl',result:'network'},{provider:'opensubtitles',result:'ok'}]);
 assert.equal((await PROVIDERS.searchAll([fake('subdl','network'),fake('opensubtitles','blocked')],INFO)).status,'unreachable');
 assert.equal((await PROVIDERS.searchAll([fake('subdl','network'),fake('opensubtitles','not-found')],INFO)).status,'not-found-partial');
 assert.equal((await PROVIDERS.searchAll([fake('subdl','not-found'),fake('opensubtitles','not-found')],INFO)).status,'not-found');
 assert.equal((await PROVIDERS.searchAll([fake('subdl','no-key'),fake('opensubtitles','no-key')],INFO)).status,'no-key');
 assert.equal((await PROVIDERS.searchAll([{id:'subdl',search:async()=>{throw new Error('net::ERR_CONNECTION_RESET')}},fake('opensubtitles','not-found')],INFO)).report[0].result,'network');
 ok('provider fallback: SubDL unreachable -> OpenSubtitles; unreachable, not-found, not-found-partial and no-key told apart');
}
{
 // resolveSubtitles: Arabic preferred; an English file is returned at once and marked for translation (the page asks
 // for it a batch at a time); the cache; nothing secret on disk.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-subs-'));
 const cache=SUBS.createCache(dir);
 const translator={available:(f,t)=>f==='en'&&t==='ar',translate:async()=>{throw new Error('not here')}};
 const statuses=[];
 const enOnly={id:'subdl',search:async()=>({result:'ok',candidates:[{id:'e1',provider:'subdl',lang:'en',release:'BB.S01E01.WEB?api_key='+FAKE_KEY,season:1,episode:1,episodeFrom:1,episodeEnd:1}]}),download:async()=>({result:'ok',bytes:SRT_EN})};
 const r=await SUBS.resolveSubtitles({providers:[enOnly],info:INFO,duration:2700,translator,cache,onStatus:s=>statuses.push(s),secrets:[FAKE_KEY]});
 assert.equal(r.status,'found');assert.equal(r.lang,'en');assert.equal(r.translate,true);assert.deepEqual(r.cues.map(c=>c.text),['Hello','Goodbye']);
 assert.deepEqual(statuses,['searching']);
 assert(!r.release.includes(FAKE_KEY));
 const again=await SUBS.resolveSubtitles({providers:[{id:'subdl',search:async()=>{throw new Error('must not search')}}],info:INFO,duration:2700,translator,cache});
 assert.equal(again.cached,true);assert.equal(again.cues[0].text,'Hello');assert.equal(again.translate,true);
 const onDisk=fs.readdirSync(dir).map(n=>fs.readFileSync(path.join(dir,n),'utf8')).join('');
 assert(!onDisk.includes(FAKE_KEY)&&!/api_key=/.test(onDisk),'nothing secret in the cache');
 // Without a translator the English file is shown as English.
 const r2=await SUBS.resolveSubtitles({providers:[enOnly],info:{...INFO,episode:2},duration:2700,translator:{available:()=>false},cache});
 assert.equal(r2.lang,'en');assert.equal(r2.translate,false);
 // The stored file is used again: no second download from a site with a daily allowance, translated once it can be,
 // and its release is known so "try the next one" does not fetch it again.
 assert.equal(again.id,'e1','the stored file keeps its release');
 const noSite={id:'subdl',search:async()=>{throw new Error('must not search')}};
 const kept=await SUBS.resolveSubtitles({providers:[noSite],info:{...INFO,episode:2},duration:2700,translator:{available:()=>false},cache});
 assert.equal(kept.cached,true);assert.equal(kept.lang,'en');assert.equal(kept.id,'e1');assert.equal(kept.translate,false);
 assert.equal((await SUBS.resolveSubtitles({providers:[noSite],info:{...INFO,episode:2},duration:2700,translator,cache})).translate,true);
 // A wrong cut (runs past the video) loses to a fitting one.
 const long=Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nمرحبا\n\n2\n01:10:00,000 --> 01:10:02,000\nطويل\n');
 const two={id:'subdl',search:async()=>({result:'ok',candidates:[{id:'w',lang:'ar',release:'NF.WEB-DL',episode:1,episodeFrom:1,episodeEnd:1},{id:'g',lang:'ar',release:'other',episode:1,episodeFrom:1,episodeEnd:1}]}),
  download:async c=>({result:'ok',bytes:c.id==='w'?long:SRT_AR})};
 const r3=await SUBS.resolveSubtitles({providers:[two],info:{...INFO,episode:3},duration:2700,translator,cache});
 assert.equal(r3.id,'g');assert.deepEqual(r3.rest,['w']);
 fs.rmSync(dir,{recursive:true,force:true});
 ok('resolve: English returned at once and marked for translation, cached per title (no key on disk), English kept without a translator, a wrong cut skipped');
}
{
 // The native-caption translation path in main: auto-detected direction, Arabic passes through, repeats cost nothing.
 const translator={available:(f,t)=>f==='en'&&t==='ar',calls:[],translate:async(texts,from)=>{translator.calls.push([from,texts.length]);return texts.map(t=>'ع:'+t)}};
 const svc=SUBS.createVideoSubtitlesService({getSettings:()=>({}),saveSettings:()=>true,secrets:{read:()=>({})},fetcher:async()=>response(404,''),translator,cacheDir:path.join(os.tmpdir(),'kinan-subs-x')});
 const out=await svc._.translateBatch([{id:'a',text:'Hello',from:'auto'},{id:'b',text:'مرحبا',from:'auto'},{id:'c',text:'Bonjour',from:'fr'},{id:'d',text:'Hi',from:'en'}]);
 assert.deepEqual(out.sort((x,y)=>x.id.localeCompare(y.id)),[{id:'a',text:'ع:Hello'},{id:'b',text:'مرحبا'},{id:'d',text:'ع:Hi'}]);
 await svc._.translateBatch([{id:'e',text:'Hello',from:'auto'}]);
 assert.deepEqual(translator.calls,[['en',2]],'one batch per language, repeats from memory');
 ok('caption translation in main: direction from the text, Arabic untouched, untranslatable skipped, repeats cached');
}
// ---------------------------------------------------------------- whole loop, secrets never reach the page
{
 // The real page script in a sandbox (linkedom + vm) driven by the real service, with a provider answer full of keys.
 const html='<!doctype html><html><head><script type="application/ld+json">{"@type":"TVEpisode","episodeNumber":1,"partOfSeason":{"seasonNumber":1},"partOfSeries":{"name":"Breaking Bad"}}</script></head><body><video></video></body></html>';
 const {document}=parseHTML(html);
 const video=document.querySelector('video');const vs={t:0};
 Object.defineProperties(video,{currentTime:{get:()=>vs.t},duration:{value:2700},readyState:{value:4},paused:{value:false},textTracks:{value:[]},mediaKeys:{value:{}},currentSrc:{value:''}});
 video.getBoundingClientRect=()=>({left:0,top:0,width:1280,height:720});
 const location={href:'https://tv.example.org/watch/bb-1x01',origin:'https://tv.example.org'};
 const sandbox={document,location,URL,setTimeout,clearTimeout,setInterval,clearInterval,Promise,JSON,Math,Date,Map,Set,Float64Array,Float32Array,Array,Object,String,Number,
  requestAnimationFrame:()=>0,addEventListener(){},console};
 sandbox.window=sandbox;vm.createContext(sandbox);
 const codes=[];
 const wc={id:7,isDestroyed:()=>false,getURL:()=>location.href,executeJavaScriptInIsolatedWorld:async(world,[{code}])=>{assert.equal(world,PAGE.WORLD);codes.push(code);return vm.runInContext(code,sandbox)}};
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-subs-loop-'));
 let store={secrets:''};
 // The async safeStorage API (owner 2026-12-07; the fake throws on the deprecated sync calls).
 const safeStorage=require('./fake-safe-storage.js').fakeSafeStorage();
 const secrets=SUBS.createSecretStore({safeStorage,getBlob:()=>store.secrets,setBlob:b=>{store={...store,secrets:b};return true}});
 assert.deepEqual(await secrets.write({subdlKey:FAKE_KEY,osKey:FAKE_OS_KEY,osUser:'sami',osPassword:'pw-'+FAKE_KEY.slice(0,6)}),{ok:true});
 assert(!store.secrets.includes(FAKE_KEY)&&!Buffer.from(store.secrets,'base64').toString().includes(FAKE_KEY),'the saved blob is encrypted');
 assert.equal(secrets.read().subdlKey,FAKE_KEY);
 const fetchCalls=[];
 const svc=SUBS.createVideoSubtitlesService({getSettings:()=>store,saveSettings:next=>{store={...next,secrets:store.secrets};return true},secrets,
  fetcher:async(url,init)=>{fetchCalls.push(url);
   if(url.startsWith('https://api.subdl.com/api/v2/subtitles/search'))return response(200,subdlAnswer(FAKE_KEY));
   if(url.startsWith('https://dl.subdl.com/subtitle/BBB/F11'))return response(200,SRT_AR,'application/x-subrip');
   return response(404,{})},
  translator:{available:()=>true,translate:async t=>t},cacheDir:dir,labels:()=>({__lang:'ar',vsubTitle:'الترجمة'})});
 await svc.scan([wc]);
 const engine=sandbox.__kinanSubs;assert(engine,'installed');
 // A few seconds of "playback" for the no-captions request (the engine's own 500 ms housekeeping runs meanwhile).
 engine._.S.playSince=Date.now()-5000;
 const until=async(test,ms=4000)=>{const end=Date.now()+ms;while(Date.now()<end){if(test())return true;await new Promise(r=>setTimeout(r,50))}return false};
 assert(await until(()=>engine._.S.mode==='provider'),'the file reached the page: '+engine._.S.status);
 assert.equal(engine._.S.status,'provider-ar');assert.equal(engine._.S.cues.cues.length,2);assert.equal(engine._.S.release,'Breaking.Bad.S01E01.720p.WEB-DL');
 vs.t=1.5;engine._.tick();assert.equal(engine._.S.box.textContent,'مرحبا');
 // Hand correction from the page is saved per title.
 engine._.nudge(0.1);assert(await until(()=>store.offsets&&store.offsets['tv:breaking bad:s1e1']));
 assert.equal(store.offsets['tv:breaking bad:s1e1'].offset,0.1);
 assert(codes.some(c=>/__kinanSubs\.load\(\{.*"media":\d/s.test(c)),'the file is sent with the video it was asked for');
 const everything=codes.join('\n');
 for(const secret of [FAKE_KEY,FAKE_OS_KEY,'pw-'+FAKE_KEY.slice(0,6)])assert(!everything.includes(secret),'a secret crossed into the page');
 assert(!/api_key|Authorization|Api-Key|subdlKey|osKey|osPassword/.test(everything),'no key field crossed into the page');
 assert(fetchCalls.some(u=>u.startsWith('https://api.subdl.com'))&&!fetchCalls.some(u=>u.includes(FAKE_KEY)),'v2 and the file link never carry the key in the address');
 svc.stop();
 // Settings: keys go in, never out.
 const handlers={};
 require('../electron/subtitles/video-subtitles-ipc.js').registerVideoSubtitlesIpc({handle:(name,fn)=>{handlers[name]=fn},getSettings:()=>store,saveSettings:next=>{store={...next,secrets:store.secrets};return true},secrets,getService:()=>svc,liveContents:()=>null});
 const p={tabs:[],activeId:0};
 const answers=[await handlers['video-subtitles-settings'](p),await handlers['video-subtitles-set'](p,{subdlKey:FAKE_KEY+'2',fontSize:'large'})];
 const text=JSON.stringify(answers);
 assert(!text.includes(FAKE_KEY)&&!text.includes(FAKE_OS_KEY)&&!text.includes(store.secrets.slice(0,16))&&!/"secrets"/.test(text),'Settings never receives a key or the blob');
 assert.equal(answers[1].settings.subdlKeySet,true);assert.equal(answers[1].settings.fontSize,'large');assert.equal(secrets.read().subdlKey,FAKE_KEY+'2');
 const noEnc=SUBS.createSecretStore({safeStorage:require('./fake-safe-storage.js').fakeSafeStorage({available:false}),getBlob:()=>'',setBlob:()=>true});
 assert.deepEqual(await noEnc.write({subdlKey:FAKE_KEY}),{ok:false,error:'no-encryption'},'no OS encryption: not saved in plain text');
 // Linux basic_text (a fixed key) counts as no protection either.
 const weak=SUBS.createSecretStore({safeStorage:require('./fake-safe-storage.js').fakeSafeStorage({backend:process.platform==='linux'?'basic_text':'gnome_libsecret'}),getBlob:()=>'',setBlob:()=>true});
 if(process.platform==='linux')assert.deepEqual(await weak.write({subdlKey:FAKE_KEY}),{ok:false,error:'no-encryption'},'basic_text: not saved');
 // A restart: the stored blob reads once main has decrypted it, and a save keeps the other keys.
 {const fresh=require('./fake-safe-storage.js').fakeSafeStorage();await require('../electron/safe-storage-check.js').prepareEncryption(fresh);
  const blob=store.secrets;let kept=blob;const again=SUBS.createSecretStore({safeStorage:fresh,getBlob:()=>kept,setBlob:b=>{kept=b;return true}});
  await require('../electron/safe-crypto.js').warm(fresh,[blob]);assert.equal(again.read().osUser,'sami');
  assert.deepEqual(await again.write({osKey:'x'}),{ok:true});assert.equal(again.read().subdlKey,FAKE_KEY+'2','a save keeps the other keys');}
 const policy=require('../electron/channel-policy.js');const P=policy.POLICY||policy;
 assert.equal((P['video-subtitles-set']||P.POLICY?.['video-subtitles-set']).private,'deny');
 fs.rmSync(dir,{recursive:true,force:true});
 ok('whole loop: the real page script driven by the service; cues and a release name reach the page, no key, header or blob ever does; Settings learns only "saved"; private windows refused');
}
{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-subs-parallel-'));
 try{
  const svc=SUBS.createVideoSubtitlesService({getSettings:()=>({enabled:true}),saveSettings:()=>true,
   secrets:{read:()=>({})},cacheDir:dir});
  let slowStarts=0,quickInstalls=0,release;
  const pending=new Promise(resolve=>{release=resolve});
  const slow={id:1,isDestroyed:()=>false,getURL:()=>'https://example.test/movie',
   executeJavaScriptInIsolatedWorld:()=>{slowStarts++;return pending}};
  const quick={id:2,isDestroyed:()=>false,getURL:()=>'https://example.test/other',
   executeJavaScriptInIsolatedWorld:async(_world,[{code}])=>{
    if(code.includes('__kinanSubs.install('))quickInstalls++;
    return code.includes('__kinanSubs.next(')?{alive:false}:true;
   }};
  const scan=svc.scan([slow,quick]);await svc.scan([slow]);
  await new Promise(setImmediate);
  assert.equal(quickInstalls,1,'a slow page does not block or duplicate another installation');
  assert.equal(slowStarts,1,'a repeated timer tick does not reinject into a pending page');
  release(false);await scan;svc.stop();
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 ok('subtitle installation is independent per page, with repeat scans deduplicated');
}
// ---------------------------------------------------------------- 2026-11-29: «الترجمة تتأخر» and films/series
{
 // Translation never waits for the whole file or track: a few lines are out at a time, the playhead's first, so a seek
 // is answered next (measured before: 43 s for a 1500-line file, 15 s after a seek in a site track).
 const cues=[];for(let i=0;i<1500;i++)cues.push({id:i,start:5+i*4,end:5+i*4+3,text:'Line number '+i});
 const near=(batch,at,byId)=>assert(Math.abs(byId(batch[0].id)-at)<=6,'the playhead goes first: '+byId(batch[0].id)+' for '+at);
 for(const kind of ['file','track']){
  const env=pageEnv('','https://tv.example.org/watch/9',{tracks:kind==='track'?[fakeTrack('en',cues,'showing')]:[],duration:6100});
  const S=env.engine._.S;env.state.currentTime=3001;
  if(kind==='track')env.engine._.housekeeping();
  else{env.engine._.housekeeping();assert(env.engine.load({cues,lang:'en',translate:true,source:'provider-translated',manual:0}));env.engine._.housekeeping()}
  const startOf=id=>kind==='file'?cues[id].start:+String(id).slice(1).split(':')[0];
  const first=env.engine._.take().translate;
  assert(first.length>0&&first.length<=24&&!S.outbox.length,kind+': a small batch at a time, '+(first.length+S.outbox.length)+' asked at once');
  near(first,3000,startOf);
  env.engine._.housekeeping();assert.equal(env.engine._.take().translate.length,0,kind+': nothing more while one batch is out');
  env.engine._.tick();assert(S.box.querySelector('.line.wait'),kind+': a line without its translation yet shows dimmed');
  env.state.currentTime=500;
  env.engine.translated(first.map(x=>({id:x.id,text:'سطر'})));
  const second=env.engine._.take().translate;assert(second.length,kind+': the next batch goes as soon as one is answered');near(second,500,startOf);
  // The whole file or track is still translated ahead, batch by batch.
  let batch=second,total=first.length;
  while(batch.length){total+=batch.length;env.engine.translated(batch.map(x=>({id:x.id,text:'سطر'})));batch=env.engine._.take().translate}
  assert.equal(total,1500,kind+': everything gets translated in the end');
 }
 // A batch that never comes back (the engine failed) does not stop the rest.
 const env=pageEnv('','https://tv.example.org/watch/9',{tracks:[fakeTrack('en',cues,'showing')]});
 env.engine._.housekeeping();const lost=env.engine._.take().translate;
 env.engine._.S.flightAt-=60000;env.engine._.housekeeping();
 const after=env.engine._.take().translate;assert(after.length&&!after.some(x=>lost.some(y=>y.id===x.id)),'the queue moves on');
 // The service no longer translates the whole file before showing it.
 let calls=0;
 const r=await SUBS.resolveSubtitles({providers:[{id:'subdl',search:async()=>({result:'ok',candidates:[{id:'e1',lang:'en',release:'x',season:1,episode:1,episodeFrom:1,episodeEnd:1}]}),download:async()=>({result:'ok',bytes:SRT_EN})}],
  info:INFO,duration:2700,translator:{available:()=>true,translate:async t=>{calls++;return t}},cache:null});
 assert.equal(calls,0,'no whole-file translation up front');assert.equal(r.translate,true);assert.equal(r.cues[0].text,'Hello');
 ok('translation delay: 24 lines out at a time, the playhead first (after a seek too), a lost batch skipped, a file shown without waiting for its whole translation');
}
{
 // A site whose cue list slides (HLS): same count, other cues.
 const track=fakeTrack('ar',[{start:1,end:2,text:'أول'},{start:3,end:4,text:'ثان'}]);
 const env=pageEnv('','https://tv.example.org/live',{tracks:[track]});env.engine._.housekeeping();
 track.cues.shift();track.cues.push({startTime:5,endTime:6,text:'ثالث'});env.engine._.housekeeping();
 env.state.currentTime=5.5;env.engine._.tick();assert.equal(shownText(env),'ثالث');
 // An episode change that only moves the query or the hash (same <video>, same source) is another video.
 for(const [a,b] of [['https://tv.example.org/watch?ep=1','https://tv.example.org/watch?ep=2'],['https://www.youtube.com/watch?v=aaa','https://www.youtube.com/watch?v=bbb'],['https://tv.example.org/#/show/1','https://tv.example.org/#/show/2']]){
  const e=pageEnv('',a);e.engine._.housekeeping();const m=e.engine._.S.media;
  e.win.location.href=a+(a.includes('#')?'':'&t=90');e.engine._.housekeeping();assert.equal(e.engine._.S.media,m,'a time stamp is not another video');
  e.win.location.href=b;e.engine._.housekeeping();assert.notEqual(e.engine._.S.media,m,'another episode: '+b);
 }
 ok('sliding cue lists are re-read; ?ep=, ?v= and #/ episode changes are seen');
}
{
 // The hand correction (±). It wins over the auto-sync (before: the fit was added on top of it), the whole correction
 // is what is saved, and it is saved and restored for a site's own track too.
 const cues=[];let at=5;for(let i=0;i<300;i++){at+=1.5+rnd()*6;cues.push({id:i,start:at,end:at+1.4,text:'سطر '+i})}
 const env=pageEnv('','https://tv.example.org/watch/5'),S=env.engine._.S;env.engine._.housekeeping();
 env.engine.load({cues,lang:'ar',manual:2});
 S.refs=cues.slice(0,60).map(c=>c.start+2);S.fitAt=0;env.engine._.syncRound();
 env.state.currentTime=cues[10].start+2.05;env.engine._.tick();assert.equal(shownText(env),'سطر 10','a saved +2 s stays +2 s, not +4 s');
 const fitted=pageEnv('','https://tv.example.org/watch/6'),F=fitted.engine._.S;fitted.engine._.housekeeping();
 fitted.engine.load({cues,lang:'ar',manual:0});F.refs=cues.slice(0,60).map(c=>c.start+2);F.fitAt=0;fitted.engine._.syncRound();
 fitted.engine._.take();fitted.engine._.nudge(0.3);
 const act=fitted.engine._.take().actions.find(a=>a.type==='offset');assert(Math.abs(act.offset-2.3)<0.05,'the whole correction is saved: '+act.offset);
 const again=pageEnv('','https://tv.example.org/watch/7');again.engine._.housekeeping();
 again.engine.load({cues,lang:'ar',manual:1.2,timing:{scale:25/23.976,offset:0}});assert(Math.abs(again.engine._.S.timing.scale-25/23.976)<1e-6);
 assert.deepEqual(SUBS.applyPatch({},{offset:{key:'tv:x:s1e1',offset:2.3,scale:1.04271}}).offsets['tv:x:s1e1'],{offset:2.3,scale:1.04271});
 const track=pageEnv('','https://tv.example.org/watch/8',{tracks:[fakeTrack('ar',[{start:10,end:12,text:'مرحبا'}])]});
 track.engine._.housekeeping();const asked=track.engine._.take();assert(asked.needOffset,'the saved correction is asked for');
 assert.equal(track.engine._.take().needOffset,null,'once');
 track.engine.savedOffset({media:asked.needOffset.media,manual:3});track.state.currentTime=13.5;track.engine._.tick();assert.equal(shownText(track),'مرحبا');
 ok('hand correction: wins over the auto-sync, saved whole (with the frame-rate scale), restored for site tracks');
}
{
 // The ± buttons: reachable again after the chip fades, never invisible and clickable, not offered where they cannot
 // work (captions the player draws itself), and the shortcut named in their tooltip.
 const env=pageEnv('','https://tv.example.org/watch/8',{tracks:[fakeTrack('ar',[{start:1,end:2,text:'مرحبا'}])]});
 let move=null;const add=env.document.addEventListener.bind(env.document);env.document.addEventListener=(type,fn,o)=>{if(type==='pointermove')move=fn;add(type,fn,o)};
 env.engine.install({siteOn:true});const S=env.engine._.S;clearInterval(S.housekeep);
 const css=S.root.querySelector('style').textContent;
 assert(/\.chip\{[^}]*pointer-events:none/.test(css)&&/\.chip\.on\{[^}]*pointer-events:auto/.test(css),'a faded chip takes no clicks');
 assert(/Alt\+\[/.test(S.chip.querySelector('[data-act="minus"]').title)&&/Alt\+\]/.test(S.chip.querySelector('[data-act="plus"]').title));
 clearTimeout(S.chipTimer);S.chip.classList.remove('on');move({clientX:600,clientY:300});
 assert(S.chip.classList.contains('on'),'moving the pointer over the video brings it back');clearTimeout(S.chipTimer);
 const dom=pageEnv('<div class="player-timedtext"><span>Hello there my friend</span></div>','https://www.netflix.com/watch/1');
 dom.engine._.housekeeping();dom.engine._.nudge(0);
 assert(dom.engine._.S.chip.querySelector('[data-act="toggle"]')&&!dom.engine._.S.chip.querySelector('[data-act="plus"]'),'no ± for player-drawn captions');
 clearTimeout(dom.engine._.S.chipTimer);
 // <video> in fullscreen is the top layer: only a popover can be drawn above it.
 let shown=0;const full=pageEnv('','https://tv.example.org/watch/8',{tracks:[fakeTrack('ar',[{start:1,end:2,text:'مرحبا'}])]});
 full.engine._.housekeeping();const F=full.engine._.S;F.host.showPopover=()=>{shown++};F.host.hidePopover=()=>{};
 let fs_=full.video;Object.defineProperty(full.document,'fullscreenElement',{get:()=>fs_});
 full.engine._.placeHost();assert.equal(F.host.getAttribute('popover'),'manual');assert.equal(shown,1);
 fs_=null;full.engine._.placeHost();assert.equal(F.host.getAttribute('popover'),null);clearTimeout(F.chipTimer);
 ok('± chip: comes back on pointer move, takes no clicks when faded, names its shortcuts, absent for player-drawn captions; subtitles stay over a fullscreen <video>');
}
{
 // Film and series names as streaming sites write them. [title, wanted type|name|season|episode|year, url, extra head]
 const cases=[
  ['Breaking.Bad.S01E02.720p.WEB-DL','tv|Breaking Bad|1|2|'],
  ['Oppenheimer (2023) - MovieBox','movie|Oppenheimer|||2023'],
  ['Inception 2010 Full Movie HD','movie|Inception|||2010'],
  ['مشاهدة فيلم Oppenheimer 2023 مترجم اون لاين','movie|Oppenheimer|||2023'],
  ['فيلم ولاد رزق 2024 كامل HD','movie|ولاد رزق|||2024'],
  ['مسلسل الهيبة الموسم الثاني الحلقة الخامسة','tv|الهيبة|2|5|'],
  ['مسلسل باب الحارة الموسم الأول الحلقة 12','tv|باب الحارة|1|12|'],
  ['مسلسل قيامة عثمان الموسم السادس الحلقة الحادية والعشرون مترجمة','tv|قيامة عثمان|6|21|'],
  ['Naruto Ep 15 English Sub','tv|Naruto||15|'],
  ['Dark','tv|Dark|2|5|','https://x.example/series/dark/season-2/episode-5'],
  ['Dark','tv|Dark|2|5|','https://x.example/watch/dark-s02e05'],
  ['Dark S02E06','tv|Dark|2|6|','https://x.example/watch/6','<meta property="og:title" content="Dark">'],
  ['Dark S02E05','tv|Dark|2|5|','','<script type="application/ld+json">{"@type":"TVSeries","name":"Dark"}</script>'],
  ['Dark S02E05','tv|Dark|2|5|','','<script type="application/ld+json">{"@type":"VideoObject","name":"Dark S02E05 1080p"}</script>'],
  ['Netflix','','https://www.netflix.com/watch/1'],
  // Names that must stay as they are.
  ['Blade Runner 2049','movie|Blade Runner 2049|||'],['Wonder Woman 1984','movie|Wonder Woman 1984|||'],['1917 (2019)','movie|1917|||2019'],
  ['Born Free','movie|Born Free|||'],['فيلم الرجل الرابع','movie|الرجل الرابع|||'],['Concert 1920x1080','movie|Concert 1920x1080|||'],["Ocean's 11",'movie|Ocean\'s 11|||'],
  ['Mr. Robot','movie|Mr. Robot|||']
 ];
 const wrong=[];
 for(const [title,want,url,head] of cases){
  const {document}=parseHTML('<!doctype html><html><head><title>'+title+'</title>'+(head||'')+'</head><body></body></html>');
  const g=identifyVideo(document,url||'https://x.example/watch/1');
  const name=g.show||g.title,got=name?[g.type,name,g.season??'',g.episode??'',g.year??''].join('|'):'';
  if(got!==want)wrong.push(title+' -> '+got+' (wanted '+want+')');
 }
 assert.deepEqual(wrong,[]);
 assert.equal(titleKey({type:'tv',show:'Dark',season:null,episode:null}),'','a series without its episode number is never searched or cached as one episode');
 ok('names: '+cases.length+' film and series titles (Arabic ordinals, site suffixes, release dots, episode in the address, stale og:title)');
}
// ---------------------------------------------------------------- source checks
{
 const page=PAGE.pageScript();
 new Function(page);
 assert(!/api_key|Authorization|Api-Key|subdl\.com|opensubtitles\.com|subdlKey|osKey|osPassword|secrets/.test(page),'the page script knows nothing of providers or keys');
 // Settings, the shell and the page get no key: ui code never reads one back.
 const ui=read('ui/app-video-subtitles.js');
 assert(!/\.subdlKey\b|\.osKey\b|\.osPassword\b/.test(ui.replace(/patch\[[^\]]+\]/g,'')),'the shell never reads a key value');
 assert(read('ui/index.html').indexOf('app.js')<read('ui/index.html').indexOf('app-video-subtitles.js'));
 assert(read('scripts/build-web-preview.js').includes("'app-video-subtitles.js'"));
 const main=read('electron/main.js');
 assert(/if\(p\.private\|\|p\.win\.isDestroyed\(\)\)continue;/.test(main),'private windows are never scanned');
 assert(main.includes("registerVideoSubtitlesIpc({handle,"));
 // No key-like literal anywhere in the repository's sources, docs and fixtures; no live key either (when one is set).
 // A source ZIP from GitHub has no .git (BUILD_EXE runs this there, owner 2026-12-08): list the files by walking the tree.
 const walk=(dir,rel='')=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.name==='.git'||e.name==='node_modules'?[]:e.isDirectory()?walk(path.join(dir,e.name),rel+e.name+'/'):[rel+e.name]);
 let listed;try{listed=execFileSync('git',['ls-files','--cached','--others','--exclude-standard'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).split('\n')}catch{listed=walk(root)}
 const tracked=listed
  .filter(f=>/\.(js|json|md|html|css|cmd|bat|txt|yml|yaml|ps1)$/.test(f)&&!f.startsWith('node_modules/')&&!f.startsWith('vendor/')&&!f.startsWith('assets/adblock/')&&!f.startsWith('web-preview/dist/')&&!f.startsWith('build/'));
 const live=[process.env.SUBDL_API_KEY,process.env.OPENSUBTITLES_API_KEY].filter(v=>v&&v.length>=12&&!/^[A-Z_]+$/.test(v));
 const bad=[];
 for(const f of tracked){
  let text;try{text=fs.readFileSync(path.join(root,f),'utf8')}catch{continue}
  if(text.length>3e6)continue;
  for(const m of text.matchAll(/(?:api_key=|Api-Key['"]?\s*[:=]\s*['"]|Bearer\s+|subdlKey['"]?\s*:\s*['"]|osKey['"]?\s*:\s*['"])([A-Za-z0-9_-]{16,})/g))if(!/^(?:example|your|xxx)/i.test(m[1]))bad.push(f+': '+m[0].slice(0,14)+'…');
  for(const key of live)if(text.includes(key))bad.push(f+': contains the live key');
 }
 assert.deepEqual(bad,[],'key-like literals in the repository');
 ok('sources: page script has no provider or key words, shell never reads a key, private windows skipped, '+tracked.length+' files scanned for key-like literals'+(live.length?' and the live key':''));
}
console.log('PASS video subtitles: '+results.length+' groups.');
process.exit(0);
})().catch(error=>{console.error(error);process.exit(1)});

// A zip with stored (uncompressed) entries, enough for yauzl.
function makeZip(entries){
 const locals=[],centrals=[];let offset=0;
 for(const [name,data] of entries){
  const nameBuf=Buffer.from(name),crc=zlib.crc32(data);
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0,6);local.writeUInt16LE(0,8);
  local.writeUInt32LE(0,10);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(nameBuf.length,26);local.writeUInt16LE(0,28);
  locals.push(local,nameBuf,data);
  const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0,8);central.writeUInt16LE(0,10);
  central.writeUInt32LE(0,12);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(nameBuf.length,28);
  central.writeUInt16LE(0,30);central.writeUInt16LE(0,32);central.writeUInt16LE(0,34);central.writeUInt16LE(0,36);central.writeUInt32LE(0,38);central.writeUInt32LE(offset,42);
  centrals.push(central,nameBuf);
  offset+=30+nameBuf.length+data.length;
 }
 const cd=Buffer.concat(centrals),end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...locals,cd,end]);
}
