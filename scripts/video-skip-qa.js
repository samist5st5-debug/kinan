'use strict';
// KINAN internal video-skip regression tests; no YouTube/SponsorBlock network traffic.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const V=require('../electron/video-skip.js');
const sample='dQw4w9WgXcQ';
(async()=>{
  assert.equal(V.youtubeVideoId('https://www.youtube.com/watch?v='+sample),sample);
  assert.equal(V.youtubeVideoId('https://youtube.com/watch?v='+sample),sample);
  assert.equal(V.youtubeVideoId('https://m.youtube.com/watch?v='+sample+'&list=abc'),sample);
  for(const url of ['http://www.youtube.com/watch?v='+sample,
    'https://youtube.com.evil.test/watch?v='+sample,
    'https://www.youtube.com/shorts/'+sample,
    'https://www.youtube-nocookie.com/watch?v='+sample,
    'https://www.youtube-nocookie.com/embed/'+sample,
    'https://www.youtube.com/embed/'+sample,
    'https://www.youtube.com/watch?v=invalid'])assert.equal(V.youtubeVideoId(url),'');
  const defaults=V.normalize(null);
  assert.equal(defaults.enabled,true);
  assert.equal(defaults.modes.sponsor,'auto');
  assert.equal(defaults.modes.intro,'auto');
  assert.equal(defaults.modes.filler,'off');
  assert.equal(defaults.notify,true);
  assert.deepEqual(defaults.stats,{segments:0,seconds:0});
  const hostile=V.normalize({enabled:'false',modes:{sponsor:'DROP TABLE',unknown:'auto'},excludedChannels:['bad','UC'+'a'.repeat(22),'UC'+'a'.repeat(22)],
   stats:{segments:-120,seconds:1e14}});
  assert.equal(hostile.enabled,true);
  assert.equal(hostile.modes.sponsor,'auto');
  assert.deepEqual(hostile.excludedChannels,['UC'+'a'.repeat(22)]);
  assert.equal(hostile.stats.segments,0);
  assert.equal(hostile.stats.seconds,1000000000);
  assert.deepEqual(V.parseResponse([{videoID:'not-the-video',segments:[{segment:[0,12],category:'sponsor'}]}],sample),[]);
  assert.equal(V.sanitizeSegment({segment:[20,10],category:'sponsor'}),null);
  assert.equal(V.sanitizeSegment({segment:[5,6],category:'sponsor',actionType:'poi'}).actionType,'poi');
  assert.deepEqual(V.parseResponse([{videoID:sample,segments:[
    {segment:[5,16],category:'sponsor',UUID:'s1',actionType:'skip'},
    {segment:[100,40],category:'intro'},
    {segment:[30,39],category:'intro',UUID:'i1',actionType:'skip'}
  ]}],sample).map(s=>s.UUID),['s1','i1']);
  const started=V.applyPatch(defaults,{enabled:false,modes:{sponsor:'manual',filler:'auto'},notificationSeconds:6,notify:false});
  assert.equal(started.enabled,false);
  assert.equal(started.modes.sponsor,'manual');
  assert.equal(started.modes.filler,'auto');
  assert.equal(started.notificationSeconds,6);
  assert.equal(started.notify,false);
  const local=V.applyPatch(defaults,{addLocal:{videoId:sample,start:11,end:15,category:'sponsor'}});
  assert.equal(local.localSegments[sample].length,1);
  assert.equal(V.visibleSegments(sample,local,[{segment:[11,15],category:'sponsor',UUID:'server'}]).length,1);
  assert.equal(V.visibleSegments(sample,started,[{segment:[11,15],category:'sponsor'}]).length,1);
  assert.deepEqual(V.applyPatch(local,{reset:true}).localSegments,local.localSegments);
  assert.equal(V.applyPatch(local,{reset:true}).enabled,true);
  assert.equal(V.sanitizeSegment({segment:[12,12],category:'poi_highlight',actionType:'poi'}).segment[0],12,'point highlights have equal endpoints');
  assert.equal(V.sanitizeSegment({segment:[1,4],category:'unrecognized'}),null,'unknown categories cannot become automatic sponsor skips');
  const cleaned=V.applyPatch(local,{removeLocal:{videoId:sample,index:0}});
  assert.equal(cleaned.localSegments[sample],undefined,'removing the final local segment drops the empty video entry');
  const channel='UC'+'b'.repeat(22);
  assert.deepEqual(V.applyPatch(defaults,{excludeChannel:channel}).excludedChannels,[channel]);
  assert.deepEqual(V.applyPatch({excludedChannels:[channel]},{includeChannel:channel}).excludedChannels,[]);
  let requests=0,captured='';
  const response=[{videoID:sample,segments:[{segment:[2,7],category:'sponsor',UUID:'abc',actionType:'skip'}]},
    {videoID:'not-matched',segments:[{segment:[10,20],category:'sponsor'}]}];
  const fetcher=async(uri,opts)=>{
    requests++;captured=uri;
    assert.equal(opts.method,'GET');
    assert.equal(opts.credentials,'omit');
    return Response.json(response);
  };
  const client=V.createClient(fetcher);
  const result=await Promise.all([client.segments(sample,defaults),client.segments(sample,defaults)]);
  assert.equal(requests,1,'concurrent requests should dedupe');
  assert.equal(result[0].length,1);
  assert.equal(result[1][0].UUID,'abc');
  const prefix=crypto.createHash('sha256').update(sample).digest('hex').slice(0,4);
  assert(new URL(captured).pathname.endsWith('/'+prefix));
  assert(!captured.includes(sample),'video ID must not leak into URL');
  await client.segments(sample,defaults);
  assert.equal(requests,1,'cache should suppress duplicate requests');
  client.invalidate(sample);await client.segments(sample,defaults);assert.equal(requests,2,'explicit refresh invalidates this video only');
  const encoder=new TextEncoder(),limit=1024*1024;
  let earlyReads=0,earlyCancelled=false;
  const early=new ReadableStream({pull(){earlyReads++},cancel(){earlyCancelled=true}},{highWaterMark:0});
  await assert.rejects(V.createClient(async()=>new Response(early,{headers:{'content-length':String(limit+1)}})).segments(sample,defaults),
    /sponsorblock-oversize/);
  assert.equal(earlyReads,0,'an above-limit length is rejected without fetching body chunks');assert.equal(earlyCancelled,true);
  let issued=0,cancelled=false;
  const stream=new ReadableStream({pull(controller){
    issued++;
    controller.enqueue(new Uint8Array(limit/2));
   },cancel(){cancelled=true}},{highWaterMark:0});
  await assert.rejects(V.createClient(async()=>new Response(stream)).segments(sample,defaults),/sponsorblock-oversize/);
  assert.equal(issued,3,'an unknown-length stream is stopped at the first chunk over budget');assert.equal(cancelled,true);
  const example=[{videoID:sample,segments:[{segment:[1,2],category:'sponsor',UUID:'أ'}]}];
  const utf8=encoder.encode(JSON.stringify(example)),edge=utf8.indexOf(0xd8)+1;
  const split=new ReadableStream({start(controller){controller.enqueue(utf8.subarray(0,edge));controller.enqueue(utf8.subarray(edge));controller.close()}});
  assert.equal((await V.createClient(async()=>new Response(split)).segments(sample,defaults))[0].UUID,'أ','decoder retains a split UTF-8 character');
  const empty=V.createClient(async()=>({status:404,ok:false}));
  assert.deepEqual(await empty.segments(sample,defaults),[]);
  assert.deepEqual(await client.segments('invalid',defaults),[]);
  assert.deepEqual(await client.segments(sample,{enabled:false}),[]);
  // The page's own skip decision (page-preload.js): a manual segment never hides an automatic one it overlaps.
  {
    const preload=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','electron','page-preload.js'),'utf8').replace(/\r\n/g,'\n');
    const code=preload.slice(preload.indexOf('    function seekIfNeeded(){'),preload.indexOf('    function syncVideo(){'));
    const run=segments=>{
      const player={currentTime:0,duration:600,paused:false,seeking:false,playbackRate:1,closest:()=>null},notices=[],sent=[];
      const ctx={currentVideo:()=>player,videoId:sample,manualReturn:false,segments,handled:new Set(),offered:new Set(),
        settings:{enabled:true,modes:{sponsor:'auto',intro:'manual'}},document:{querySelector:()=>null},
        ipcRenderer:{send:(_channel,data)=>sent.push(data)},showNotice:(segment,skipped)=>notices.push((skipped?'skipped:':'offer:')+segment.UUID)};
      require('node:vm').createContext(ctx);require('node:vm').runInContext(code,ctx);
      return{player,notices,sent,at:t=>{player.currentTime=t;ctx.seekIfNeeded();return player.currentTime}};
    };
    const manual={UUID:'m',category:'intro',segment:[10,100]},auto={UUID:'a',category:'sponsor',segment:[30,40]};
    const later=run([manual,auto]);
    assert.equal(later.at(12),12,'the manual segment is only offered');
    assert.equal(later.at(31),40.05,'an automatic segment inside it is still skipped');
    assert.deepEqual(later.notices,['offer:m','skipped:a']);
    assert.equal(later.at(50),50);assert.deepEqual(later.notices,['offer:m','skipped:a'],'the offer is made once');
    const together=run([manual,{UUID:'a2',category:'sponsor',segment:[10,20]}]);
    assert.equal(together.at(10.5),20.05,'starting together: the automatic one wins');
    assert.deepEqual(together.notices,['skipped:a2']);
    assert.equal(together.at(21),21);assert.deepEqual(together.notices,['skipped:a2','offer:m'],'the rest of the manual segment is offered');
    assert.equal(together.sent.length,1);
  }
  console.log('OK internal SponsorBlock: URL validation, defaults, privacy prefix, bounded segments, deduplication, local edits, cache');
})().catch(error=>{console.error(error);process.exitCode=1});
