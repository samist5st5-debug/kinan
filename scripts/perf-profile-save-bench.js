'use strict';
// Measures how long one background profile save (electron/profile-store.js saveProfileStoreAsync) holds the main
// thread with a realistic profile: the longest stretch the event loop could not run anything else while the save ran.
// Not part of qa.js (timings depend on the machine). Run on the owner's Windows PC to compare:
//   node scripts/perf-profile-save-bench.js            (typical profile)
//   node scripts/perf-profile-save-bench.js heavy      (10,000 history visits, big icons, full field history)
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {saveProfileStoreAsync}=require('../electron/profile-store.js');
const heavy=process.argv.includes('heavy');
const b64=n=>Buffer.alloc(n,7).toString('base64');
function profile(){
 const history=[];for(let i=0;i<(heavy?10000:4000);i++)history.push({url:'https://www.example'+(i%300)+'.com/watch?v='+i.toString(36)+'&list=PL'+i,title:'عنوان صفحة طويل نسبياً رقم '+i+' — Example video title',at:1764900000000-i*60000});
 const siteIcons={};for(let i=0;i<130;i++)siteIcons['site'+i+'.com']='data:image/png;base64,'+b64(heavy?9000:3500);
 const apps=[];for(let i=0;i<(heavy?30:12);i++)apps.push({id:'a'+i,name:'App '+i,path:'C:\\Program Files\\App'+i+'\\app.exe',icon:'data:image/png;base64,'+b64(5000),iconVersion:4});
 const downloads=[];for(let i=0;i<200;i++)downloads.push({id:'d'+i,url:'https://cdn.example.com/files/'+i+'.zip',filename:'file-'+i+'.zip',path:'C:\\Users\\u\\Downloads\\file-'+i+'.zip',status:'completed',received:1e7,total:1e7,at:1764900000000-i});
 const bookmarks=[];for(let i=0;i<(heavy?1500:300);i++)bookmarks.push({url:'https://bookmark'+i+'.example.org/path',title:'إشارة '+i,folderId:'f'+(i%20)});
 const floatingHistory=[];for(let i=0;i<500;i++)floatingHistory.push({url:'https://float'+i+'.com/',title:'t'+i,at:i});
 return{bookmarks,bookmarkFolders:[],apps,history,downloads,siteIcons,siteIconVersion:2,floatingHistory,language:'ar',
  vault:{version:1,method:'safeStorage',data:b64(heavy?200000:20000)},fieldHistory:{version:1,method:'safeStorage',data:b64(heavy?3000000:300000)},
  sessionWindows:[{activeIndex:0,groups:[],tabs:Array.from({length:35},(_,i)=>({url:'https://tab'+i+'.com/',title:'Tab '+i,favicon:'',pinned:false}))}],
  adBlockTotals:{total:123456,days:{}},uiPreferences:{theme:'soft',look:{}}};
}
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-save-bench-')),file=path.join(dir,'kinan-data.json');
 const store=profile();
 let t=process.hrtime.bigint();const pretty=JSON.stringify(store,null,2);const prettyMs=Number(process.hrtime.bigint()-t)/1e6;
 t=process.hrtime.bigint();const compact=JSON.stringify(store);const compactMs=Number(process.hrtime.bigint()-t)/1e6;
 console.log(`profile ${heavy?'heavy':'typical'}: ${(Buffer.byteLength(pretty)/1048576).toFixed(2)} MB indented, ${(Buffer.byteLength(compact)/1048576).toFixed(2)} MB compact`);
 console.log(`JSON.stringify indented ${prettyMs.toFixed(1)} ms, compact ${compactMs.toFixed(1)} ms`);
 const runs=[];
 for(let i=0;i<8;i++){
  store.history[0].at=Date.now(); // a changed store each time, as after a visit
  let last=process.hrtime.bigint(),worst=0,spin=true;
  const tick=()=>{const now=process.hrtime.bigint();worst=Math.max(worst,Number(now-last)/1e6);last=now;if(spin)setImmediate(tick)};
  setImmediate(tick);
  const start=process.hrtime.bigint();
  await saveProfileStoreAsync(file,store);
  spin=false;runs.push({total:Number(process.hrtime.bigint()-start)/1e6,blocked:worst});
 }
 const steady=runs.slice(1);
 const avg=k=>(steady.reduce((s,r)=>s+r[k],0)/steady.length).toFixed(1),max=k=>Math.max(...steady.map(r=>r[k])).toFixed(1);
 console.log(`background save: total avg ${avg('total')} ms; longest main-thread block avg ${avg('blocked')} ms, max ${max('blocked')} ms (first save ${runs[0].blocked.toFixed(1)} ms)`);
 fs.rmSync(dir,{recursive:true,force:true});
}
main().catch(error=>{console.error(error);process.exit(1)});
