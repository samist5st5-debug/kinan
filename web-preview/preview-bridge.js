'use strict';
/* KINAN web preview adapter.
   Simulates the Windows-only IPC layer; never launches programs, browsers,
   or a private Electron network session. Browsed websites open outside preview.
   UI remains the exact same HTML/CSS/JS copied from ui/ by build-web-preview.js. */
(function(){
  const home='kinan://home',bookmarksPage='kinan://bookmarks',settingsPage='kinan://settings';
  let engine='google',startupMode='restore',newTabMode='google',restoreTabLimit=35,localProfile={name:''};
  const v='0.9.0-rc.10';
  const previewNotes={};
  let previewReaderPrefs={size:19,width:'normal',theme:'light',font:'sans'};
  const previewVideoSkipDefaults=()=>({enabled:true,notify:true,markers:true,notificationSeconds:4,
    modes:{sponsor:'auto',intro:'auto',outro:'auto',selfpromo:'manual',interaction:'manual',preview:'manual',hook:'manual',filler:'off',music_offtopic:'manual',poi_highlight:'manual'},
    excludedChannels:[],disabledVideos:[],localSegments:{},stats:{segments:0,seconds:0}});
  let previewVideoSkip=previewVideoSkipDefaults();

  let previewExcludedSites=[],previewSessions=[],previewCookies=[
    {name:'session_id',domain:'.example.com',path:'/',secure:true,httpOnly:true,session:false},
    {name:'theme',domain:'www.example.com',path:'/',secure:false,httpOnly:false,session:true},
    {name:'lang',domain:'news.example.org',path:'/',secure:true,httpOnly:false,session:false}];const blockCountListeners=new Set();
  let seq=0,activeId=0;let shortcutBindings=window.KINAN_SHORTCUTS.defaults();const commandListeners=new Set();
  const tabs=[],groups=[],closedTabs=[],listeners=new Set(),focusCallbacks=new Set(),langCallbacks=new Set(),snapshotCallbacks=new Set();
  const initial=()=>({bookmarks:[],bookmarkFolders:[],history:[],downloads:[],apps:[]});
  let askLocation=false,adBlockEnabled=true;const bookmarkUndo=[];const sitePolicies={};
  let persistent=initial();
  try{
    const stored=JSON.parse(localStorage.getItem('kinan-web-preview-state-v1')||'null');
    if(stored && typeof stored==='object'){
      for(const key of ['bookmarks','bookmarkFolders','history'])if(Array.isArray(stored[key]))persistent[key]=stored[key].slice(0,100);
    }
  }catch{}
  const save=()=>{try{localStorage.setItem('kinan-web-preview-state-v1',JSON.stringify({bookmarks:persistent.bookmarks,bookmarkFolders:persistent.bookmarkFolders,history:persistent.history}))}catch{}};
  const current=()=>tabs.find(t=>t.id===activeId);
  const safeUrl=input=>{
    const raw=String(input||'').trim().slice(0,2048);
    if(!raw||raw===home)return home;
    if(raw===bookmarksPage||raw===settingsPage)return raw;
    try{
      const guess=/^https?:\/\//i.test(raw)?raw:/^[\w-]+(\.[\w-]+)+(?::\d+)?(?:\/.*)?$/.test(raw)?'https://'+raw:(engine==='duckduckgo'?'https://duckduckgo.com/?q=':engine==='bing'?'https://www.bing.com/search?q=':engine==='brave'?'https://search.brave.com/search?q=':engine==='qwant'?'https://www.qwant.com/?q=':engine==='startpage'?'https://www.startpage.com/sp/search?query=':'https://www.google.com/search?q=')+encodeURIComponent(raw);
      const url=new URL(guess);
      return ['https:','http:'].includes(url.protocol)?url.href:home;
    }catch{return home}
  };
  const derived=()=>({shortcuts:shortcutBindings,private:false,activeId,groups:groups.map(g=>({...g})),canRestoreTab:closedTabs.length>0,tabs:tabs.map(tab=>({...tab})),
    bookmarks:persistent.bookmarks,bookmarkFolders:persistent.bookmarkFolders,history:persistent.history,downloads:[],apps:[],downloadAskLocation:askLocation,adBlockEnabled,adBlockReady:false,searchEngine:engine,startupMode,newTabMode,restoreTabLimit,localProfile});
  const emit=()=>{
    const s=derived();
    queueMicrotask(()=>{
      for(const fn of listeners)try{fn(s)}catch(error){console.error('preview state handler:',error)}
      // Sample block count for the active web page (the preview has no real blocker).
      let site='';try{const u=new URL(current()?.url||'');if(/^https?:$/.test(u.protocol))site=u.hostname.replace(/^www\./,'')}catch{}
      const sample=site&&adBlockEnabled&&!previewExcludedSites.includes(site)?12:0;
      for(const fn of blockCountListeners)try{fn([[activeId,sample]])}catch{}
      renderPreview();
    });
  };
  const create=(raw,autoHome=false)=>{
    const url=safeUrl(raw);
    const tab={id:++seq,title:url===home?'Home':new URL(url).hostname.replace(/^www\./,''),
      url,loading:false,favicon:'',canGoBack:false,canGoForward:false,muted:false,pinned:false,groupId:null,autoHome};
    tabs.push(tab);activeId=tab.id;
    if(url!==home&&url!==settingsPage&&url!==bookmarksPage)remember(url,tab.title);
    emit();return tab.id;
  };
  const remember=(url,title)=>{
    if(!url||url===home)return;
    persistent.history.unshift({url,title,at:Date.now()});
    persistent.history=persistent.history.slice(0,100);save();
  };
  const navigate=(id,url)=>{
    const tab=tabs.find(t=>t.id===id);if(!tab)return;
    tab.url=safeUrl(url);tab.title=tab.url===home?'Home':new URL(tab.url).hostname.replace(/^www\./,'');
    tab.favicon='';tab.loading=false;
    if(tab.url!==home)remember(tab.url,tab.title);
    emit();
  };
  const notify=()=>{};
  const toast=key=>{
    const locale=document.documentElement.lang==='en'?'en':'ar';
    const i18n=window.KINAN_I18N;
    const msg=i18n?.t(locale,key)||key;
    const toastNode=document.getElementById('notice');
    if(toastNode){
      toastNode.textContent=msg;toastNode.hidden=false;
      setTimeout(()=>{if(toastNode.textContent===msg)toastNode.hidden=true},3400);
    }
  };
  // Price watcher: the preview has no main process, so it keeps a small sample list in memory and simulates a
  // check (a lower price, a target hit, a product back in stock). The real profile channels are in
  // electron/price-watch.js; the UI is the same file the desktop app loads.
  const priceWatchSeed=Date.now();
  const previewHistory=(prices,step=86400000)=>prices.map((price,index)=>({at:priceWatchSeed-(prices.length-1-index)*step,price}));
  // Price compare in the preview: the same store catalog as electron/price-compare/stores (id, group, on by default).
  const previewCompareCatalog=[["amazon","general",1],["noon","general",1],["ikea","home",1],["namshi","fashion",1],["centrepoint","fashion",1],["aliexpress","global",1],["shein","global",1],["trendyol","global",1],["ebay","global",1],["amazonae","global",1],["amazonus","global",1],["extra","electronics",1],["jarir","electronics",1],["saco","electronics",1],["virgin","electronics",1],["sharafdg","electronics",1],["blackbox","electronics",1],["danube","grocery",1],["panda","grocery",1],["lulu","grocery",1],["tamimi","grocery",1],["carrefour","grocery",1],["nahdi","pharmacy",1],["niceone","pharmacy",1],["dawaa","pharmacy",1],["sephora","pharmacy",1]].map(([id,group,on])=>({id,group,defaultOn:!!on}));
  const previewOffer=(store,url,price,match,score)=>({store,url,title:'Sony WH-1000XM5',price,previous:null,currency:'SAR',available:true,match,score,image:'',
    status:'ok',failures:0,notifiedPrice:null,checkedAt:priceWatchSeed-18*60000,history:[{at:priceWatchSeed-18*60000,price}]});
  let previewPriceWatch={
    catalog:previewCompareCatalog,compare:{enabled:true,city:'jeddah',stores:{}},
    enabled:true,notify:true,minDrop:1,intervalMinutes:360,lastCheck:priceWatchSeed-18*60000,
    items:[
      {id:'pw-headphones',url:'https://sony.example/wh-1000xm5',site:'sony.example',title:'Sony WH-1000XM5 Wireless Headphones',
        price:1249,previous:1499,low:1199,currency:'SAR',target:1200,targetHitAt:0,notifiedPrice:1249,available:true,status:'ok',
        notify:true,addedAt:priceWatchSeed-12*86400000,checkedAt:priceWatchSeed-18*60000,failures:0,nextCheckAt:priceWatchSeed+5*3600000,
        history:previewHistory([1499,1449,1399,1349,1299,1249]),
        compare:{status:'done',searched:20,at:priceWatchSeed-18*60000},
        offers:[previewOffer('jarir','https://www.jarir.com/sa-en/sony-wh-1000xm5.html',1179,'sure',0.97),
          previewOffer('extra','https://www.extra.com/en-sa/sony-wh-1000xm5',1229,'sure',0.95),
          previewOffer('noon','https://www.noon.com/saudi-en/sony-wh-1000xm5/',1199,'likely',0.78),
          previewOffer('amazonae','https://www.amazon.ae/dp/B09XS7JWHH',1165,'sure',0.93)]},
      {id:'pw-keyboard',url:'https://keychron.example/k8-pro',site:'keychron.example',title:'Keychron K8 Pro Wireless Keyboard',
        price:349,previous:389,low:329,currency:'SAR',target:360,targetHitAt:priceWatchSeed-3600000,notifiedPrice:349,available:true,status:'ok',
        notify:true,addedAt:priceWatchSeed-9*86400000,checkedAt:priceWatchSeed-18*60000,failures:0,nextCheckAt:priceWatchSeed+5*3600000,
        history:previewHistory([389,379,369,349],43200000)},
      {id:'pw-lamp',url:'https://xiaomi.example/smart-lamp',site:'xiaomi.example',title:'Xiaomi Smart Desk Lamp',
        price:null,previous:null,low:149,currency:'SAR',target:null,targetHitAt:0,notifiedPrice:null,available:false,status:'outofstock',
        notify:false,addedAt:priceWatchSeed-5*86400000,checkedAt:priceWatchSeed-18*60000,failures:0,nextCheckAt:priceWatchSeed+5*3600000,
        history:previewHistory([179,169,159,149],43200000)}
    ]
  };
  let priceWatchCursor=0;
  const previewPriceWatchSamples=[
    {url:'https://kinan.store/desk-lamp',site:'kinan.store',title:'KINAN Studio Desk Lamp',price:219,previous:249,low:199},
    {url:'https://anker.example/737-power-bank',site:'anker.example',title:'Anker 737 Power Bank',price:449,previous:499,low:419},
    {url:'https://logitech.example/mx-master-3s',site:'logitech.example',title:'Logitech MX Master 3S',price:329,previous:369,low:299}
  ];
  const clonePriceWatch=()=>JSON.parse(JSON.stringify(previewPriceWatch));
  const previewPriceWatchItem=id=>previewPriceWatch.items.find(item=>item.id===id)||null;
  const previewPriceWatchHost=url=>{try{return new URL(url).hostname.replace(/^www\./,'')}catch{return''}};
  const previewPriceWatchAdd=payload=>{
    const now=Date.now();
    const link=payload&&typeof payload==='object'&&typeof payload.url==='string'?payload.url:'';
    const tab=current();
    let url=link;
    if(!url&&tab&&/^https?:/i.test(tab.url||''))url=tab.url;
    let parsed=null;
    if(url){try{parsed=new URL(url)}catch{return{ok:false,error:'no-page'}}if(!/^https?:$/.test(parsed.protocol))return{ok:false,error:'no-page'}}
    const href=parsed?parsed.href:'';
    const existing=href?previewPriceWatch.items.find(item=>item.url===href):null;
    if(existing){
      existing.checkedAt=now;existing.previous=existing.price;
      if(existing.price!=null&&existing.price>1)existing.price=Math.max(1,Math.round(existing.price*0.98*100)/100);
      existing.history.push({at:now,price:existing.price});
      return{ok:true,state:clonePriceWatch(),item:{...existing},updated:true};
    }
    if(previewPriceWatch.items.length>=30)return{ok:false,error:'limit'};
    const sample=previewPriceWatchSamples[priceWatchCursor++%previewPriceWatchSamples.length];
    const site=href?previewPriceWatchHost(href):sample.site;
    const item={id:'pw-'+now.toString(36)+priceWatchCursor,url:href||sample.url,site,title:link?'Product on '+site:sample.title,
      price:sample.price,previous:sample.previous,low:Math.min(sample.low,sample.price),currency:'SAR',target:null,targetHitAt:0,
      notifiedPrice:null,available:true,status:'ok',notify:true,addedAt:now,checkedAt:now,failures:0,
      nextCheckAt:now+previewPriceWatch.intervalMinutes*60000,history:[{at:now,price:sample.price}]};
    previewPriceWatch.items.unshift(item);
    return{ok:true,state:clonePriceWatch(),item:{...item},updated:false};
  };
  const previewPriceWatchCheck=id=>{
    const now=Date.now();
    let changed=0,drops=0,targets=0;
    const events=[];
    for(const item of previewPriceWatch.items){
      if(id&&id!=='all'&&item.id!==id)continue;
      item.checkedAt=now;item.failures=0;item.nextCheckAt=now+previewPriceWatch.intervalMinutes*60000;
      if(item.status==='outofstock'){
        item.status='ok';item.available=true;
        if(item.price==null)item.price=item.low!=null?item.low:199;
        events.push({type:'restock',id:item.id,price:item.price,before:null});changed++;
        continue;
      }
      if(item.price==null)continue;
      const before=item.price,next=Math.max(1,Math.round(before*0.975*100)/100);
      item.previous=before;item.price=next;item.low=item.low==null?next:Math.min(item.low,next);
      item.history.push({at:now,price:next});
      if(item.history.length>48)item.history.splice(0,item.history.length-48);
      changed++;drops++;
      if(item.target!=null&&next<=item.target&&!item.targetHitAt){
        item.targetHitAt=now;targets++;events.push({type:'target',id:item.id,price:next,before,target:item.target});
      }
    }
    previewPriceWatch.lastCheck=now;
    return{ok:true,state:clonePriceWatch(),changed,drops,targets,events};
  };

  const api={
    onCommand:fn=>{commandListeners.add(fn);return()=>commandListeners.delete(fn)},
    shortcutsSet:async(id,key)=>{const result=id==='reset'?{ok:true,bindings:window.KINAN_SHORTCUTS.defaults()}:window.KINAN_SHORTCUTS.change(shortcutBindings,id,key);if(result.ok){shortcutBindings=result.bindings;emit()}return result},
    shortcutRun:async(id,targetId=activeId)=>{
      if(id==='newTab')return api.newTab();if(id==='newAfter')return api.newTabAfter(targetId);
      if(id==='closeTab')return api.closeTab(targetId);if(id==='restoreTab')return api.restoreTab();
      if(id==='nextTab')return api.nextTab();if(id==='previousTab')return api.previousTab();
      if(id==='duplicate')return api.duplicateTab(targetId);if(id==='pin'){const t=tabs.find(t=>t.id===targetId);return api.pinTab(targetId,!t?.pinned)}
      if(id==='group')return api.groupTab(targetId,'new');if(id==='mute'){const t=tabs.find(t=>t.id===targetId);return api.muteTab(targetId,!t?.muted)}
      if(id==='address'){for(const fn of focusCallbacks)fn();return true}
      if(id==='home')return api.home();if(id==='settings'||id==='bookmarks')return create(id==='settings'?settingsPage:bookmarksPage);
      if(/^tab[1-9]$/.test(id)){const n=Number(id.slice(3));return api.activate(tabs[n===9?tabs.length-1:n-1]?.id)}
      if(['back','forward','reload','print','save','fullscreen','newWindow','privateWindow'].includes(id)){toast('preview');return true}
      for(const fn of commandListeners)fn(id);return true;
    },
    groupAction:async(id,action)=>{if(action==='ungroup'){for(const t of tabs)if(t.groupId===id)t.groupId=null}else if(action==='close'){for(const t of [...tabs])if(t.groupId===id)await api.closeTab(t.id)}const i=groups.findIndex(g=>g.id===id);if(i>=0)groups.splice(i,1);emit();return true},
    historyRemoveSelected:async items=>{const keys=new Set(items.map(x=>JSON.stringify([x.url,x.at])));persistent.history=persistent.history.filter(x=>!keys.has(JSON.stringify([x.url,x.at])));save();emit();return true},
    downloadSource:async()=>false,appIconRefresh:async()=>{toast('preview');return false},
    state:async()=>derived(),
    appVersion:async()=>v,
    uiPreferences:async()=>{
      // ?setup (or #setup) opens the first-run setup window in the preview.
      const setup=/[?&#]setup\b/.test(location.href);
      try{return{ui:JSON.parse(localStorage.getItem('kinan-web-preview-ui-v1')||'null'),
        searchEngine:engine,setup,version:v}}catch{return{ui:null,searchEngine:engine,setup,version:v}}
    },
    uiPreferencesSet:async value=>{
      if(!value||typeof value!=='object')return false;
      try{localStorage.setItem('kinan-web-preview-ui-v1',JSON.stringify(value));return true}
      catch{return false}
    },
    // The browser preview has no native file dialog; the studio buttons stay inert instead of throwing.
    themeImport:async()=>({status:'canceled'}),
    themeExport:async()=>({status:'canceled'}),
    adblockStatus:async()=>({enabled:adBlockEnabled,ready:false,rules:16,blocked:0,updatedAt:0}),
    adblockSetEnabled:async value=>{adBlockEnabled=!!value;emit();return true},
    adblockRefresh:async()=>({ok:false,error:'preview',rules:16}),
    // Block report: the preview has no network, so it shows a fixed sample.
    adblockReport:async()=>{
      let site='';try{const u=new URL(current()?.url||'');if(/^https?:$/.test(u.protocol))site=u.hostname.replace(/^www\./,'')}catch{}
      const off=previewExcludedSites.includes(site);
      return{enabled:adBlockEnabled,ready:false,site,siteOff:off,private:false,
        count:site&&!off&&adBlockEnabled?12:0,domains:site&&!off&&adBlockEnabled?[{domain:'ads.example.net',count:7},{domain:'tracker.example.org',count:5}]:[],
        totals:{month:'',monthCount:340,total:2715}};
    },
    adblockSiteOff:async off=>{
      let site='';try{site=new URL(current()?.url||'').hostname.replace(/^www\./,'')}catch{}
      if(!site)return false;previewExcludedSites=previewExcludedSites.filter(x=>x!==site);if(off)previewExcludedSites.unshift(site);return true;
    },
    adblockAllowedSites:async()=>[...previewExcludedSites],
    // Price watcher: same five calls and reply shapes as electron/price-watch.js, sample data only.
    priceWatchState:async()=>clonePriceWatch(),
    priceWatchAdd:async payload=>previewPriceWatchAdd(payload),
    priceWatchRemove:async id=>{
      previewPriceWatch.items=id==='all'?[]:previewPriceWatch.items.filter(item=>item.id!==id);
      return{ok:true};
    },
    priceWatchSettings:async patch=>{
      if(!patch||typeof patch!=='object')return{ok:false,error:'invalid'};
      if(typeof patch.itemId==='string'){
        const item=previewPriceWatchItem(patch.itemId);
        if(!item)return{ok:false,error:'missing'};
        if(Object.hasOwn(patch,'target')){
          const target=Number(patch.target);
          item.target=Number.isFinite(target)&&target>0?Math.round(target*100)/100:null;
          item.targetHitAt=0;
        }
        if(typeof patch.notify==='boolean')item.notify=patch.notify;
      }else{
        if(typeof patch.enabled==='boolean')previewPriceWatch.enabled=patch.enabled;
        if(typeof patch.notify==='boolean')previewPriceWatch.notify=patch.notify;
        if([0,1,2,3,5,10].includes(Number(patch.minDrop)))previewPriceWatch.minDrop=Number(patch.minDrop);
        if([60,180,360,720,1440].includes(Number(patch.intervalMinutes)))previewPriceWatch.intervalMinutes=Number(patch.intervalMinutes);
        if(typeof patch.compareEnabled==='boolean')previewPriceWatch.compare.enabled=patch.compareEnabled;
        if(typeof patch.city==='string'&&patch.city)previewPriceWatch.compare.city=patch.city;
        if(patch.store&&previewCompareCatalog.some(store=>store.id===patch.store.id)&&typeof patch.store.on==='boolean')previewPriceWatch.compare.stores[patch.store.id]=patch.store.on;
      }
      return{ok:true};
    },
    priceWatchCheck:async id=>previewPriceWatchCheck(typeof id==='string'&&id!=='all'?id:''),
    // Compare finishes at once in the preview: the item keeps its sample offers and is marked searched.
    priceWatchCompare:async id=>{
      const item=previewPriceWatchItem(id);
      if(!item)return{ok:false,error:'missing'};
      if(previewPriceWatch.compare.enabled===false)return{ok:false,error:'off'};
      item.offers=Array.isArray(item.offers)?item.offers:[];
      item.compare={status:'done',searched:previewCompareCatalog.filter(store=>previewPriceWatch.compare.stores[store.id]??store.defaultOn).length,at:Date.now()};
      return{ok:true,state:clonePriceWatch()};
    },
    priceWatchOffer:async payload=>{
      const item=previewPriceWatchItem(payload?.itemId);
      if(!item||payload?.action!=='reject'||!(item.offers||[]).some(offer=>offer.url===payload.url))return{ok:false,error:'invalid'};
      item.offers=item.offers.filter(offer=>offer.url!==payload.url);
      return{ok:true};
    },
    // Named sessions are kept in memory only in the preview; opening one shows a notice.
    sessionsList:async()=>previewSessions.map(x=>({id:x.id,name:x.name,savedAt:x.savedAt,tabs:x.tabs,groups:x.groups})),
    sessionSave:async(name,groupId)=>{const label=String(name||'').trim().slice(0,60);if(!label)return false;
      const list=groupId?tabs.filter(t=>t.groupId===groupId):tabs;const id='p'+Date.now().toString(36)+previewSessions.length;
      previewSessions.unshift({id,name:label,savedAt:Date.now(),tabs:list.length,groups:new Set(list.map(t=>t.groupId).filter(Boolean)).size});return id},
    sessionUpdate:async id=>{const x=previewSessions.find(s=>s.id===id);if(!x)return false;x.tabs=tabs.length;x.savedAt=Date.now();return true},
    sessionRename:async(id,name)=>{const x=previewSessions.find(s=>s.id===id),label=String(name||'').trim().slice(0,60);if(!x||!label)return false;x.name=label;return true},
    sessionDelete:async id=>{const n=previewSessions.length;previewSessions=previewSessions.filter(s=>s.id!==id);return previewSessions.length!==n},
    sessionOpen:async()=>{toast('previewLimitedFeature');return true},
    // Reader mode needs a real page; the preview keeps only the look settings.
    readerToggle:async()=>({ok:false,reason:'not-article'}),
    sitePermissionsList:async()=>[{origin:'https://maps.example.com',permissions:{geolocation:'allow',notifications:'block'}}],
    sitePermissionsReset:async()=>true,
    // Site notes, in memory for the preview.
    noteGet:async()=>{let u;try{u=new URL(current()?.url||'')}catch{}if(!u||!/^https?:$/.test(u.protocol))return{available:false};
      const site=u.hostname.replace(/^www\./,''),page=site+u.pathname+u.search;
      return{available:true,site_name:site,site:previewNotes['site:'+site]?{key:'site:'+site,...previewNotes['site:'+site]}:null,page:previewNotes['page:'+page]?{key:'page:'+page,...previewNotes['page:'+page]}:null}},
    noteSet:async(scope,text)=>{let u;try{u=new URL(current()?.url||'')}catch{return false}
      const site=u.hostname.replace(/^www\./,''),key=scope==='page'?'page:'+site+u.pathname+u.search:'site:'+site;
      if(!String(text).trim())delete previewNotes[key];else previewNotes[key]={text:String(text),url:u.href,title:current()?.title||'',updatedAt:Date.now()};return true},
    notesList:async(q='')=>Object.entries(previewNotes).map(([key,n])=>({key,scope:key.startsWith('page:')?'page':'site',target:key.slice(5),...n})).filter(n=>!q||n.text.includes(q)||n.target.includes(q)).sort((a,b)=>b.updatedAt-a.updatedAt),
    noteDelete:async key=>{if(!previewNotes[key])return false;delete previewNotes[key];return true},
    notesExport:async()=>{toast('previewLimitedFeature');return{status:'cancelled'}},
    readerPrefs:async()=>({...previewReaderPrefs}),
    readerPrefsSet:async prefs=>{Object.assign(previewReaderPrefs,prefs&&typeof prefs==='object'?prefs:{});return{...previewReaderPrefs}},
    // Cookie manager: a fixed sample jar (no values) in the preview.
    cookiesSites:async()=>{const m=new Map();for(const c of previewCookies){const site=c.domain.replace(/^\./,'').replace(/^www\./,'');m.set(site,{site,count:(m.get(site)?.count||0)+1,bytes:0})}return[...m.values()]},
    cookiesForSite:async site=>previewCookies.filter(c=>c.domain.replace(/^\./,'').replace(/^www\./,'')===site).map(c=>({...c,size:24,expires:c.session?null:Date.now()+864e5*30})),
    cookieRemove:async c=>{const n=previewCookies.length;previewCookies=previewCookies.filter(x=>!(x.name===c.name&&x.domain===c.domain&&x.path===c.path));return previewCookies.length!==n},
    cookiesRemoveSite:async site=>{previewCookies=previewCookies.filter(c=>c.domain.replace(/^\./,'').replace(/^www\./,'')!==site);return true},
    adblockAllowedRemove:async site=>{const n=previewExcludedSites.length;previewExcludedSites=previewExcludedSites.filter(x=>x!==site);return previewExcludedSites.length!==n},
    showUiContextMenu:async()=>false,
    warpStatus:async()=>({supported:false,installed:false,status:'unsupported',verified:null}),
    warpAction:async()=>({ok:false,error:'unsupported'}),
    warpOpenDownload:async()=>false,
    warpOpenClient:async()=>false,
    kinanVpnState:async()=>({supported:false,runtimeAvailable:false,profiles:[],protectionAvailable:false}),
    kinanVpnImport:async()=>({ok:false,error:'unsupported'}),
    kinanVpnAction:async()=>({ok:false,error:'unsupported'}),
    kinanVpnRemove:async()=>({ok:false,error:'unsupported'}),
    vpnProfiles:async()=>({supported:false,profiles:[]}),
    vpnAction:async()=>({ok:false,error:'unsupported'}),
    vpnOpenSettings:async()=>false,
    videoSkipSettings:async()=>JSON.parse(JSON.stringify(previewVideoSkip)),
    videoSkipCurrent:async()=>{
      let id='';try{const u=new URL(current()?.url||'');if(u.hostname==='www.youtube.com'||u.hostname==='youtube.com')id=u.searchParams.get('v')||''}catch{}
      if(!/^[A-Za-z0-9_-]{11}$/.test(id))id='';
      return{supported:!!id,videoId:id,settings:JSON.parse(JSON.stringify(previewVideoSkip)),channelId:'',paused:previewVideoSkip.disabledVideos.includes(id),segments:[]};
    },
    videoSkipJump:async()=>false,
    videoSkipSet:async patch=>{
      if(!patch||typeof patch!=='object')return{ok:false};
      if(patch.reset===true){previewVideoSkip=previewVideoSkipDefaults();emit();return{ok:true,settings:JSON.parse(JSON.stringify(previewVideoSkip))}}
      for(const field of ['enabled','notify','markers'])if(typeof patch[field]==='boolean')previewVideoSkip[field]=patch[field];
      if([2,4,6,8].includes(patch.notificationSeconds))previewVideoSkip.notificationSeconds=patch.notificationSeconds;
      if(patch.modes&&typeof patch.modes==='object')for(const [key,value] of Object.entries(patch.modes))
        if(Object.hasOwn(previewVideoSkip.modes,key)&&['auto','manual','marker','off'].includes(value))previewVideoSkip.modes[key]=value;
      if(typeof patch.excludeChannel==='string'&&!previewVideoSkip.excludedChannels.includes(patch.excludeChannel))previewVideoSkip.excludedChannels.push(patch.excludeChannel);
      if(typeof patch.includeChannel==='string')previewVideoSkip.excludedChannels=previewVideoSkip.excludedChannels.filter(x=>x!==patch.includeChannel);
      if(patch.clearExclusions)previewVideoSkip.excludedChannels=[];
      if(patch.clearStats)previewVideoSkip.stats={segments:0,seconds:0};
      if(patch.disableVideo&&!previewVideoSkip.disabledVideos.includes(patch.disableVideo))previewVideoSkip.disabledVideos.push(patch.disableVideo);
      if(patch.enableVideo)previewVideoSkip.disabledVideos=previewVideoSkip.disabledVideos.filter(x=>x!==patch.enableVideo);
      if(patch.addLocal?.videoId){const {videoId,start,end}=patch.addLocal;if(end>start){(previewVideoSkip.localSegments[videoId]??=[]).push({segment:[start,end],category:'sponsor'})}}
      if(patch.removeLocal?.videoId){const {videoId,index}=patch.removeLocal;previewVideoSkip.localSegments[videoId]?.splice(index,1)}
      emit();return{ok:true,settings:JSON.parse(JSON.stringify(previewVideoSkip))};
    },
    newTab:async url=>create(url||(newTabMode==='kinan'?home:'https://www.google.com/')),
    newTabAfter:async (id,url)=>{
      const index=tabs.findIndex(t=>t.id===id);
      const created=create(url||(newTabMode==='kinan'?home:'https://www.google.com/'));
      if(index>=0)tabs.splice(index+1,0,tabs.pop());
      emit();return created;
    },
    reorderTab:async (id,targetId,after)=>{
      const i=tabs.findIndex(t=>t.id===id);if(i<0||id===targetId)return false;
      const tab=tabs.splice(i,1)[0],target=tabs.findIndex(t=>t.id===targetId);
      if(target<0){tabs.splice(i,0,tab);return false}
      let j=target+(after?1:0),count=tabs.filter(t=>t.pinned).length;
      j=tab.pinned?Math.min(j,count):Math.max(j,count);
      tabs.splice(j,0,tab);emit();return true;
    },
    duplicateTab:async id=>{
      const source=tabs.find(t=>t.id===id);if(!source)return null;
      const made=create(source.url),tab=tabs.pop(),index=tabs.findIndex(t=>t.id===id);
      tabs.splice(index+1,0,tab);emit();return made;
    },
    reloadTab:async id=>{emit();return tabs.some(t=>t.id===id)},
    pinTab:async (id,pin)=>{
      const i=tabs.findIndex(t=>t.id===id);if(i<0)return false;
      const tab=tabs.splice(i,1)[0];tab.pinned=!!pin;
      tabs.splice(tabs.filter(t=>t.pinned).length,0,tab);emit();return true;
    },
    muteTab:async (id,mute)=>{
      const tab=tabs.find(t=>t.id===id);if(!tab)return false;
      tab.muted=!!mute;emit();return true;
    },
    closeTabs:async (id,which)=>{
      const index=tabs.findIndex(t=>t.id===id);if(index<0)return false;
      const victims=tabs.filter((t,i)=>t.id!==id&&(which==='others'||(which==='before'?i<index:i>index))).map(t=>t.id);
      for(const victim of victims)await api.closeTab(victim);
      return true;
    },
    moveTabWindow:async id=>{
      const tab=tabs.find(t=>t.id===id);if(!tab)return false;
      // This preview cannot move a real Chromium view.
      window.open(window.location.href,'_blank','noopener');
      toast('previewLimitedFeature');return false;
    },
    groupTab:async (id,groupId)=>{
      const tab=tabs.find(t=>t.id===id);if(!tab)return false;
      if(groupId===null){tab.groupId=null;emit();return true}
      if(groupId==='new'){
        const newId='g'+Date.now()+'-'+Math.random().toString(36).slice(2,5);
        groups.push({id:newId,name:'',color:['teal','violet','blue','amber'][groups.length%4],collapsed:false});
        tab.groupId=newId;emit();return true;
      }
      const group=groups.find(g=>g.id===groupId);
      if(!group)return false;
      group.collapsed=false;tab.groupId=groupId;emit();return true;
    },
    // Several tabs in one call, as main's group-tabs: 'new' always makes a new group of exactly these tabs.
    groupTabs:async (ids,groupId)=>{
      const picked=(Array.isArray(ids)?ids:[]).map(id=>tabs.find(t=>t.id===id)).filter(Boolean);if(!picked.length)return{ok:false,error:'tabs'};
      if(groupId===null){for(const t of picked)t.groupId=null;emit();return{ok:true,groupId:null}}
      let id=groupId;
      if(id==='new'){id='g'+Date.now()+'-'+Math.random().toString(36).slice(2,5);groups.push({id,name:'',color:['teal','violet','blue','amber'][groups.length%4],collapsed:false})}
      else{const group=groups.find(g=>g.id===id);if(!group)return{ok:false,error:'group'};group.collapsed=false}
      for(const t of picked){t.groupId=id;t.pinned=false}emit();return{ok:true,groupId:id};
    },
    updateGroup:async(id,changes)=>{
      const group=groups.find(g=>g.id===id);
      if(!group||!changes||typeof changes!=='object')return false;
      if(Object.hasOwn(changes,'name'))group.name=String(changes.name||'').trim().slice(0,32);
      if(Object.hasOwn(changes,'color')&&['teal','violet','blue','amber'].includes(changes.color))group.color=changes.color;
      if(Object.hasOwn(changes,'collapsed')){
        group.collapsed=!!changes.collapsed;
        if(group.collapsed&&current()?.groupId===id){
          const other=tabs.find(t=>t.groupId!==id);
          if(other)activeId=other.id;else create(home);
        }
      }
      emit();return true;
    },
    restoreTab:async()=>{
      const closed=closedTabs.shift();if(!closed)return false;
      if(tabs.length===1&&tabs[0].autoHome&&!tabs[0].pinned)tabs.pop();
      const id=create(closed.url),tab=tabs.pop();
      tab.pinned=!!closed.pinned;
      tab.groupId=groups.some(g=>g.id===closed.groupId)?closed.groupId:null;
      const pinned=tabs.filter(t=>t.pinned).length;
      const index=tab.pinned?Math.min(closed.index,pinned):Math.max(closed.index,pinned);
      tabs.splice(Math.min(index,tabs.length),0,tab);
      activeId=id;emit();return true;
    },
    savePage:async()=>{toast('previewLimitedFeature');return{status:'cancelled'}},
    newWindow:async()=>{window.open(window.location.href,'_blank','noopener');return true},
    activate:async id=>{if(tabs.some(t=>t.id===id)){activeId=id;emit()}},
    nextTab:async()=>{const i=tabs.findIndex(t=>t.id===activeId);if(i>=0&&tabs.length>0){activeId=tabs[(i+1)%tabs.length].id;emit()}},
    previousTab:async()=>{const i=tabs.findIndex(t=>t.id===activeId);if(i>=0&&tabs.length>0){activeId=tabs[(i-1+tabs.length)%tabs.length].id;emit()}},
    closeTab:async id=>{
      const idx=tabs.findIndex(t=>t.id===id);if(idx<0)return;
      const tab=tabs.splice(idx,1)[0];
      closedTabs.unshift({url:tab.url,title:tab.title,index:idx,groupId:tab.groupId,pinned:tab.pinned});
      closedTabs.length=Math.min(closedTabs.length,20);
      for(let i=groups.length-1;i>=0;i--)if(!tabs.some(t=>t.groupId===groups[i].id))groups.splice(i,1);
      if(activeId===id)activeId=tabs[Math.min(idx,tabs.length-1)]?.id||0;
      if(!tabs.length)create(home,true);else emit();
    },
    navigate:async(id,url)=>navigate(id,url),
    home:async()=>navigate(activeId,home),
    back:async()=>{},
    forward:async()=>{},
    reload:async()=>{emit()},
    private:async()=>{toast('previewPrivateDisclaimer');return false},
    bounds:async()=>{},
    uiOverlay:async()=>true,
    setChromeTheme:async()=>true,
    setLanguage:async(lang)=>{for(const fn of langCallbacks)try{fn(lang)}catch{};return true},
    profileUpdate:async name=>{
      const normalized=String(name||'').trim().slice(0,48);
      if(!normalized)return false;
      localProfile={name:normalized};emit();return true;
    },
    systemInfo:async()=>({
      version:v,platform:'web-preview',arch:'—',
      logicalProcessors:navigator.hardwareConcurrency||'—',
      memoryMB:'—',processCount:'—',storage:'preview'
    }),
    systemDefaultApps:async()=>false,
    performancePreference:async(key,value)=>{
      if(key!=='restoreTabLimit'||![10,20,35].includes(value))return false;
      restoreTabLimit=value;emit();return true;
    },
    browserSettingsReset:async()=>{
      const language=document.documentElement.lang==='en'?'en':'ar';
      const text=window.KINAN_I18N?.t(language,'kxResetWarning')||'Reset?';
      if(!window.confirm(text))return false;
      engine='google';startupMode='restore';newTabMode='google';
      askLocation=false;restoreTabLimit=35;
      for(const key of Object.keys(sitePolicies))delete sitePolicies[key];
      emit();return true;
    },
    browserPreference:async(key,value)=>{
      const allowed={searchEngine:['google','duckduckgo','bing','brave','qwant','startpage'],startupMode:['restore','home','google'],
        newTabMode:['google','kinan']};
      if(!allowed[key]?.includes(value))return false;
      if(key==='searchEngine')engine=value;
      if(key==='startupMode')startupMode=value;
      if(key==='newTabMode')newTabMode=value;
      emit();return true;
    },
    sidebarLayout:async()=>true,
    pageZoom:async(value)=>(globalThis.__kinanPreviewZoom=Math.round(Math.min(5,Math.max(.25,Number(value)||1))*100)/100),
    pageZoomStep:async(direction)=>{const L=[.25,.33,.5,.67,.75,.8,.9,1,1.1,1.25,1.5,1.75,2,2.5,3,4,5];const z=globalThis.__kinanPreviewZoom||1;return globalThis.__kinanPreviewZoom=direction<0?([...L].reverse().find(l=>l<z-1e-9)??.25):(L.find(l=>l>z+1e-9)??5)},
    pagePrint:async()=>{toast('previewLimitedFeature');return false},
    pageFind:async()=>false,
    windowMinimize:async()=>false,
    windowToggleMaximize:async()=>false,
    windowFullscreen:async()=>false,
    windowClose:async()=>{toast('previewLimitedFeature');return false},
    bookmarkSave:async({url,title,folderId})=>{
      const safe=safeUrl(url);
      if(!/^https?:\/\//.test(safe))return false;
      if(folderId&&!persistent.bookmarkFolders.some(f=>f.id===folderId))return false;
      const name=String(title||new URL(safe).hostname).trim().slice(0,120);
      const item=persistent.bookmarks.find(b=>b.url===safe);
      if(item){item.title=name;item.folderId=folderId||null}
      else persistent.bookmarks.push({url:safe,title:name,folderId:folderId||null});
      save();emit();return true;
    },
    bookmarkReorderSelected:async(urls,targetURL,after=false)=>{
      if(!Array.isArray(urls)||urls.length>500)return false;
      const ids=new Set(urls),target=persistent.bookmarks.find(b=>b.url===targetURL);
      if(!target||ids.has(targetURL))return false;
      const moved=persistent.bookmarks.filter(b=>ids.has(b.url));
      if(moved.length!==ids.size)return false;
      persistent.bookmarks=persistent.bookmarks.filter(b=>!ids.has(b.url));
      persistent.bookmarks.splice(persistent.bookmarks.findIndex(b=>b.url===targetURL)+(after?1:0),0,...moved.map(b=>({...b,folderId:target.folderId||null})));save();emit();return true;
    },
    bookmarkFolderCreate:async(name,parentId=null)=>{
      if(parentId&&!persistent.bookmarkFolders.some(f=>f.id===parentId))return false;
      const clean=String(name||'').trim().slice(0,50);
      if(!clean||persistent.bookmarkFolders.length>=100)return false;
      const folder={id:'f'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),name:clean,parentId:parentId||null};
      persistent.bookmarkFolders.push(folder);save();emit();return folder;
    },
    bookmarkFolderRename:async(id,name)=>{
      const folder=persistent.bookmarkFolders.find(x=>x.id===id);
      const clean=String(name||'').trim().slice(0,50);
      if(!folder||!clean)return false;
      folder.name=clean;save();emit();return true;
    },
    bookmarkUpdate:async(oldURL,data)=>{
      const item=persistent.bookmarks.find(b=>b.url===oldURL),url=safeUrl(data?.url),title=String(data?.title||'').trim().slice(0,120);
      if(!item||!title||!(url.startsWith('https://')||url.startsWith('http://'))||persistent.bookmarks.some(b=>b!==item&&b.url===url))return false;
      item.url=url;item.title=title;save();emit();return true;
    },
    bookmarkFolderReorder:async(id,targetId,after=false)=>{
      const a=persistent.bookmarkFolders.find(f=>f.id===id),b=persistent.bookmarkFolders.find(f=>f.id===targetId);
      if(!a||!b||a===b||(a.parentId||null)!==(b.parentId||null))return false;
      persistent.bookmarkFolders=persistent.bookmarkFolders.filter(f=>f!==a);
      persistent.bookmarkFolders.splice(persistent.bookmarkFolders.indexOf(b)+(after?1:0),0,a);save();emit();return true;
    },
    bookmarkFolderDeleteTree:async id=>{
      if(!persistent.bookmarkFolders.some(f=>f.id===id))return false;
      bookmarkUndo.unshift({bookmarks:persistent.bookmarks.map(b=>({...b})),bookmarkFolders:persistent.bookmarkFolders.map(f=>({...f}))});
      const ids=new Set([id]);let change=true;
      while(change){change=false;for(const f of persistent.bookmarkFolders)if(ids.has(f.parentId)&&!ids.has(f.id)){ids.add(f.id);change=true}}
      persistent.bookmarkFolders=persistent.bookmarkFolders.filter(f=>!ids.has(f.id));
      persistent.bookmarks=persistent.bookmarks.filter(b=>!ids.has(b.folderId));save();emit();return true;
    },
    bookmarkFolderMove:async(id,parentId=null)=>{
      const node=persistent.bookmarkFolders.find(f=>f.id===id);
      if(!node||(parentId&&!persistent.bookmarkFolders.some(f=>f.id===parentId)))return false;
      const seen=new Set([id]);let parent=parentId;
      while(parent){
        if(seen.has(parent))return false;
        seen.add(parent);
        parent=persistent.bookmarkFolders.find(f=>f.id===parent)?.parentId||null;
      }
      node.parentId=parentId;save();emit();return true;
    },
    bookmarkFolderDelete:async id=>{
      const index=persistent.bookmarkFolders.findIndex(x=>x.id===id);
      if(index<0)return false;
      persistent.bookmarkFolders.splice(index,1);
      for(const child of persistent.bookmarkFolders)if(child.parentId===id)child.parentId=null;
      for(const bookmark of persistent.bookmarks)if(bookmark.folderId===id)bookmark.folderId=null;
      save();emit();return true;
    },
    bookmarkMove:async(url,folderId)=>{
      const item=persistent.bookmarks.find(b=>b.url===url);
      if(!item||!(folderId===null||folderId===''||persistent.bookmarkFolders.some(f=>f.id===folderId)))return false;
      item.folderId=folderId||null;save();emit();return true;
    },
    bookmarkRemove:async url=>{
      const length=persistent.bookmarks.length;
      persistent.bookmarks=persistent.bookmarks.filter(b=>b.url!==url);
      save();emit();return length!==persistent.bookmarks.length;
    },
    bookmarkExport:async()=>{toast('previewLimitedFeature');return{status:'unavailable'}},
    bookmarkImport:async()=>{toast('previewLimitedFeature');return{status:'unavailable'}},
    bookmarkBulk:async(action,urls,folderId=null)=>{
      if(!['move','delete'].includes(action)||!Array.isArray(urls)||urls.length>500)return{ok:false,changed:0};
      if(folderId!==null&&!persistent.bookmarkFolders.some(f=>f.id===folderId))return{ok:false,changed:0};
      const selected=new Set(urls);
      const changed=persistent.bookmarks.filter(b=>selected.has(b.url)).length;
      if(changed){
        bookmarkUndo.unshift({bookmarks:persistent.bookmarks.map(b=>({...b})),
          bookmarkFolders:persistent.bookmarkFolders.map(b=>({...b}))});
        bookmarkUndo.length=Math.min(20,bookmarkUndo.length);
        persistent.bookmarks=action==='delete'?persistent.bookmarks.filter(b=>!selected.has(b.url)):
          persistent.bookmarks.map(b=>selected.has(b.url)?{...b,folderId}:b);
        save();emit();
      }
      return{ok:true,changed};
    },
    bookmarkCopyLinks:async urls=>{
      if(!Array.isArray(urls)||!urls.length)return false;
      try{
        await navigator.clipboard.writeText(urls.filter(u=>typeof u==='string').slice(0,500).join('\n'));
        return true;
      }catch{return false}
    },
    bookmarkUndo:async()=>{
      const previous=bookmarkUndo.shift();if(!previous)return false;
      persistent.bookmarks=previous.bookmarks;persistent.bookmarkFolders=previous.bookmarkFolders;
      save();emit();return true;
    },
    downloadPreference:async value=>{askLocation=!!value;emit();return true},
    downloadControl:async()=>false,
    downloadOpen:async()=>false,
    downloadOpenFile:async()=>false,
    downloadIcon:async()=>'',
    autofillSaveResponse:async()=>false,
    loginSessionPreference:async()=>false,
    historyQuery:async(query='',period='all')=>{
      const since=period==='today'?Date.now()-86400000:period==='week'?Date.now()-604800000:0;
      const q=String(query||'').toLowerCase();
      return persistent.history.filter(h=>h.at>=since&&
        (!q||h.url.toLowerCase().includes(q)||h.title.toLowerCase().includes(q))).slice(0,350);
    },
    historyRemove:async(url,at)=>{
      const n=persistent.history.length;
      persistent.history=persistent.history.filter(h=>!(h.url===url&&h.at===at));
      if(n===persistent.history.length)return false;
      save();emit();return true;
    },
    sitePermissionGet:async url=>{
      try{return{origin:new URL(url).origin,...(sitePolicies[new URL(url).origin]||{})}}catch{return null}
    },
    sitePermissionSet:async(url,permission,value)=>{
      try{
        const origin=new URL(url).origin;
        if(!['notifications','geolocation','media'].includes(permission))return false;
        if(!['default','allow','block'].includes(value))return false;
        if(!sitePolicies[origin])sitePolicies[origin]={};
        if(value==='default')delete sitePolicies[origin][permission];
        else sitePolicies[origin][permission]=value;
        return true;
      }catch{return false}
    },
    siteIcon:async(url)=>{
      // Preview cannot call Electron IPC; browser loads the image itself.
      // Failed provider images retain the visible name initial.
      try{
        const parsed=new URL(url);
        if(!['https:','http:'].includes(parsed.protocol) ||
           !/^[a-z0-9.-]+$/i.test(parsed.hostname))return '';
        return 'https://www.google.com/s2/favicons?domain='+encodeURIComponent(parsed.hostname)+'&sz=64';
      }catch{return ''}
    },
    addApp:async()=>{toast('previewLimitedFeature');return null},
    launchApp:async()=>{toast('previewLimitedFeature');return ''},
    removeApp:async()=>{},
    downloadsFolder:async()=>{toast('previewLimitedFeature');return ''},
    prayerTimings:async()=>{
      try{
        const p=window.KINAN_PRAYER;const day=p.keyFor(new Date());
        const read=async date=>{
          const res=await fetch(p.urlFor(date),{headers:{Accept:'application/json'},signal:AbortSignal.timeout(9500)});
          if(!res.ok)throw Error('Service unavailable');
          return p.normalize(date,await res.json());
        };
        const keys=[p.shiftDay(day,-1),day,p.shiftDay(day,1)];
        const data=await Promise.allSettled(keys.map(read));
        if(data[1].status!=='fulfilled')return{ok:false,date:day};
        return{ok:true,date:day,yesterday:data[0].status==='fulfilled'?data[0].value:null,
          today:data[1].value,tomorrow:data[2].status==='fulfilled'?data[2].value:null};
      }catch{return{ok:false}}
    },
    onState(fn){listeners.add(fn);return()=>listeners.delete(fn)},
    onBlockCount(fn){blockCountListeners.add(fn);return()=>blockCountListeners.delete(fn)},
    onFocusAddress(fn){focusCallbacks.add(fn);return()=>focusCallbacks.delete(fn)},
    onLanguageChanged(fn){langCallbacks.add(fn);return()=>langCallbacks.delete(fn)},
    onPageSnapshot(fn){snapshotCallbacks.add(fn);return()=>snapshotCallbacks.delete(fn)},
    onOpenTabSearch(){return()=>{}},
    onOpenBookmarks(){return()=>{}},
    onSaveResult(){return()=>{}},
    // The preview has no Hark card and no main-process dialogs; app-boot.js and app-events.js subscribe without ?.
    harkState:async()=>false,
    onHarkState(){return()=>{}},
    onKinanDialog(){return()=>{}},
    onKinanDialogCancel(){return()=>{}}
  };
  window.kinan=Object.freeze(api);
  function renderPreview(){
    const stage=document.getElementById('previewContent');
    if(!stage)return;
    const tab=current();
    if(!tab||tab.url===home||tab.url===bookmarksPage||tab.url===settingsPage){stage.hidden=true;return}
    const language=document.documentElement.lang==='en'?'en':'ar';
    const t=key=>window.KINAN_I18N.t(language,key);
    const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    stage.hidden=false;
    stage.innerHTML='<div class="preview-page-card">'+
      '<div class="preview-page-eyebrow">'+esc(t('previewDemoLabel'))+'</div>'+
      '<div class="preview-page-icon">↗</div>'+
      '<h2>'+esc(t('previewTabTitle'))+'</h2>'+
      '<p>'+esc(t('previewWebsiteNotice'))+'</p>'+
      '<code dir="ltr">'+esc(tab.url)+'</code>'+
      '<div class="preview-page-actions"><a href="'+esc(tab.url)+'" target="_blank" rel="noopener noreferrer">'+esc(t('previewOpenWebsite'))+' ↗</a>'+
      '<button type="button" id="previewBackHome">'+esc(t('previewTryHome'))+'</button></div>'+
      '</div>';
    stage.querySelector('#previewBackHome').onclick=()=>api.home();
  }
  window.addEventListener('DOMContentLoaded',()=>{
    const shell=document.getElementById('previewIndicator');
    if(shell){
      const update=()=>{
        const lang=document.documentElement.lang==='en'?'en':'ar';
        shell.textContent=window.KINAN_I18N.t(lang,'webPreviewBanner');
      };
      update();
      new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    }
    create(home);
  },{once:true});
})();
