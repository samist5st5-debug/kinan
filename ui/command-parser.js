(function(root){
'use strict';
const ADDRESS=typeof module==='object'&&module.exports?require('./address-input.js'):root.KINAN_ADDRESS;
// "Say it and KINAN does it" (command bar): turns one Arabic or English sentence into a plan the shell can show and
// then run through the channels it already has. Pure data in, data out: no DOM, no IPC, no network, so the same file
// runs in the shell and in scripts/command-parser-qa.js. Nothing here guesses: an unclear sentence returns the
// closest known commands, and a sentence that names several tabs to switch to returns them to choose from.

// Arabic is compared after one normalisation: no diacritics or tatweel, one alef, ta marbuta as ha, alef maqsura as
// ya, Arabic-Indic digits as ASCII digits, lower case Latin. Each word is normalised on its own so word positions
// in the normalised text match the words the person typed (their own words are kept for group and tab names).
function normalizeWord(word){
 return String(word||'').toLowerCase()
  .replace(/[ً-ٰٟـ]/g,'')
  .replace(/[آأإٱ]/g,'ا')
  .replace(/ة/g,'ه').replace(/ى/g,'ي')
  .replace(/ؤ/g,'و').replace(/ئ/g,'ي')
  .replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-0x0660))
  .replace(/[۰-۹]/g,d=>String(d.charCodeAt(0)-0x06F0))
  .replace(/^[\s.,!?;:"'()\[\]{}،؛؟«»]+|[\s.,!?;:"'()\[\]{}،؛؟«»]+$/g,'');
}
function words(text){return String(text||'').slice(0,300).split(/\s+/).map(raw=>({raw:raw.replace(/^[،؟?!.,]+|[،؟?!.,]+$/g,''),n:normalizeWord(raw)})).filter(w=>w.n)}
function normalize(text){return words(text).map(w=>w.n).join(' ')}

// Sites people name in Arabic. Each name is already normalised. Categories group the sites a word like "التسوق" means.
const SITES=Object.freeze([
 ['youtube.com',['يوتيوب','يوتوب','اليوتيوب','youtube','yt']],['google.com',['جوجل','قوقل','غوغل','google']],
 ['mail.google.com',['جيميل','جي ميل','gmail']],['facebook.com',['فيسبوك','فيس بوك','الفيس','facebook','fb']],
 ['x.com',['تويتر','اكس','twitter','x']],['twitter.com',['تويتر','twitter']],['instagram.com',['انستقرام','انستغرام','انستا','instagram']],
 ['tiktok.com',['تيك توك','تيكتوك','tiktok']],['snapchat.com',['سناب','سناب شات','snapchat']],['web.whatsapp.com',['واتساب','واتس','whatsapp']],
 ['linkedin.com',['لينكدان','لينكد ان','linkedin']],['reddit.com',['ريديت','reddit']],['wikipedia.org',['ويكيبيديا','ويكي','wikipedia','wiki']],
 ['amazon.sa',['امازون','amazon']],['amazon.com',['امازون','amazon']],['noon.com',['نون','noon']],['aliexpress.com',['علي اكسبرس','aliexpress']],
 ['shein.com',['شي ان','شيين','shein']],['jarir.com',['جرير','jarir']],['extra.com',['اكسترا','extra']],['namshi.com',['نمشي','namshi']],['temu.com',['تيمو','temu']],
 ['netflix.com',['نتفليكس','netflix']],['shahid.mbc.net',['شاهد','shahid']],['twitch.tv',['تويتش','twitch']],
 ['github.com',['جيت هب','قيت هب','github']],['chatgpt.com',['شات جي بي تي','chatgpt']],['claude.ai',['كلود','claude']],
 ['outlook.live.com',['اوتلوك','هوتميل','outlook','hotmail']],['maps.google.com',['خرائط','الخرائط','maps']],
 ['aljazeera.net',['الجزيره','aljazeera']],['alarabiya.net',['العربيه','alarabiya']],['bbc.com',['بي بي سي','bbc']],['sabq.org',['سبق','sabq']],
 ['aramex.com',['ارامكس','aramex']],['smsaexpress.com',['سمسا','smsa']],['spl.com.sa',['البريد السعودي','سبل','spl']]
].map(([host,names])=>Object.freeze({host,names:Object.freeze(names.map(normalize))})));
const CATEGORIES=Object.freeze([
 [['التسوق','تسوق','المتاجر','متاجر','الشراء','shopping','stores'],['amazon.sa','amazon.com','noon.com','aliexpress.com','shein.com','jarir.com','extra.com','namshi.com','temu.com','ebay.com']],
 [['التواصل','تواصل','السوشل','سوشل','social'],['facebook.com','x.com','twitter.com','instagram.com','tiktok.com','snapchat.com','linkedin.com','reddit.com','web.whatsapp.com']],
 [['الفيديو','فيديو','الفيديوهات','فيديوهات','videos','video'],['youtube.com','netflix.com','shahid.mbc.net','twitch.tv','vimeo.com']],
 [['الاخبار','اخبار','news'],['aljazeera.net','alarabiya.net','bbc.com','cnn.com','sabq.org','okaz.com.sa']],
 [['الشحنات','شحنات','الشحن','التتبع','تتبع','shipping','tracking'],['aramex.com','smsaexpress.com','spl.com.sa','dhl.com','fedex.com','ups.com']]
].map(([names,hosts])=>Object.freeze({names:Object.freeze(names.map(normalize)),hosts:Object.freeze(hosts)})));
// Where "search YouTube for ..." goes. The query is URL-encoded; anything else uses the person's own search engine.
const SEARCH=Object.freeze({
 'youtube.com':q=>'https://www.youtube.com/results?search_query='+q,
 'google.com':q=>'https://www.google.com/search?q='+q,
 'wikipedia.org':(q,ar)=>'https://'+(ar?'ar':'en')+'.wikipedia.org/w/index.php?search='+q,
 'amazon.sa':q=>'https://www.amazon.sa/s?k='+q,'amazon.com':q=>'https://www.amazon.sa/s?k='+q,
 'noon.com':q=>'https://www.noon.com/saudi-ar/search/?q='+q,
 'github.com':q=>'https://github.com/search?q='+q,
 'x.com':q=>'https://x.com/search?q='+q,'twitter.com':q=>'https://x.com/search?q='+q,
 'maps.google.com':q=>'https://www.google.com/maps/search/'+q,
 'reddit.com':q=>'https://www.reddit.com/search/?q='+q
});

// Verbs, longest phrase first so "افتح اخر" wins over "افتح". All normalised.
const VERBS=[
 ['undo',['تراجع','تراجع عن اخر امر','undo']],
 ['restore',['افتح اخر','افتح اخر شي','ارجع اخر','رجع اخر','ارجع اللي','رجع اللي','استرجع','استرجاع','reopen','restore']],
 ['alias-remove',['احذف اسم','احذف الاسم','امسح اسم','امسح الاسم','انس اسم','انسي اسم','forget name','remove name']],
 ['alias-set',['سم','سمي','سمه','سميه','name']],
 ['unmute',['الغ الكتم','الغي الكتم','فك الكتم','شغل الصوت','رجع الصوت','unmute']],
 ['unpin',['الغ التثبيت','الغي التثبيت','فك التثبيت','unpin']],
 ['private-window',['افتح نافذه خاصه','نافذه خاصه','private window','new private window']],
 ['new-window',['افتح نافذه جديده','نافذه جديده','new window']],
 ['new-tab',['افتح تبويب جديد','تبويب جديد','new tab']],
 ['close',['اغلق','سكر','اقفل','قفل','close','shut']],
 ['mute',['اكتم','اسكت','كتم','mute','silence']],
 ['pin',['ثبت','pin']],
 ['reload',['حدث','اعد تحميل','اعاده تحميل','reload','refresh']],
 ['duplicate',['كرر','انسخ','duplicate']],
 ['move',['انقل','حرك','ودي','move','send']],
 ['group',['اجمع','جمع','رتب','group','gather','collect']],
 ['search',['ابحث','دور','بحث','search','find','look up']],
 ['switch',['انتقل الى','انتقل','روح','اذهب الى','اذهب','switch to','go to','switch']],
 ['open',['افتح','open']]
].map(([action,phrases])=>[action,phrases.map(normalize).sort((a,b)=>b.split(' ').length-a.split(' ').length)]);
const CASUAL_OPEN=new Map([["new-tab",["\u0623\u0628\u064a \u062a\u0628\u0648\u064a\u0628 \u062c\u062f\u064a\u062f","\u0623\u0628\u063a\u0649 \u062a\u0628\u0648\u064a\u0628 \u062c\u062f\u064a\u062f","\u0627\u0641\u062a\u062d \u0644\u064a \u062a\u0628\u0648\u064a\u0628 \u062c\u062f\u064a\u062f"]],["new-window",["\u0623\u0628\u064a \u0646\u0627\u0641\u0630\u0629 \u062c\u062f\u064a\u062f\u0629","\u0623\u0628\u063a\u0649 \u0646\u0627\u0641\u0630\u0629 \u062c\u062f\u064a\u062f\u0629","\u0627\u0641\u062a\u062d \u0644\u064a \u0646\u0627\u0641\u0630\u0629 \u062c\u062f\u064a\u062f\u0629"]]].flatMap(([action,phrases])=>phrases.map(phrase=>[normalize(phrase),action])));
const POLITE=['لو سمحت','من فضلك','ممكن','please','kindly','يا كنان'];
const FILLER=new Set(['تبويب','تبويبات','التبويب','التبويبات','تاب','تابات','التاب','التابات','صفحه','صفحات','الصفحه','الصفحات','موقع','مواقع','الموقع','المواقع',
 'كل','جميع','اللي','الي','التي','الذي','فيها','في','من','عن','لي','ال','tabs','tab','all','the','of','pages','page','site','sites','every','my','الى','على','to','into','in','on'].map(normalizeWord));
const ORDINALS=Object.fromEntries(Object.entries({'الاولى':1,'الاول':1,'اولى':1,'اول':1,'الثانيه':2,'الثاني':2,'ثانيه':2,'ثاني':2,'الثالثه':3,'الثالث':3,'ثالثه':3,'الرابعه':4,'الرابع':4,'الخامسه':5,'الخامس':5,
 'الاخيره':-1,'الاخير':-1,'اخيره':-1,first:1,second:2,third:3,fourth:4,fifth:5,last:-1}).map(([k,v])=>[normalizeWord(k),v]));

function hostOf(url){try{const u=new URL(url);return /^https?:$/.test(u.protocol)?u.hostname.replace(/^www\./,'').toLowerCase():''}catch{return''}}
function sameSite(host,site){return !!host&&!!site&&(host===site||host.endsWith('.'+site))}
// A host the person can name: lower-case letters, digits, dots and dashes, with at least one dot.
function validHost(host){return typeof host==='string'&&host.length<=253&&/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)}
function cleanName(name){return String(name||'').replace(/[\u0000-\u001F\u007F<>]/g,'').replace(/\s+/g,' ').trim().slice(0,40)}

// Removes the first span of `list` (normalised phrases) found as whole words; returns the index range removed.
function cut(state,phrases){
 for(const phrase of phrases){
  const p=normalize(phrase).split(' ');
  for(let i=0;i+p.length<=state.length;i++){
   if(p.every((w,k)=>state[i+k].n===w)){const removed=state.splice(i,p.length);return{index:i,removed}}
  }
 }
 return null;
}
function startsWith(state,phrases){
 for(const phrase of phrases){
  const p=normalize(phrase).split(' ');
  if(p.length<=state.length&&p.every((w,k)=>state[k].n===w))return state.splice(0,p.length);
 }
 return null;
}

// A window the sentence points at: "نافذه جديده", "النافذه الثانيه", "نافذه 2", "window 2", "new window", "the private window".
function takeWindow(state){
 for(let i=0;i<state.length;i++){
  let n=state[i].n,prefix=0;
  if(/^(?:في|الى|على|ل|لل|و|to|into|in|the)$/.test(n)&&state[i+1]){prefix=1;n=state[i+1].n;if(n==='the'&&state[i+2]){prefix=2;n=state[i+2].n}}
  const glued=n.replace(/^(?:ل|لل|وال|بال)(?=(?:ال)?نافذه)/,'');
  if(!/^(?:ال)?نافذه$|^window$/.test(glued))continue;
  const at=i+prefix,next=state[at+1]?.n||'',after=state[at+2]?.n||'';
  let ref=null,len=1;
  if(/^(?:جديده|الجديده|new)$/.test(next)){ref={kind:'new'};len=2}
  else if(/^(?:الخاصه|خاصه|private)$/.test(next)){ref={kind:'private'};len=2}
  else if(/^(?:هذه|الحاليه|this|current)$/.test(next)){ref={kind:'current'};len=2}
  else if(/^(?:رقم|number)$/.test(next)&&/^\d+$/.test(after)){ref={kind:'index',index:Number(after)};len=3}
  else if(/^\d+$/.test(next)){ref={kind:'index',index:Number(next)};len=2}
  else if(Object.hasOwn(ORDINALS,next)){ref={kind:'index',index:ORDINALS[next]};len=2}
  else if(next&&!FILLER.has(next)&&!/^(?:هنا|لهنا|here)$/.test(next)){ref={kind:'unknown',name:state[at+1].raw};len=2}
  else ref={kind:'unspecified'};
  state.splice(i,len+prefix);
  return ref;
 }
 // English "new window" / "window 2" before the noun.
 const english=cut(state,['a new window','new window']);
 if(english)return{kind:'new'};
 return null;
}

function aliasEntries(aliases){
 const list=[];
 if(aliases&&typeof aliases==='object')for(const [host,name] of Object.entries(aliases))if(validHost(host)&&typeof name==='string'&&cleanName(name))list.push({host,name:cleanName(name),n:normalize(name)});
 return list;
}
// Which sites a phrase names: the person's own names first, then known sites, then categories, then a typed host.
function sitesFor(phrase,aliases){
 if(!phrase)return null;
 const own=aliasEntries(aliases).filter(a=>a.n===phrase||(phrase.length>=3&&(a.n.includes(phrase)||phrase.includes(a.n))));
 if(own.length)return{hosts:own.map(a=>a.host),label:own[0].name,source:'alias'};
 const bare=phrase.replace(/^ال(?=\S{3,})/,'');
 const known=SITES.filter(s=>s.names.includes(phrase)||s.names.includes(bare));
 if(known.length)return{hosts:known.map(s=>s.host),source:'site'};
 const category=CATEGORIES.find(c=>c.names.includes(phrase)||c.names.includes(bare));
 if(category)return{hosts:category.hosts.slice(),source:'category'};
 if(validHost(phrase.replace(/^www\./,'')))return{hosts:[phrase.replace(/^www\./,'')],source:'host'};
 return null;
}
function tabsForPhrase(phrase,tabs,aliases){
 const sites=sitesFor(phrase,aliases);
 if(sites){
  const found=tabs.filter(t=>sites.hosts.some(h=>sameSite(hostOf(t.url),h)));
  if(found.length||sites.source!=='host')return{tabs:found,sites};
 }
 // Title words, and a Latin word inside the host ("aramex" in "www.aramex.com").
 const latin=/^[a-z0-9.-]{3,}$/.test(phrase);
 const found=tabs.filter(t=>normalize(t.title||'').includes(phrase)||(latin&&hostOf(t.url).includes(phrase)));
 return{tabs:found,sites};
}
function duplicates(tabs,activeId){
 const seen=new Map(),out=[];
 // The active tab is the copy that stays.
 const ordered=[...tabs].sort((a,b)=>(b.id===activeId)-(a.id===activeId));
 for(const t of ordered){const key=String(t.url||'').replace(/#.*$/,'');if(!/^https?:/.test(key))continue;if(seen.has(key))out.push(t);else seen.set(key,t)}
 return out;
}

// What the rest of the sentence points at.
function takeTargets(state,ctx){
 const tabs=Array.isArray(ctx.tabs)?ctx.tabs:[],active=tabs.find(t=>t.id===ctx.activeId);
 const result={tabs:null,except:false,all:false,phrase:'',raw:'',sites:null,here:false};
 if(cut(state,['هنا','لهنا','here','to this window']))result.here=true;
 const except=cut(state,['ما عدا هذا','ماعدا هذا','ما عدا هذه','عدا هذا','عدا هذه','غير هذا','غير هذه','الا هذا','الا هذه','ما عدا الحالي','except this','except this one','but this','other tabs','others','الباقي','البقيه']);
 if(except){result.except=true}
 if(cut(state,['المكرره','المتكرره','المكرر','duplicates','duplicate tabs','duplicated'])){result.tabs=duplicates(tabs,ctx.activeId);result.kind='duplicates'}
 const everything=cut(state,['كل شي','كل شيء','كل شئ','الكل','كلها','everything','all tabs']);
 if(everything)result.all=true;
 const thisOne=cut(state,['هذا التبويب','هذه الصفحه','هذا الموقع','التبويب الحالي','الصفحه الحاليه','هذا','هذه','الحالي','الحاليه','this tab','this page','this','current tab','current','it']);
 const rest=state.filter(w=>!FILLER.has(w.n));
 result.phrase=rest.map(w=>w.n).join(' ');result.raw=rest.map(w=>w.raw).join(' ');
 if(result.kind==='duplicates')return result;
 if(result.phrase){
  const found=tabsForPhrase(result.phrase,tabs,ctx.aliases);
  result.sites=found.sites;result.tabs=found.tabs;
 }else if(result.except)result.tabs=tabs.filter(t=>t.id!==ctx.activeId);
 else if(result.all)result.tabs=tabs.slice();
 else if(thisOne||!result.here)result.tabs=active?[active]:[];
 if(result.except&&result.tabs)result.tabs=result.tabs.filter(t=>t.id!==ctx.activeId);
 return result;
}

function windowIndex(ref,ctx){
 const list=Array.isArray(ctx.windows)?ctx.windows:[];
 if(!ref||!list.length)return null;
 if(ref.kind==='current')return list.find(w=>w.current)||null;
 if(ref.kind!=='index')return null;
 const index=ref.index===-1?list.length:ref.index;
 return list.find(w=>w.index===index)||null;
}

function plan(action,extra){return Object.assign({action},extra)}
function fail(reason,extra){return Object.assign({ok:false,reason},extra)}
function ok(p){return{ok:true,plan:p}}

function searchPlan(state,ctx){
 // "ابحث في يوتيوب عن X", "ابحث عن X في يوتيوب", "search youtube for X", "ابحث X".
 const all=state.slice();
 let site=null,query=all;
 const n=all.map(w=>w.n);
 const forAt=n.findIndex(w=>w==='عن'||w==='for');
 const inAt=n.findIndex(w=>w==='في'||w==='on'||w==='in');
 if(inAt>=0&&forAt>inAt){site=all.slice(inAt+1,forAt);query=all.slice(forAt+1)}
 else if(forAt>=0&&inAt>forAt){query=all.slice(forAt+1,inAt);site=all.slice(inAt+1)}
 else if(forAt===0){query=all.slice(1)}
 else if(n[0]&&!['في','عن','for','on','in'].includes(n[0])){
  // "search youtube for X" without "in".
  const known=sitesFor(n[0],ctx.aliases);
  if(known&&forAt===1){site=[all[0]];query=all.slice(2)}
 }
 let sitePhrase=site?site.filter(w=>!FILLER.has(w.n)).map(w=>w.n).join(' '):'';
 let hosts=sitePhrase?sitesFor(sitePhrase,ctx.aliases)?.hosts||[]:[];
 // "ابحث عن مطاعم في جده": "جده" is not a site, so it stays in the query.
 if(sitePhrase&&!hosts.length){site=null;sitePhrase='';query=forAt>=0?all.slice(forAt+1):all}
 const text=query.map(w=>w.raw).join(' ').trim();
 if(!text)return fail('noQuery');
 const engine=hosts.find(h=>SEARCH[h]);
 if(engine){
  const ar=/[؀-ۿ]/.test(text);
  return ok(plan('open-url',{url:SEARCH[engine](encodeURIComponent(text),ar),query:text,site:site.map(w=>w.raw).join(' '),summary:'search-site'}));
 }
 if(sitePhrase&&hosts.length)return ok(plan('search',{query:'site:'+hosts[0]+' '+text,display:text,site:site.map(w=>w.raw).join(' '),summary:'search-site'}));
 return ok(plan('search',{query:text,display:text,summary:'search'}));
}


// ---- Phase two: everything that is not a tab or a window (ui/command-actions.js holds the words) ----
const ACTIONS=typeof module==='object'&&module.exports?require('./command-actions.js'):root.KINAN_COMMAND_ACTIONS;
const N=list=>(list||[]).map(normalize).filter(Boolean).sort((a,b)=>b.split(' ').length-a.split(' ').length||b.length-a.length);
const T=ACTIONS?{
 on:N(ACTIONS.ON),off:N(ACTIONS.OFF),toggle:N(ACTIONS.TOGGLE),open:N(ACTIONS.OPEN),
 change:N(['حول','حولي','غير','غيري','خل','خلي','اجعل','بدل','switch to','switch','change to','change','use','set','make it','make']),
 features:ACTIONS.FEATURES.map(f=>({...f,names:N(f.names)})),detachAccount:N(ACTIONS.DETACH_ACCOUNT),themes:ACTIONS.THEMES.map(x=>({...x,names:N(x.names)})),
 languages:ACTIONS.LANGUAGES.map(x=>({...x,names:N(x.names)})),zoom:ACTIONS.ZOOM.map(x=>({...x,names:N(x.names)})),
 screenshot:ACTIONS.SCREENSHOT.map(x=>({...x,names:N(x.names)})),clear:ACTIONS.CLEAR.map(x=>({...x,names:N(x.names)}))
}:null;
const SOFT=new Set(['ال','الى','على','to','the','please','زر','button','اضافه','الاضافه','add-on','addon','extension','ميزه','خاصيه','feature','لي','الان','now','كمان','ايضا','also'].map(normalizeWord));
const restOf=state=>state.filter(w=>!SOFT.has(w.n)).map(w=>w.n).join(' ');
// "للوضع الفاتح", "لـ الانجليزيه", "بالوضع الداكن": a preposition glued to the first word is dropped.
const unglue=phrase=>phrase.replace(/^(?:لل|بال|وال)(?=\S{2})/,'ال').replace(/^(?:ل|ب)(?=ال\S{2})/,'');
const named=(list,phrase)=>phrase?list.find(x=>x.names.includes(phrase))||list.find(x=>x.names.includes(unglue(phrase))):null;
// Names the shell supplies (shortcut labels, settings sections, toolbar buttons, colors) plus the registry's extra words.
function catalog(ctx,kind){
 const given=Array.isArray(ctx.catalog?.[kind])?ctx.catalog[kind]:null,extra=ACTIONS?.SYNONYMS?.[kind]||{},map=new Map();
 for(const item of given||[])if(item&&typeof item.id==='string')map.set(item.id,[...(map.get(item.id)||[]),...(item.names||[])]);
 // Extra words only for things the shell still has (a removed command or section is not offered).
 for(const [id,names] of Object.entries(extra))if(!given||map.has(id))map.set(id,[...(map.get(id)||[]),...names]);
 return [...map].map(([id,names])=>({id,names:N(names)}));
}

function featurePlan(input,ctx){
 if(!T)return null;
 const state=input.slice();
 // Fixed choices first: their phrases carry their own verbs.
 for(const x of T.screenshot){
  const s=state.slice();
  if(!startsWith(s,x.names))continue;
  let mode=x.mode;const rest=restOf(s);
  if(mode==='visible'&&/(?:^|\s)(?:كامله|كلها|بالكامل|full|whole|entire)(?:\s|$)/.test(rest))mode='full';
  if(mode==='visible'&&/(?:^|\s)(?:جزء|منطقه|region|area|part)(?:\s|$)/.test(rest))mode='region';
  return ok(plan('screenshot',{mode,summary:'screenshot'}));
 }
 for(const x of T.clear){const s=state.slice();if(startsWith(s,x.names))return ok(plan('clear-data',{preset:x.preset,summary:'clear-data'}))}
 {const s=state.slice();const z=named(T.zoom,restOf(s));if(z)return ok(plan('command',{id:z.id,summary:'zoom'}))}
 // Theme, color, language: an optional "make it / switch to" verb, then the choice.
 {
  const s=state.slice();startsWith(s,T.change)||startsWith(s,T.on);
  cut(s,['السمه','سمه','الثيم','ثيم','theme']);
  const theme=named(T.themes,restOf(s));
  if(theme)return ok(plan('theme',{theme:theme.theme,...(theme.darkTone?{darkTone:theme.darkTone}:{}),summary:'theme'}));
 }
 {
  const s=state.slice();startsWith(s,T.change);
  const word=cut(s,['لون التمييز','لون السمه','لون الثيم','لون المتصفح','اللون','لون','accent color','theme color','accent','color','colour']);
  const colors=catalog(ctx,'colors');const color=word&&named(colors,restOf(s).replace(/^(?:ل|الي|to)\s+/,''));
  if(color)return ok(plan('color',{color:color.id,summary:'color'}));
 }
 {
  const s=state.slice();const verb=startsWith(s,T.change);
  const word=cut(s,['لغه الواجهه','لغه المتصفح','اللغه','لغه','language']);
  const rest=restOf(s).replace(/^(?:ل|لل)(?=ال)/,'');
  const lang=named(T.languages,rest)||named(T.languages,rest.replace(/^ل/,''));
  if(lang&&(word||verb))return ok(plan('language',{code:lang.code,summary:'language'}));
 }
 // Toolbar buttons: "اخف زر الالتقاط", "show the screenshot button".
 {
  const s=state.slice();const show=!!startsWith(s,[...T.on,'رجع']),hide=!show&&!!startsWith(s,[...T.off,'شيل','ازل','remove']);
  if((show||hide)&&cut(s,['زر','ايقونه','button','icon'])){
   const item=named(catalog(ctx,'toolbar'),restOf(s));
   if(item)return ok(plan('toolbar',{id:item.id,show,summary:show?'toolbar-show':'toolbar-hide'}));
  }
 }
 if(T.detachAccount.includes(restOf(state.slice())))return ok(plan('account-detach',{summary:'account-detach'}));
 // Switches: [on/off verb] name [for this site].
 {
  const s=state.slice();
  let on=null;
  if(startsWith(s,T.toggle))on='toggle';else if(startsWith(s,T.off))on=false;else if(startsWith(s,T.on))on=true;
  const site=!!cut(s,['لهذا الموقع','في هذا الموقع','على هذا الموقع','للموقع','هنا','لهذا','for this site','on this site','here','this site']);
  if(!site&&cut(s,['في كل المواقع','لكل المواقع','everywhere','for all sites']));
  const f=named(T.features,restOf(s));
  if(f){
   if(site&&!f.site)return fail('noSiteScope');
   // A shortcut's own label typed as the shell shows it («مانع الإعلانات في هذا الموقع», «تخطي مقاطع الفيديو», the owner's
   // map 2026-12-12) runs that command, as its key does; a feature's bare name still opens its settings.
   const labelled=on===null?named(catalog(ctx,'commands'),state.map(w=>w.n).join(' ')):null;
   if(labelled)return ok(plan('command',{id:labelled.id,summary:'command'}));
   if(on===null)return ok(f.settings?plan('settings',{section:f.settings,summary:'settings'}):plan('feature',{id:f.id,on:null,summary:'feature-toggle'}));
   return ok(plan('feature',{id:f.id,on:on==='toggle'?null:on,site,summary:on==='toggle'?'feature-toggle':on?'feature-on':'feature-off'}));
  }
 }
 // Settings: "افتح اعدادات الخصوصيه", "settings privacy", "اعدادات".
 {
  const s=state.slice();startsWith(s,T.open);
  if(startsWith(s,['الاعدادات','اعدادات','اعداد','الضبط','settings','setting','preferences'])){
   const rest=restOf(s).replace(/^(?:ل|لل)(?=ال)/,''),full=s.map(w=>w.n).join(' ');
   if(!rest)return ok(plan('command',{id:'settings',summary:'command'}));
   const section=named(catalog(ctx,'sections'),full)||named(catalog(ctx,'sections'),rest);
   if(section)return ok(plan('settings',{section:section.id,summary:'settings'}));
   return fail('noSection',{phrase:s.map(w=>w.raw).join(' ')});
  }
 }
 // Anything the shell names: shortcut commands, then settings sections.
 {
  const s=state.slice();startsWith(s,T.open)||startsWith(s,T.on);
  const rest=restOf(s),full=s.map(w=>w.n).join(' '),whole=state.map(w=>w.n).join(' ');
  const commands=catalog(ctx,'commands');
  // The label exactly as the shell shows it (it may start with a verb or hold "الى"), then without the soft words.
  const command=named(commands,whole)||named(commands,full)||named(commands,rest);
  if(command)return ok(plan('command',{id:command.id,summary:'command'}));
  const section=named(catalog(ctx,'sections'),full)||named(catalog(ctx,'sections'),rest);
  if(section)return ok(plan('settings',{section:section.id,summary:'settings'}));
 }
 return null;
}

function parse(text,ctx={}){
 const state=words(text);
 if(!state.length)return fail('empty');
 while(startsWith(state,POLITE));
 if(!state.length)return fail('empty');
 const casualOpen=CASUAL_OPEN.get(state.map(word=>word.n).join(' '));
 if(casualOpen)return ok(plan(casualOpen,{summary:casualOpen}));
 // Undo and the person's own names keep their meaning; everything KINAN offers comes next, then tabs and windows.
 if(!startsWith(state.slice(),[...VERBS.find(v=>v[0]==='undo')[1],...VERBS.find(v=>v[0]==='alias-set')[1],...VERBS.find(v=>v[0]==='alias-remove')[1],...VERBS.find(v=>v[0]==='restore')[1]])){
  const feature=featurePlan(state,ctx);
  if(feature)return feature;
 }
 let action=null;
 for(const [name,phrases] of VERBS){if(startsWith(state,phrases)){action=name;break}}
 if(!action&&state[0]){
  // A pronoun glued to the verb ("سكرها", "انقلها", "close it" is handled above): the verb acts on this tab.
  const bare=state[0].n.replace(/(?:ها|هم|ه)$/,'');
  const verb=bare!==state[0].n&&VERBS.find(([,phrases])=>phrases.includes(bare));
  if(verb){action=verb[0];state.splice(0,1,{raw:'this',n:'this'})}
 }
 const tabs=Array.isArray(ctx.tabs)?ctx.tabs:[];
 const ids=list=>list.map(t=>t.id);
 if(!action){
  // No verb: a site name alone switches to it, a URL opens it, anything else is a search offer.
  if(!state.length)return fail('unknown');
  action='open';
 }
 if(action==='undo')return ctx.undo?ok(plan('undo',{summary:'undo'})):fail('nothingToUndo');
 if(action==='new-tab')return ok(plan('new-tab',{summary:'new-tab'}));
 if(action==='new-window')return ok(plan('new-window',{summary:'new-window'}));
 if(action==='private-window')return ok(plan('private-window',{summary:'private-window'}));
 if(action==='restore'){
  const number=state.map(w=>w.n).find(w=>/^\d+$/.test(w));
  return ok(plan('restore',{count:Math.max(1,Math.min(10,Number(number)||1)),summary:'restore'}));
 }
 if(action==='alias-set'){
  if(ctx.private)return fail('private');
  cut(state,['هذا التبويب','هذا الموقع','هذه الصفحه','التبويب','الموقع','هذا','هذه','this tab','this site','this','it']);
  cut(state,['باسم','بإسم','اسمه','اسمها','as','to']);
  const active=tabs.find(t=>t.id===ctx.activeId),host=active&&hostOf(active.url);
  const name=cleanName(state.map(w=>w.raw).join(' '));
  if(!host)return fail('needsWebsite');
  if(!name)return fail('noName');
  return ok(plan('alias-set',{host,name,summary:'alias-set'}));
 }
 if(action==='alias-remove'){
  if(ctx.private)return fail('private');
  const phrase=state.map(w=>w.n).join(' ');
  const found=aliasEntries(ctx.aliases).find(a=>a.n===phrase);
  return found?ok(plan('alias-remove',{host:found.host,name:found.name,summary:'alias-remove'})):fail('noAlias');
 }
 if(action==='search')return searchPlan(state,ctx);

 const where=takeWindow(state);
 const target=windowIndex(where,ctx);
 if(where&&where.kind==='index'&&!target)return fail('noWindow',{index:where.index});
 if(where&&where.kind==='unknown')return fail('noWindow',{name:where.name});

 if(action==='close'&&where&&!state.some(w=>!FILLER.has(w.n))){
  if(where.kind==='private'){const w=(ctx.windows||[]).find(x=>x.private);return w?ok(plan('close-window',{window:w.index,summary:'close-window'})):fail('noWindow')}
  if(target)return ok(plan('close-window',{window:target.index,current:!!target.current,summary:'close-window'}));
 }
 if(action==='group'&&where&&target&&!target.current){
  // "اجمع تبويبات النافذه الثانيه هنا": everything in that window comes here.
  takeTargets(state,ctx);
  return ok(plan('gather',{window:target.index,count:target.tabCount||0,summary:'gather'}));
 }

 // Group names: "في مجموعه اسمها X", "باسم X", "called X".
 let groupName='';
 if(action==='group'){
  const named=state.findIndex(w=>['باسم','بإسم','اسمها','called','named'].includes(w.n));
  if(named>=0){groupName=cleanName(state.splice(named).slice(1).map(w=>w.raw).join(' '))}
  cut(state,['في مجموعه','بمجموعه','في مجموعه جديده','مجموعه','into a group','in a group','into group','group']);
 }
 const targets=takeTargets(state,ctx);
 const found=targets.tabs||[];

 if(action==='open'||action==='switch'){
  const phrase=targets.phrase;
  if(!phrase)return fail('unknown');
  if(found.length===1)return ok(plan('activate',{tabId:found[0].id,title:found[0].title,summary:'activate'}));
  if(found.length>1)return ok(plan('choose',{tabIds:ids(found),summary:'choose'}));
  const typed=targets.raw.trim();
  // A typed address follows the address bar's own rule (ui/address-input.js): «3.14» or «file.pdf» is searched.
  const address=/^https?:\/\/[^\s/?#]+\.[^\s]*$/i.test(typed)?typed:ADDRESS&&ADDRESS.addressTarget(typed);
  if(address)return ok(plan('open-url',{url:address,summary:'open-url'}));
  const site=targets.sites;
  if(site&&site.source!=='category'&&site.source!=='host'&&site.hosts[0])return ok(plan('open-url',{url:'https://'+(site.hosts[0]==='maps.google.com'?'www.google.com/maps':site.hosts[0]),label:site.label||typed,summary:'open-url'}));
  if(action==='switch')return fail('noMatch',{phrase:typed});
  return ok(plan('search',{query:typed,display:typed,summary:'search'}));
 }
 if(!found.length){
  if(targets.kind==='duplicates')return fail('noDuplicates');
  return fail(targets.phrase?'noMatch':'unknown',{phrase:targets.raw});
 }
 const tabIds=ids(found);
 if(action==='close')return ok(plan('close-tabs',{tabIds,undoable:true,summary:'close-tabs'}));
 if(action==='mute')return ok(plan('mute',{tabIds,muted:true,summary:'mute'}));
 if(action==='unmute')return ok(plan('mute',{tabIds,muted:false,summary:'unmute'}));
 if(action==='pin')return ok(plan('pin',{tabIds,pinned:true,summary:'pin'}));
 if(action==='unpin')return ok(plan('pin',{tabIds,pinned:false,summary:'unpin'}));
 if(action==='reload')return ok(plan('reload',{tabIds,summary:'reload'}));
 if(action==='duplicate')return ok(plan('duplicate',{tabIds:tabIds.slice(0,1),summary:'duplicate'}));
 if(action==='move'||(action==='group'&&where)){
  if(where?.kind==='private')return fail('privateMove');
  if(!where||where.kind==='new'||where.kind==='unspecified')return ok(plan('move-window',{tabIds,window:'new',summary:'move-new'}));
  if(!target)return fail('noWindow');
  if(target.current)return fail('sameWindow');
  return ok(plan('move-window',{tabIds,window:target.index,summary:'move-window'}));
 }
 if(action==='group'){
  const name=groupName||cleanName(targets.raw)||'';
  return ok(plan('group',{tabIds,name,summary:'group'}));
 }
 return fail('unknown');
}

// When nothing matched: the closest shortcut commands by shared words with their labels (both languages).
function suggest(text,commands,limit=3){
 const q=normalize(text).split(' ').filter(w=>w.length>1&&!FILLER.has(w));
 if(!q.length||!Array.isArray(commands))return[];
 const scored=[];
 for(const c of commands){
  const label=normalize([c.label,c.labelOther].filter(Boolean).join(' ')),parts=label.split(' ');
  let score=0;
  for(const w of q){
   const bare=w.replace(/^ال/,'');
   if(parts.includes(w)||parts.includes(bare)||parts.includes('ال'+bare))score+=3;
   else if(bare.length>=3&&parts.some(p=>p.includes(bare)||(p.length>=3&&bare.includes(p))))score+=1;
  }
  if(score)scored.push({id:c.id,label:c.label,score});
 }
 return scored.sort((a,b)=>b.score-a.score).slice(0,limit);
}

const api=Object.freeze({normalize,normalizeWord,parse,suggest,hostOf,validHost,cleanName,SITES,CATEGORIES});
if(typeof module==='object'&&module.exports)module.exports=api;else root.KINAN_COMMANDS=api;
})(typeof window==='object'?window:globalThis);
