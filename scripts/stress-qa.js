'use strict';
// Stress at KINAN's own limits (Node, the real modules): the profile file with 10 000 bookmarks and full history,
// downloads and notes; field memory filled within its count and total byte caps; the vault at 2 000 logins; the tab strip and site
// folding with 1 000 tabs; clearing a full history by range. Each must stay within its time budget, and the
// results are printed so they can be compared between versions.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {saveProfileStore,loadProfileStore}=require('../electron/profile-store.js');
const F=require('../electron/vault/field-history.js'),A=require('../electron/vault/autofill-policy.js'),VAULT=require('../electron/vault/secure-vault.js');
const STRIP=require('../ui/tab-strip.js'),SITES=require('../ui/tab-sites.js'),B=require('../electron/browsing-data.js');
const results=[];const time=(label,budgetMs,fn)=>{const t=process.hrtime.bigint();const out=fn();const ms=Number(process.hrtime.bigint()-t)/1e6;results.push({check:label,ms:+ms.toFixed(1),budgetMs});assert(ms<budgetMs,label+' took '+ms.toFixed(0)+' ms (budget '+budgetMs+')');return out};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-stress-')),file=path.join(dir,'kinan-data.json'),now=Date.now();

const store={bookmarks:Array.from({length:10000},(_,i)=>({id:'b'+i,title:'Bookmark '+i+' — صفحة',url:'https://site'+(i%700)+'.example/path/'+i,folderId:i%40?'f'+(i%40):null})),
 bookmarkFolders:Array.from({length:40},(_,i)=>({id:'f'+i,name:'Folder '+i})),history:Array.from({length:500},(_,i)=>({url:'https://h'+i+'.example/',title:'History '+i,at:now-i*60000})),
 downloads:Array.from({length:200},(_,i)=>({id:'d'+i,filename:'file-'+i+'.pdf',status:'completed',at:now-i*3600000,path:'C:\\\\Users\\\\x\\\\Downloads\\\\file-'+i+'.pdf'})),
 siteNotes:Object.fromEntries(Array.from({length:300},(_,i)=>['https://n'+i+'.example',{text:'note '.repeat(80),at:now}])),language:'ar'};
time('save profile (10 000 bookmarks)',1500,()=>saveProfileStore(file,store));
const bytes=fs.statSync(file).size;
const loaded=time('load profile',1500,()=>loadProfileStore(file));
assert.equal(loaded.value.bookmarks.length,10000);
for(let i=0;i<20;i++)saveProfileStore(file,store); // repeated saves (each is a temp file + rename + backup)
assert.equal(loadProfileStore(file).value.history.length,500,'still intact after repeated saves');

let memory={};
time('field memory: attempt 300 sites x 200 fields within byte budget',8000,()=>{for(let s=0;s<300;s++){const fields=[];for(let f=0;f<200;f++)fields.push({key:'field'+f,value:'v'+s+'-'+f});for(let v=0;v<50;v+=10)for(let start=0;start<fields.length;start+=60)memory=F.record(memory,'https://site'+s+'.example',fields.slice(start,start+60).map(x=>({...x,value:x.value+'-'+v})),now+v)}});
assert.equal(Object.keys(memory['https://site0.example']).length,200,'all 200 fields must actually be submitted');
const memJson=JSON.stringify(memory);
assert(Buffer.byteLength(memJson)<=F.MAX_MEMORY_BYTES,'field memory remains within its total byte budget');
time('field memory: normalize full memory',2000,()=>F.normalize(JSON.parse(memJson),now));
const rememberedSites=Object.keys(memory);
time('field memory: 1 000 populated suggestions',500,()=>{for(let i=0;i<1000;i++){const site=rememberedSites[i%rememberedSites.length],keys=Object.keys(memory[site]);assert(F.suggest(memory,site,keys[i%keys.length],'v').length>0)}});

const logins=Array.from({length:2000},(_,i)=>VAULT.normalizeEntry({category:'password',origin:'https://app-'+(i%400)+'.vercel.app',username:'user'+(i%5),password:'p'+(i%5)}));
const groups=time('vault: duplicate groups over 2 000 logins',1000,()=>A.duplicateGroups(logins));
assert(groups.length>0);
time('vault: merge an import of 2 000 rows',2000,()=>VAULT.mergeImported(logins.slice(0,1000),logins));

const tabs=Array.from({length:1000},(_,i)=>({id:i+1,url:'https://s'+(i%50)+'.example/'+i,pinned:i<3,groupId:i%7===0?'g'+(i%3):null}));
const strip=time('tab strip layout, 1 000 tabs x 100 widths',500,()=>{let r;for(let w=400;w<2400;w+=20)r=STRIP.layout(tabs,w,6);return r});
assert(strip.scroll&&strip.tabWidth===STRIP.MIN&&strip.overflow.length>=900,'a full strip scrolls at the minimum width; what is out of view goes to tab search');
time('site folding, 1 000 tabs x 50 sites',500,()=>SITES.fold(tabs.map((t,i)=>({...t,siteGroup:i%3?null:'s'+(i%50)})),5));

const job=B.plan({range:'day',types:['history','downloads']});
time('clear a full history and downloads by range',50,()=>{B.keepOlder(store.history,B.cutoff(job.range));B.keepOlder(store.downloads,B.cutoff(job.range))});
fs.rmSync(dir,{recursive:true,force:true});
console.table(results);
console.log('profile file',Math.round(bytes/1024)+' KB','| field memory at its caps',Math.round(memJson.length/1048576*10)/10+' MB (before encryption)');
console.log('OK stress at KINAN\'s limits: profile, field memory, vault, tab strip and folding, range clearing all within budget.');
