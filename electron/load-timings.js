'use strict';
// In-memory record of recent main-frame page loads (no disk, no network).
const LIMIT=200;
const entries=[];

function record(url,ms,ok=true){
  let host='';
  try{const u=new URL(String(url||''));if(!/^https?:$/.test(u.protocol))return false;host=u.hostname}catch{return false}
  const time=Math.round(Number(ms));
  if(!host||!Number.isFinite(time)||time<0||time>600000)return false;
  entries.push({host,ms:time,ok:!!ok,at:Date.now()});
  if(entries.length>LIMIT)entries.splice(0,entries.length-LIMIT);
  return true;
}

function summary(){
  const done=entries.filter(e=>e.ok);
  const sorted=done.map(e=>e.ms).sort((a,b)=>a-b);
  const median=sorted.length?sorted[Math.floor(sorted.length/2)]:0;
  const byHost=new Map();
  for(const e of done){const s=byHost.get(e.host)||{host:e.host,total:0,count:0};s.total+=e.ms;s.count++;byHost.set(e.host,s)}
  const slowest=[...byHost.values()].map(s=>({host:s.host,ms:Math.round(s.total/s.count),count:s.count}))
    .sort((a,b)=>b.ms-a.ms).slice(0,5);
  const last=entries.length?entries[entries.length-1]:null;
  return {count:done.length,failed:entries.length-done.length,medianMs:median,last,slowest};
}

function clear(){entries.length=0}

module.exports={record,summary,clear};
