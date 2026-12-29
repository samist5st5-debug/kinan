'use strict';
// Node checks for the UI audit of 2026-12-06 (branch hark/audit-ui); the live ones are in audit-ui-runtime.js
// (npm run check:audit-ui). One block per item; each failed on the base before its fix.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const I18N=require('../ui/i18n.js');
const checks=[];const check=(name,fn)=>checks.push({name,fn});
const arabicOk=(key)=>{const ar=I18N.translations.ar[key],en=I18N.translations.en[key];
 assert(typeof ar==='string'&&ar&&typeof en==='string'&&en,key+' is in Arabic and English');assert(!/[A-Za-z]/.test(ar.replace(/\{[A-Za-z]\w*\}/g,'')),key+': no Latin letters in the Arabic text ('+ar+')')};

// Item 2: translating a page that is already in the target language says so (it said «the translation failed»).
check('item2',async()=>{
 const {createPageTranslation}=require('../electron/translation/page-translation.js');
 const page=(lang,sample)=>({view:{webContents:{isDestroyed:()=>false,getURL:()=>'https://example.org/',executeJavaScriptInIsolatedWorld:async(_w,[{code}])=>code.includes('innerText')?{lang,sample}:true,on(){},once(){}}},url:'https://example.org/'});
 const arabic=page('ar','تفتح المكتبة كل صباح في الساعة التاسعة وتغلق في المساء من كل يوم.'),english=page('en','The library opens every morning at nine and closes in the evening for the day.');
 const offers=[];
 const make=available=>createPageTranslation({translator:{available,translate:async t=>t},fallbackUrl:(u,l)=>'G:'+l+':'+u,openTab:()=>{},safeWebURL:()=>true,offerFallback:(p,i)=>offers.push(i)});
 // Only English→Arabic on the device: an Arabic page with Arabic chosen is «already in Arabic», not a failure or a Google offer.
 assert.equal(await make((f,t)=>f==='en'&&t==='ar').toggle('P',arabic,'ar'),'same-language','an Arabic page into Arabic');
 assert.equal(await make((f,t)=>f==='ar'&&t==='en').toggle('P',english,'en'),'same-language','an English page into English');
 assert.equal(offers.length,0,'no Google offer for a page already in the language');
 // With the other direction on the device it still goes the other way, as before.
 assert.equal(await make(()=>true).toggle('P',page('ar','تفتح المكتبة كل صباح في الساعة التاسعة وتغلق في المساء من كل يوم.'),'ar'),'translated');
 arabicOk('translateSameLanguage');arabicOk('tpSameLanguage');
 const app=read('ui/app.js'),pop=read('ui/app-translate-popover.js');
 assert.match(app,/result==='same-language'/,'translateCurrentPage names the same-language answer');
 assert.match(pop,/result==='same-language'/,'the translate popover names the same-language answer');
});

// Report A-4.9: the toolbar popover must name the actual target saved by Settings.
check('translation-saved-target-label',async()=>{
 const vm=require('node:vm');
 for(const lang of ['ar','en']){
  let html='';
  const panel={hidden:false,addEventListener(){},replaceChildren(){},setAttribute(){},querySelector:()=>null};
  const button={addEventListener(){}};
  const context=vm.createContext({locale:lang,browser:{private:false},current:()=>null,
   translateCurrentPage:async()=>'same-language',positionChromePopover(){},
   $:id=>id==='translatePopover'?panel:button,document:{addEventListener(){}},addEventListener(){},
   KinanIcons:{svg:()=>''},t:key=>I18N.translations[lang][key],esc:String,
   DOMParser:class{parseFromString(markup){html=markup;return {body:{childNodes:[]}}}}
  });
  vm.runInContext(read('ui/app-translate-popover.js'),context);
  vm.runInContext("translateTarget='fr'; renderTranslatePopover()",context);
  const french=new Intl.DisplayNames([lang],{type:'language'}).of('fr');
  assert(html.includes(I18N.translations[lang].tpTranslate.replace('{l}',french)));
  await vm.runInContext("runTranslateAction('translate')",context);
  assert(html.includes(I18N.translations[lang].tpSameLanguage.replace('{l}',french)));
  for(const [code,key] of [['ar','tpLangAr'],['en','tpLangEn']]){
   assert.equal(context.translateLanguageLabel(code),I18N.translations[lang][key]);
  }
  assert.equal(context.translateLanguageLabel('qaa'),'qaa','unknown targets keep their code');
 }
});

// Item 4 (superseded by the owner, 2026-12-06): in the folded (icon) tab rail the current tile's × and speaker are 26px
// targets whose 18px discs are CENTRED on the tile's top and bottom END corners (half outside the tile, clear of the site
// icon), instead of the earlier disc tucked inside the tile. The rail leaves 8px beside a tile, so the disc's centre sits
// at most 1px inside the corner (inline) to stay whole within the rail. Geometry is measured live by
// scripts/rail-corner-controls-runtime.js; this pins the rule's numbers.
check('item4',()=>{
 const css=read('ui/tab-anatomy.css'),lines=css.split(/\r?\n/);
 const pre='body.kx-vertical-icons #verticalTabs #tabs#tabs .tab.current:not(.accounts-open) ';
 const at=lines.findIndex(l=>l.startsWith(pre+':is(.tabclose,.tab-sound){')),rule=at<0?'':lines[at]+lines[at+1]; // the rule runs over two lines
 assert(rule,'the folded rail corner-control rule exists');
 const num=(re,src=rule)=>{const m=re.exec(src);assert(m,'missing '+re);return parseFloat(m[1])};
 const end=num(/inset-inline-end:(-?[\d.]+)px/),size=num(/width:([\d.]+)px/);
 const top=num(/inset-block-start:(-?[\d.]+)px/,lines.find(l=>l.startsWith(pre+'.tabclose{'))||'');
 const bottom=num(/inset-block-end:(-?[\d.]+)px/,lines.find(l=>l.startsWith(pre+'.tab-sound{'))||'');
 const disc=lines.find(l=>l.startsWith(pre+':is(.tabclose,.tab-sound)::before{'))||'',d=num(/width:([\d.]+)px/,disc+(lines[lines.indexOf(disc)+1]||''));
 const border=2,margin=8; // the tile's border and the room the rail leaves beside a tile
 assert.equal(size,26,'26px targets');assert.equal(d,18,'18px discs');
 for(const [side,inset] of [['top',top],['bottom',bottom]])assert.equal(inset+size/2,-border,'the '+side+' disc is centred on the tile\'s outer corner ('+(inset+size/2)+'px from the padding edge)');
 const c=-end-size/2-border;assert(c<=0&&c>=-1,'the disc centre is on the end corner, at most 1px inside ('+c+'px past the corner)');
 assert(c+d/2<=margin+.01,'the disc stays whole within the rail\'s '+margin+'px margin');
});

// Item 5: a window.open popup is fitted to the page area it asked for: main keeps the shell's «popup» flag with the
// bounds, so the page is laid out square and edge to edge (the frame's radius ran it 10px past the asked height).
check('item5',()=>{
 const ipc=read('electron/window-tabs-ipc.js');
 assert.match(ipc,/p\.bounds=\{y:[\s\S]{0,900}?popup:b\.popup===true\}/,'p.bounds keeps the popup flag (view-layout.js reads p.bounds.popup)');
 assert.match(read('electron/view-layout.js'),/framed=!p\.bounds\?\.popup/,'a popup page is not framed');
 const css=read('ui/tab-management.css');
 assert.match(css,/data-kx-sub-side="right"\][^{]*\{[^}]*transform:none/,'an Arabic submenu that opens on the right turns its arrow right');
 assert.match(read('ui/menu-submenu.js'),/dataset\.kxSubSide=/,'the trigger knows where its submenu opened');
 const S=require('../ui/menu-submenu.js');
 assert.equal(S.placeX({rtl:true,menuLeft:270,menuRight:490,width:276,viewport:1280}),8,'Arabic: a submenu a few pixels short on the left still opens on the left');
 assert.equal(S.placeX({rtl:false,menuLeft:790,menuRight:1010,width:276,viewport:1280}),996,'English: the same on the right');
 assert.equal(S.placeX({rtl:true,menuLeft:8,menuRight:308,width:240,viewport:1280}),310,'Arabic: a menu at the left edge opens its submenu on the right');
});

// Item 6: the reader's «N minutes» follows Arabic plural forms (1 دقيقة واحدة, 2 دقيقتان, 3-10 دقائق, 11+ دقيقة) and English.
check('item6',()=>{
 const R=require('../electron/reader-mode.js');
 const forms=lang=>({one:I18N.translations[lang].readerMinutesOne,two:I18N.translations[lang].readerMinutesTwo,few:I18N.translations[lang].readerMinutesFew,other:I18N.translations[lang].readerMinutes});
 for(const key of ['readerMinutesOne','readerMinutesTwo','readerMinutesFew','readerMinutes'])arabicOk(key);
 const meta=(words,lang)=>/<div class="meta"><span>([^<]*)<\/span>/.exec(R.renderDocument({article:{words,html:'<p>x</p>'},url:'https://example.org/',prefs:{},labels:{minutes:forms(lang),lang,original:'o'}}))?.[1];
 assert.equal(meta(200,'ar'),'وقت القراءة: دقيقة واحدة');
 assert.equal(meta(400,'ar'),'وقت القراءة: دقيقتان');
 assert.equal(meta(1400,'ar'),'وقت القراءة: 7 دقائق');
 assert.equal(meta(2000,'ar'),'وقت القراءة: 10 دقائق');
 assert.equal(meta(2200,'ar'),'وقت القراءة: 11 دقيقة');
 assert.equal(meta(200,'en'),'1 min read');assert.equal(meta(1400,'en'),'7 min read');
 assert.match(read('electron/reader-sleep-controller.js'),/readerMinutesOne/,'reader mode passes the plural forms');
});

// Item 8b: the tip view (electron/hint-view.js) is made again after its page crashed or was destroyed, and the dead one
// leaves the window; it used to stay, so no toolbar tip over a website drew again until the window closed.
check('item8b',async()=>{
 const {EventEmitter}=require('node:events');
 const made=[];
 class WebContentsView{constructor(){const wc=new EventEmitter();let dead=false,crashed=false;Object.assign(wc,{isDestroyed:()=>dead,isCrashed:()=>crashed,
   crash(){crashed=true;wc.emit('render-process-gone',{},{reason:'crashed'})},destroy(){dead=true;wc.emit('destroyed')},close(){dead=true},
   setWindowOpenHandler(){},loadFile:async()=>{setImmediate(()=>wc.emit('did-finish-load'))},getZoomFactor:()=>1,setZoomFactor(){},
   executeJavaScript:async()=>{if(crashed||dead)throw Error('gone');return true}});
  this.webContents=wc;this.visible=true;made.push(this)}
  setVisible(v){this.visible=v}getVisible(){return this.visible}setBackgroundColor(){}setBounds(){}setBorderRadius(){}}
 const kids=[];const win=new EventEmitter();Object.assign(win,{isDestroyed:()=>false,webContents:{getZoomFactor:()=>1},contentView:{children:kids,
  addChildView(v){const i=kids.indexOf(v);if(i>=0)kids.splice(i,1);kids.push(v)},removeChildView(v){const i=kids.indexOf(v);if(i>=0)kids.splice(i,1)}}});
 const {createHintViews}=require('../electron/hint-view.js');
 const H=createHintViews({WebContentsView,path,uiDir:'/ui'});
 const p={win,ui:{},tabs:[]},tip={lines:['Back'],dir:'rtl',rect:{x:10,y:50,width:60,height:24},style:{}};
 assert.equal(await H.show(p,tip),true,'a tip shows');
 made[0].webContents.crash();
 assert.equal(await H.show(p,tip),true,'after a crash the next tip shows in a new view');
 assert.equal(made.length,2,'a new tip view was made');assert(!kids.includes(made[0]),'the crashed view left the window');
 made[1].webContents.destroy();
 assert.equal(await H.show(p,tip),true,'after the view was destroyed the next tip shows');
 assert.equal(made.length,3);assert(!kids.includes(made[1]),'the destroyed view left the window');
 assert.equal(kids.filter(v=>made.includes(v)).length,1,'one tip view in the window');
});

// Item 8a: the website stays over Home until Home has really painted and held still (its view shown and sized, fonts
// loaded, no image still loading, the same layout for three frames, then two frames to reach the screen), not merely
// three frames after the switch.
check('item8a',async()=>{
 const src=require('./ui-source.js').partSource('app-toolbar.js'),at=src.indexOf('window.KINAN_SHELL_PAINTED=function');
 assert(at>=0,'the shell reports when a page it draws has painted (window.KINAN_SHELL_PAINTED)');
 const body=src.slice(at,src.indexOf('\n};',at)+3);
 let queue=[],now=0;const view={hidden:false,childElementCount:5,scrollHeight:800,w:1000,getBoundingClientRect(){return{width:this.w,height:700}},querySelectorAll:()=>[]};
 const env={browser:{activeId:1,tabs:[{id:1,url:'kinan://home'}]},$:()=>view,document:{fonts:{status:'loaded'}},performance:{now:()=>now},requestAnimationFrame:f=>queue.push(f),window:{}};
 new Function(...Object.keys(env),body)(...Object.values(env));
 const frame=()=>{now+=16;const q=queue;queue=[];q.forEach(f=>f())};
 let done=null;env.window.KINAN_SHELL_PAINTED(1,500).then(v=>{done=v});
 for(let i=0;i<6;i++){view.w+=10;frame();await null}
 assert.equal(done,null,'not while Home is still laying out');
 env.document.fonts.status='loading';for(let i=0;i<4;i++){frame();await null}
 assert.equal(done,null,'not while fonts load');
 env.document.fonts.status='loaded';let frames=0;while(done===null&&frames<20){frame();frames++;await null;await null}
 assert.equal(done,true,'resolves once Home held still');assert(frames>=4,'held still for frames before it resolves ('+frames+')');
 done=null;now=0;env.browser.activeId=2;env.window.KINAN_SHELL_PAINTED(1,100).then(v=>{done=v});for(let i=0;i<10&&done===null;i++){frame();await null}
 assert.equal(done,false,'gives up at its cap when the tab never shows');
 assert.match(read('electron/view-layout.js'),/KINAN_SHELL_PAINTED\(/,'main waits on the shell\'s own paint report');
});

(async()=>{
 const only=(process.argv.find(a=>a.startsWith('--only='))||'').slice(7);
 for(const c of checks){if(only&&!only.split(',').includes(c.name))continue;await c.fn();console.log('  ok '+c.name)}
 console.log('PASS audit-ui qa');
})().catch(error=>{console.error('FAIL audit-ui qa',error.message);process.exit(1)});
