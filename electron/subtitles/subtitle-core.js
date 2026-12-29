'use strict';
// Video subtitles, the timing core: finding the cues on screen at a moment, and fitting a subtitle file's clock to the
// video's clock. The same functions run in the main process (tests, ranking) and inside the page, where the renderer and
// the auto-sync live: subtitleCore is self-contained (it reads nothing outside its own body), so video-subtitles-page.js
// injects it as text with subtitleCore.toString(). Keep it that way: no require, no module-level names inside it.
//
// A cue is {start,end,text} in seconds. A timing is {scale,offset}: a cue written for time s is shown at s*scale+offset.
// Why a scale and not only an offset: a subtitle timed for a 25 fps (PAL) release runs 4% fast against a 23.976 fps
// stream, so a pure offset that fits minute 1 is a second and a half off by minute 40 (25/23.976 = 1.0427).

function subtitleCore(){
 // Frame-rate pairs a release and a stream commonly differ by; the fit tries each, then refines the slope freely.
 const RATES=[23.976,24,25,29.97];
 const SCALES=[1];
 for(const a of RATES)for(const b of RATES)if(a!==b){const s=a/b;if(!SCALES.some(x=>Math.abs(x-s)<1e-6))SCALES.push(s)}

 // Cues sorted by start; maxDur[i] is the longest cue among 0..i, so the backwards scan in cuesAt stops early.
 function prepare(list){
  const cues=(Array.isArray(list)?list:[]).filter(c=>c&&Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.end>c.start&&typeof c.text==='string')
   .map((c,i)=>({start:c.start,end:c.end,text:c.text,id:c.id!=null?c.id:i})).sort((a,b)=>a.start-b.start||a.end-b.end);
  const maxDur=new Float64Array(cues.length);let m=0;
  for(let i=0;i<cues.length;i++){m=Math.max(m,cues[i].end-cues[i].start);maxDur[i]=m}
  return {cues,maxDur};
 }
 // Index of the last cue whose start is <= t, or -1 (binary search).
 function lastStartingBefore(cues,t){
  let lo=0,hi=cues.length-1,found=-1;
  while(lo<=hi){const mid=(lo+hi)>>1;if(cues[mid].start<=t){found=mid;lo=mid+1}else hi=mid-1}
  return found;
 }
 // The cues on screen at video time t under a timing: binary search, then a short scan back over cues that started
 // earlier and are still running (overlapping cues: two speakers). At most 4, in start order.
 function cuesAt(prepared,t,timing){
  const {cues,maxDur}=prepared;if(!cues.length)return [];
  const scale=timing&&timing.scale>0?timing.scale:1,offset=timing&&Number.isFinite(timing.offset)?timing.offset:0;
  const s=(t-offset)/scale;
  const out=[];
  for(let i=lastStartingBefore(cues,s);i>=0&&out.length<4;i--){
   if(cues[i].end>s)out.push(cues[i]);
   if(s-cues[i].start>maxDur[i])break;
  }
  return out.reverse();
 }
 // The next cue start after t (video time), for scheduling; Infinity when none.
 function nextChange(prepared,t,timing){
  const {cues}=prepared;const scale=timing&&timing.scale>0?timing.scale:1,offset=timing&&Number.isFinite(timing.offset)?timing.offset:0;
  const s=(t-offset)/scale,i=lastStartingBefore(cues,s)+1;
  return i<cues.length?cues[i].start*scale+offset:Infinity;
 }

 // fitTiming(subStarts,refStarts,options): the timing that best maps subtitle cue starts onto reference starts (the
 // site's own captions, or speech onsets from the audio). Robust to missing and extra cues on either side:
 //  1. for each candidate frame-rate scale, every (ref,sub) pair votes for the offset ref - scale*sub in a histogram
 //     (bins of `bin` seconds, smoothed over neighbours); the peak is the offset most pairs agree on (a RANSAC-like
 //     consensus with every pair as a hypothesis, so one bad cue cannot move it);
 //  2. each reference is matched to its nearest subtitle start within `tolerance` under that timing (one to one);
 //  3. least squares on the matched pairs refines slope and intercept, then matching and fitting repeat twice.
 // The best scale is the one with the most inliers (ties: lower residual). confidence (0..1) is the share of the
 // references explained, damped by the residual; inliers, rms (s) and the reference count come back with it.
 function fitTiming(subStarts,refStarts,options){
  const o=options||{};
  const tolerance=o.tolerance>0?o.tolerance:0.3,bin=o.bin>0?o.bin:0.1,maxOffset=o.maxOffset>0?o.maxOffset:900;
  const subs=[...(subStarts||[])].filter(Number.isFinite).sort((a,b)=>a-b);
  const refs=[...(refStarts||[])].filter(Number.isFinite).sort((a,b)=>a-b);
  const minPairs=o.minPairs>0?o.minPairs:6;
  const empty={scale:1,offset:0,confidence:0,inliers:0,rms:Infinity,refs:refs.length,matched:[]};
  if(subs.length<minPairs||refs.length<minPairs)return empty;
  const scales=Array.isArray(o.scales)&&o.scales.length?o.scales:SCALES;
  // Only subtitle starts that can reach the reference span take part (refs may cover a few minutes of a long film).
  function nearest(sorted,x){
   let lo=0,hi=sorted.length-1;
   while(lo<hi){const mid=(lo+hi)>>1;if(sorted[mid]<x)lo=mid+1;else hi=mid}
   let best=lo;if(lo>0&&Math.abs(sorted[lo-1]-x)<=Math.abs(sorted[lo]-x))best=lo-1;
   return best;
  }
  function match(scale,offset,tol){
   // Each reference takes its nearest mapped subtitle start; a subtitle start taken twice keeps the closer one.
   const mapped=subs.map(s=>s*scale+offset),taken=new Map();
   for(let r=0;r<refs.length;r++){
    const j=nearest(mapped,refs[r]),d=Math.abs(mapped[j]-refs[r]);
    if(d>tol)continue;
    const prev=taken.get(j);
    if(!prev||prev.d>d)taken.set(j,{r,d});
   }
   return [...taken.entries()].map(([j,v])=>({sub:subs[j],ref:refs[v.r]}));
  }
  function leastSquares(pairs,fixedScale){
   const n=pairs.length;if(!n)return null;
   let sx=0,sy=0;for(const p of pairs){sx+=p.sub;sy+=p.ref}
   const mx=sx/n,my=sy/n;
   let sxx=0,sxy=0;for(const p of pairs){sxx+=(p.sub-mx)*(p.sub-mx);sxy+=(p.sub-mx)*(p.ref-my)}
   // A slope needs spread: under 2 minutes of matched span (or when told to) only the offset is fitted.
   let a=fixedScale;
   if(!o.fixScale&&sxx>0&&(pairs[n-1].sub-pairs[0].sub)>=120){a=sxy/sxx;if(Math.abs(a-fixedScale)>0.01)a=fixedScale}
   const b=my-a*mx;
   let se=0;for(const p of pairs){const e=p.ref-(a*p.sub+b);se+=e*e}
   return {scale:a,offset:b,rms:Math.sqrt(se/n)};
  }
  let best=null;
  for(const scale of scales){
   const counts=new Map();
   for(const r of refs){
    // Pairs vote inside +-maxOffset only; binary search keeps this near O(n log n) per window.
    let lo=0,hi=subs.length;const low=(r-maxOffset)/scale;
    while(lo<hi){const mid=(lo+hi)>>1;if(subs[mid]<low)lo=mid+1;else hi=mid}
    for(let j=lo;j<subs.length;j++){
     const d=r-subs[j]*scale;if(d<-maxOffset)break;
     const k=Math.round(d/bin);counts.set(k,(counts.get(k)||0)+1);
    }
   }
   let peak=null,peakVotes=-1;
   for(const [k,v] of counts){const votes=v+0.5*((counts.get(k-1)||0)+(counts.get(k+1)||0));if(votes>peakVotes){peakVotes=votes;peak=k}}
   if(peak==null)continue;
   let fit={scale,offset:peak*bin,rms:0};
   let pairs=match(fit.scale,fit.offset,tolerance*2);
   for(let round=0;round<3&&pairs.length>=2;round++){
    const next=leastSquares(pairs,scale);if(!next)break;fit=next;
    pairs=match(fit.scale,fit.offset,tolerance);
   }
   const final=leastSquares(pairs,scale)||fit;
   const candidate={scale:final.scale,offset:final.offset,rms:pairs.length?final.rms:Infinity,inliers:pairs.length,pairs};
   if(!best||candidate.inliers>best.inliers||(candidate.inliers===best.inliers&&candidate.rms<best.rms))best=candidate;
  }
  if(!best||best.inliers<minPairs)return {...empty,scale:best?best.scale:1,offset:best?best.offset:0,inliers:best?best.inliers:0};
  // The share of references explained counts against the references a subtitle start could explain at all (the
  // site's captions can split lines differently, so a perfect file seldom explains every one).
  const share=best.inliers/Math.min(refs.length,subs.length);
  const confidence=Math.max(0,Math.min(1,share*(1-Math.min(1,best.rms/tolerance)*0.5)));
  return {scale:best.scale,offset:best.offset,confidence,inliers:best.inliers,rms:best.rms,refs:refs.length,
   matched:best.pairs.slice(0,2000)};
 }

 // The frame-rate correction the running time alone suggests: a subtitle's last cue against the video's duration. Only
 // a known frame-rate ratio within 0.6% counts (credits make the plain ratio meaningless otherwise); 1 when none fits.
 function durationScale(lastCueEnd,duration){
  if(!(lastCueEnd>0)||!(duration>0))return 1;
  const ratio=duration/lastCueEnd;
  let best=1,err=Infinity;
  for(const s of SCALES){if(s===1)continue;const e=Math.abs(ratio-s)/s;if(e<err){err=e;best=s}}
  // A plain fit (credits after the last line: the ratio sits a little above 1) keeps scale 1.
  if(Math.abs(ratio-1)<0.02)return 1;
  return err<=0.006?best:1;
 }

 // Speech onsets from a stream of audio energy readings ({t,e}: video time, band energy 0..1), for the audio sync:
 // an adaptive noise floor, an onset where energy rises past floor*rise after at least `quiet` seconds below it.
 function createOnsetDetector(options){
  const o=options||{},rise=o.rise||3,quiet=o.quiet||0.25,minLevel=o.minLevel||0.02;
  let floor=0.01,lastLoud=-Infinity,lastQuietStart=null,above=false;
  const onsets=[];
  return {
   push(t,e){
    if(!Number.isFinite(t)||!Number.isFinite(e))return null;
    floor=e<floor?floor*0.9+e*0.1:floor*0.995+e*0.005;
    const loud=e>Math.max(minLevel,floor*rise);
    let onset=null;
    if(loud&&!above&&lastQuietStart!=null&&t-lastQuietStart>=quiet&&t-lastLoud>=quiet){onset=t;onsets.push(t)}
    if(loud){above=true;lastLoud=t;lastQuietStart=null}else{if(above||lastQuietStart==null)lastQuietStart=t;above=false}
    return onset;
   },
   onsets,
   reset(){onsets.length=0;lastQuietStart=null;above=false;lastLoud=-Infinity}
  };
 }
 return {SCALES,prepare,cuesAt,nextChange,lastStartingBefore,fitTiming,durationScale,createOnsetDetector};
}

module.exports={subtitleCore,...subtitleCore()};
