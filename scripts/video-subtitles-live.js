'use strict';
// Live check of the SubDL path (not part of npm run check: it needs the network and a key). Run with the key in the
// environment only:  SUBDL_API_KEY=... node scripts/video-subtitles-live.js
// Prints counts and shapes only: never a key, an address or a provider answer.
const PROVIDERS=require('../electron/subtitles/subtitle-providers.js');
const FORMAT=require('../electron/subtitles/subtitle-format.js');
const key=process.env.SUBDL_API_KEY||'';
if(!key){console.log('SKIP live SubDL: SUBDL_API_KEY is not set');process.exit(0)}
(async()=>{
 const request=PROVIDERS.createRequester({fetcher:(url,init)=>fetch(url,init)});
 const subdl=PROVIDERS.createSubdl({request,getKey:()=>key});
 const info={type:'tv',show:'Breaking Bad',season:1,episode:1,site:'netflix',title:'',year:null,imdbId:null};
 const t0=Date.now();
 const found=await subdl.search(info,{languages:['ar','en']});
 const ms=Date.now()-t0;
 console.log('search: result='+found.result+' candidates='+found.candidates.length+' in '+ms+' ms');
 if(found.result!=='ok')process.exit(1);
 const ranked=PROVIDERS.rankCandidates(found.candidates,info,{site:'netflix'});
 console.log('episodes: '+[...new Set(ranked.map(c=>'S'+c.season+'E'+c.episode+(c.episodeEnd>c.episode?'-'+c.episodeEnd:'')+(c.fullSeason?'(pack)':'')))].join(', '));
 console.log('languages: '+JSON.stringify(ranked.reduce((a,c)=>(a[c.lang]=(a[c.lang]||0)+1,a),{})));
 console.log('top 3: '+ranked.slice(0,3).map(c=>c.lang+' "'+c.release.slice(0,60)+'" score '+c.score.toFixed(1)+(c.fileId?' (direct file)':' (zip)')).join(' | '));
 const leaked=JSON.stringify(found).includes(key)||/api_key=[^&"\]]/.test(JSON.stringify(found));
 console.log('key in normalized candidates: '+(leaked?'YES (fail)':'no'));
 for(const c of ranked.slice(0,3)){
  const got=await subdl.download(c);
  if(got.result!=='ok'){console.log('download '+c.lang+': '+got.result);continue}
  const parsed=await FORMAT.readSubtitleFile(got.bytes,{season:1,episode:1,name:c.fileName});
  const last=parsed.cues[parsed.cues.length-1];
  console.log('download '+c.lang+': '+got.bytes.length+' bytes, '+parsed.format+', '+parsed.encoding+', '+parsed.cues.length+' cues, first at '+parsed.cues[0].start+' s, last ends '+Math.round(last.end)+' s, Arabic text: '+/[\u0600-\u06FF]/.test(parsed.cues.map(x=>x.text).join(''))+
   ', running-time score vs a 58 min episode: '+PROVIDERS.spanScore(parsed.cues,58*60));
  if(leaked)process.exit(1);
  process.exit(0);
 }
 process.exit(1);
})().catch(error=>{console.error('live check failed: '+String(error?.message||error).replace(key,'[redacted]'));process.exit(1)});
