'use strict';
// UI audit fixes (branch hark/ui-audit-fixes, 2026-12-04). Each block checks one finding of the behaviour/geometry audit.
// Runs with Node.js only (linkedom for the DOM parts); npm run check:ui-audit, and part of npm run check (scripts/qa.js).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {parseHTML}=require('linkedom');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
// The source text of one top-level function, found by name and closed by brace matching (skipping strings and comments).
function fnSource(source,name){
  const start=source.search(new RegExp('(?:^|\\n)(?:async )?function '+name+'\\('));
  assert(start>=0,'function '+name+' not found');
  const open=source.indexOf('{',source.indexOf(')',start));let depth=0,i=open,quote=null;
  for(;i<source.length;i++){const c=source[i];
    if(quote){if(c==='\\'){i++;continue}if(c===quote)quote=null;continue}
    if(c==='/'&&source[i+1]==='/'){i=source.indexOf('\n',i);continue}
    if(c==='/'&&source[i+1]==='*'){i=source.indexOf('*/',i)+1;continue}
    if(c==='\''||c==='"'||c==='`'){quote=c;continue}
    if(c==='{')depth++;else if(c==='}'&&--depth===0)break}
  return source.slice(source.indexOf('function',start),i+1);
}

// CSS cascade helper for the shell: every stylesheet in ui/index.html in load order, top-level rules only (rules inside
// @media/@supports are skipped), comments removed. lastValue(matchSelector, prop) is the value of the last declaration of
// prop in a rule whose selector list has a selector accepted by matchSelector.
const shellCss=(()=>{
  const files=[...read('ui/index.html').matchAll(/href="([\w-]+\.css)"/g)].map(m=>m[1]);
  const rules=[];
  for(const file of files){
    const css=read('ui/'+file).replace(/\/\*[\s\S]*?\*\//g,'');let i=0;
    while(i<css.length){
      const open=css.indexOf('{',i);if(open<0)break;
      const prelude=css.slice(i,open).trim();let depth=1,j=open+1;
      for(;j<css.length&&depth;j++){if(css[j]==='{')depth++;else if(css[j]==='}')depth--}
      if(!prelude.startsWith('@'))rules.push({file,selectors:prelude.split(/,(?![^(]*\))/).map(x=>x.trim()),body:css.slice(open+1,j-1)});
      i=j;
    }
  }
  return rules;
})();
function declValue(body,prop){let v=null;for(const m of body.matchAll(new RegExp('(?:^|;|\\s)'+prop.replace(/[-]/g,'\\-')+'\\s*:([^;]+)','g')))v=m[1].trim();return v}
function lastValue(match,prop){let found=null;for(const r of shellCss)if(r.selectors.some(match)){const v=declValue(r.body,prop);if(v!==null)found={value:v,file:r.file,selector:r.selectors.join(',')}}return found}
const sel=(...needles)=>s=>needles.every(n=>n instanceof RegExp?n.test(s):s.includes(n));
const passed=[];

// B1: KINAN's two in-shell questions (the main-process box and kinanConfirm) share one button order, one focus rule and
// a close button: the action at the end with Cancel beside it, Cancel focused for a destructive question, the action
// otherwise; the red danger style is available to main-process boxes (danger:true, or a box whose default is Cancel).
{
  const toolbar=require('./ui-source.js').partSource('app-toolbar.js').replace(/\r\n/g,'\n');
  const focused={el:null};
  const fresh=()=>{
    focused.el=null;
    const {window,document}=parseHTML('<!doctype html><html><body><div id="dialogRoot"></div><div id="confirmRoot"></div></body></html>');
    window.HTMLElement.prototype.focus=function(){focused.el=this};
    const env={window,document,translating:false,closeTranslatePopover(){},hideTranslateHint(){},$:id=>document.getElementById(id),esc:s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),
      t:k=>k,overlay(){},KinanIcons:{svg:n=>'<svg data-icon="'+n+'"></svg>'},api:{kinanDialogAnswer(){}},HTMLElement:window.HTMLElement,Event:window.Event,
      closeDialog(){document.getElementById('dialogRoot').replaceChildren()},
      showDialog(html){document.getElementById('dialogRoot').innerHTML='<div class="shade"><section class="modal"><button type="button" class="dialog-close" data-close-dialog></button>'+html+'</section></div>'}};
    const names=['kd3Icon','kd3Site','kd3Head','kd3Well','kd3Note','kd3FitActions','kinanDialogButtons','answerKinanBox','showKinanBox','settleKinanConfirm','kinanConfirmChoices','syncKinanConfirmChoices','kinanConfirm'];
    const code='let kinanBox=null,kinanConfirmResolve=null,kinanConfirmShade=true;\n'+names.map(n=>fnSource(toolbar,n)).join('\n')+'\nreturn {'+names.join(',')+'};';
    const fns=new Function(...Object.keys(env),code)(...Object.values(env));
    return {...fns,document,focused};
  };
  const labelsOf=(root,sel)=>[...root.querySelectorAll(sel)].map(b=>b.textContent);
  // Main-process box: a plain question (no danger) keeps the default button as the action at the end and focuses it.
  {const {showKinanBox,document}=fresh();
    showKinanBox({id:1,message:'q',buttons:['Cancel','Download','Open in web'],defaultId:1,cancelId:0});
    const root=document.getElementById('dialogRoot');
    assert.deepEqual(labelsOf(root,'[data-box-index]'),['Open in web','Cancel','Download'],'B1: box order is extra buttons, Cancel, then the action at the end');
    assert.equal(root.querySelector('.primary').textContent,'Download');
    assert(!root.querySelector('[data-box-index].danger'),'B1: a plain box has no danger button');
    assert.equal(focused.el?.textContent,'Download','B1: a plain box focuses its action');
    assert(root.querySelector('[data-close-dialog]'),'B1: the box has a close button');}
  // Main-process box marked danger: red action at the end, Cancel beside it and focused.
  {const {showKinanBox,document}=fresh();
    showKinanBox({id:2,message:'restore?',buttons:['Cancel','Restore'],defaultId:1,cancelId:0,danger:true});
    const root=document.getElementById('dialogRoot');
    assert.deepEqual(labelsOf(root,'[data-box-index]'),['Cancel','Restore']);
    assert(root.querySelector('[data-box-index="1"]').classList.contains('danger'),'B1: a danger box paints its action red');
    assert.equal(focused.el?.textContent,'Cancel','B1: a danger box focuses Cancel');}
  // A box whose default is its Cancel button keeps Enter on Cancel, but its action (the first other button) still sits
  // at the end; it is red only when the caller says danger.
  {const {showKinanBox,document}=fresh();
    showKinanBox({id:3,message:'run?',buttons:['Open','Show in folder','Cancel'],defaultId:2,cancelId:2});
    const root=document.getElementById('dialogRoot');
    assert.deepEqual(labelsOf(root,'[data-box-index]'),['Show in folder','Cancel','Open'],'B1: a Cancel-default box still ends with its action');
    assert.equal(root.querySelector('.primary')?.textContent,'Open');
    assert(!root.querySelector('.primary').classList.contains('danger'));
    assert.equal(focused.el?.textContent,'Cancel','B1: a Cancel-default box focuses Cancel');}
  // kinanConfirm: same order (extra, Cancel, action), Cancel focused when destructive (the default), action otherwise, X present.
  {const {kinanConfirm,document}=fresh();
    void kinanConfirm('delete?',{extraLabel:'more'});
    const root=document.getElementById('confirmRoot');
    assert.deepEqual(labelsOf(root,'.modalactions button'),['more','cancel','kxConfirmOk'],'B1: confirm order is extra, Cancel, then the action at the end');
    assert(root.querySelector('[data-kinan-confirm="yes"]').classList.contains('danger'));
    assert.equal(focused.el?.dataset?.kinanConfirm,'no','B1: a destructive confirm focuses Cancel');
    const close=root.querySelector('.dialog-close[data-kinan-confirm="no"]');
    assert(close&&close.getAttribute('aria-label')==='close','B1: the confirm has the same close button as the box (answers no)');}
  {const {kinanConfirm}=fresh();
    void kinanConfirm('import?',{danger:false});
    assert.equal(focused.el?.dataset?.kinanConfirm,'yes','B1: a safe confirm focuses its action');}
  // The main process passes danger through.
  assert(/danger:!!o\.danger/.test(read('electron/kinan-dialog.js')),'B1: kinan-dialog.js passes danger to the shell');
  assert(/backupRestore'\)\],defaultId:1,cancelId:0,danger:true/.test(read('electron/backup-ipc.js')),'B1: restoring a backup asks a danger question');
  assert(/buttons:\[cancel,yes\],defaultId:0,cancelId:0,danger:true/.test(read('electron/app-preferences-ipc.js')),'B1: resetting settings asks a danger question');
  passed.push('B1 one order/focus/close rule for KINAN box and kinanConfirm');
}

// G3+G12: the confirm (no title) has no empty band above its text, and every in-shell dialog/sheet (#dialogRoot,
// #confirmRoot, #customizeModal) has one corner: --r-xl (20px × corner setting). The dead token overrides are gone.
{
  const pad=lastValue(sel('#confirmRoot',/\.modal$/),'padding');
  assert(pad&&/^(?:1[6-9]|2[0-2])px\b/.test(pad.value),'G3: confirm top padding is 16–22px, not '+JSON.stringify(pad));
  const boxPad=lastValue(sel('kinan-box',/\.modal$/),'padding');
  assert(boxPad&&/^(?:1[6-9]|2[0-2])px\b/.test(boxPad.value),'G3: KINAN box top padding is 16–22px, not '+JSON.stringify(boxPad));
  assert(lastValue(sel(/\.kx-box>h2/),'padding-inline-end'),'G3: the first heading keeps clear of the X');
  for(const root of ['#dialogRoot','#confirmRoot','#customizeModal']){
    const r=lastValue(s=>s.includes(root)&&!s.includes('quick-bookmark')&&/ \.modal$/.test(s),'border-radius'); // B2 made the star's box a popover
    assert(r&&r.value==='var(--r-xl)','G12: '+root+' .modal radius is var(--r-xl), not '+JSON.stringify(r));
  }
  const tokenDefs=prop=>shellCss.filter(r=>r.selectors.includes('body')&&declValue(r.body,prop)!==null).length;
  assert.equal(tokenDefs('--zen-r-panel'),1,'G12: --zen-r-panel is defined once');
  assert.equal(tokenDefs('--zen-r-in'),1,'G12: --zen-r-in is defined once');
  for(const t of ['--r-sm','--r-md','--r-lg','--r-xl'])assert.equal(tokenDefs(t),1,'G12: '+t+' is defined once (design-v2.css)');
  passed.push('G3+G12 confirm padding and one dialog radius token');
}

// B4: «Leave site?» is KINAN's themed box (Stay first and focused, Leave red at the end) when KINAN knows what the
// person was doing (a link click, the address bar, Back/Forward, Reload): it stays at once and repeats that action on
// Leave. Only an unknown cause (a script or form submit) keeps the synchronous system box, with Stay as its default too.
{
  const tabs=read('electron/tabs-controller.js');
  const start=tabs.indexOf("on('will-prevent-unload'"),handler=tabs.slice(start,tabs.indexOf("on('context-menu'",start));
  assert(start>0,'B4: will-prevent-unload handler');
  assert(/dialog\.showMessageBox\(p\.win,\{type:'warning',buttons:\[nativeText\('leavePageStay'\),nativeText\('leavePageLeave'\)\],defaultId:0,cancelId:0,danger:true/.test(handler),'B4: themed box, Stay default/cancel, Leave red');
  assert(/showMessageBoxSync\(p\.win,\{type:'warning',buttons:\[nativeText\('leavePageStay'\),nativeText\('leavePageLeave'\)\],defaultId:0,cancelId:0/.test(handler)&&/\)===1\}catch\{leave=false\}/.test(handler),'B4: the system fallback defaults to Stay');
  assert(/const token=approval;\s*approval=null;/.test(handler)&&/documentAtAsk===leaveDocument/.test(handler)&&/leaveAgain\(cause\)/.test(handler),'B4: Leave consumes a single approval and only replays within the same document');
  for(const name of ["'loadURL'","'reload'","'goBack'","'goForward'","'goToIndex'"])assert(tabs.includes(name),'B4: '+name+' is noted as the cause of a leave question');
  passed.push('B4 themed Leave site? with Stay as the default');
}

// G2: the main menu's zoom row is a group like the others (13px gap + rule before and after it), 32px tall like every
// row, and its label starts in the label column (10px inset + 16px icon + 10px gap = 36px).
{
  const zoom=s=>/\.kinan-main-menu \.kx-zoom$/.test(s);
  assert.equal(lastValue(zoom,'height')?.value,'32px','G2: zoom row height');
  assert.equal(lastValue(zoom,'padding-inline')?.value,'36px 10px','G2: zoom label in the label column');
  const after=lastValue(sel('.kinan-main-menu','.kx-zoom)+:is(',/\.kx-zoom\)$/),'margin-top');
  assert.equal(after?.value,'13px','G2: the gap between groups also applies around the zoom row');
  assert(shellCss.some(r=>r.selectors.some(sel('.kinan-main-menu','.kx-zoom)+:is(','::before'))&&/height:1px/.test(r.body)),'G2: the group rule is drawn around the zoom row');
  passed.push('G2 main-menu zoom row');
}

// G7+G8: the floating bar's buttons are 32×32 (28×28 in a narrow bar), 4px apart in both groups; since the owner-approved
// Glassline redesign (H2, 2026-12-16) they are round glass buttons (the 2026-12-05 rounded squares stay on the main toolbar); the floating
// history window has one 16px inset for its header, search field and list, and a row's title starts beside its icon.
{
  const bar=read('electron/floating/floating-bar.css'),hist=read('electron/floating/floating-history.css');
  const rule=(css,selector)=>{const m=css.match(new RegExp('(?:^|[}\\n])'+selector.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\{([^}]*)\\}'));return m?m[1]:''};
  const btn=rule(bar,'#bar button');
  assert(/(?:^|;)width:32px/.test(btn)&&/(?:^|;)height:32px/.test(btn)&&/border-radius:var\(--r-sm\)/.test(btn),'G7: bar buttons are 32×32 glass buttons with the main toolbar button corner (--r-sm, the corner setting since 2026-12-17): '+btn);
  assert(/@media\(max-width:800px\)\{[^@]*#bar button\{flex-basis:28px;width:28px;height:28px\}/.test(bar),'G7: narrow bar buttons are 28×28');
  assert(/(?:^|;)gap:4px/.test(rule(bar,'#bar nav'))&&/(?:^|;)gap:4px/.test(rule(bar,'#search')),'G7: one 4px gap between bar buttons');
  assert(/margin:0 16px \d+px/.test(rule(hist,'#query'))&&/padding-inline:16px/.test(rule(hist,'#list')),'G8: search field and list share the header 16px inset');
  assert(/place-items:center start/.test(rule(hist,'#list .visit')),'G8: a history row starts at its icon, not centred');
  passed.push('G7+G8 floating bar glass buttons and history insets');
}

// G9: the print preview's fields and buttons use KINAN's control corner, scaled by the corner setting like every other
// corner: calc(8px*var(--r-k,1)); main passes the setting's scale with the preview's state.
{
  const html=read('electron/print-preview.html');
  assert(!/border-radius:4px;padding-inline:8px/.test(html)&&!/padding:0 16px;border-radius:4px/.test(html),'G9: no fixed 4px control corners left');
  assert((html.match(/border-radius:calc\(8px\*var\(--r-k,1\)\)/g)||[]).length>=2,'G9: fields and buttons use calc(8px*var(--r-k,1))');
  assert(/rk:/.test(read('electron/print-preview.js'))&&/setProperty\('--r-k'/.test(read('electron/print-preview-preload.js')),'G9: the corner scale reaches the preview');
  assert(/cornerScale:/.test(read('electron/main.js')),'G9: main gives the preview the corner scale');
  passed.push('G9 print preview corners follow --r-k');
}

// Low (B8, B11, B14): the tab × has a tip with its shortcut and the tab's ink tint on keyboard focus; the
// Arabic UI says «شبكة كنان الخاصة», never «KINAN VPN»; «New tab» has one wording (newTab) everywhere; the main-menu
// button says it opens a menu and whether it is open.
{
  const i18n=require(path.join(root,'ui','i18n.js')).translations,toolbar=require('./ui-source.js').partSource('app-toolbar.js').replace(/\r\n/g,'\n'),html=read('ui/index.html');
  assert(/class="tabclose"[^>]*data-k-tip="'\+esc\(closeTip\)\+'"/.test(toolbar)&&/const closeTip=/.test(toolbar),'B8: the tab × has a KINAN tip');
  const tabClose=read('ui/tab-anatomy.css').match(/#tabs#tabs[^{}]*\.tabclose:is\([^)]*:focus-visible[^)]*\)\{([^{}]*)\}/)?.[1]||'';
  assert(/background:color-mix\(in oklch,currentColor \d+%,transparent\)!important/.test(tabClose)&&/outline:none!important/.test(tabClose),'B8: keyboard focus on the tab close uses the approved visible ink tint without a ring');
  for(const [key,value] of Object.entries(i18n.ar))assert(!/KINAN VPN/.test(value),'B11: Latin «KINAN VPN» in Arabic: '+key);
  assert.equal(i18n.ar.kxVpn,'شبكة كنان الخاصة');
  assert(!('kxNewTab' in i18n.ar)&&!('openTab' in i18n.ar),'B11: one key for New tab');
  assert(/\['new','newTab','Ctrl\+T'/.test(read('ui/kinan-experience.js')),'B11: the main menu says newTab');
  assert(/id="newtab"[^>]*data-i18n-aria="newTab"/.test(html),'B11: the + button is named newTab');
  assert(!/KINAN VPN\|/.test(read('scripts/qa.js')),'B11: qa.js no longer lets «KINAN VPN» into Arabic');
  assert(/id="mainmenu"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"/.test(html),'B14: the menu button says it opens a menu');
  const app=read('ui/app.js'),kx=read('ui/kinan-experience.js');
  assert(/\$\('mainmenu'\)\?\.setAttribute\('aria-expanded','false'\)/.test(app.slice(app.indexOf('function hideMenu('),app.indexOf('function hideMenu(')+400))&&/\$\('mainmenu'\)\?\.setAttribute\('aria-expanded','true'\)/.test(kx),'B14: aria-expanded follows the menu');
  passed.push('B8 tab × tip and focus tint, B11 one wording and Arabic VPN name, B14 menu aria-expanded');
}

// Print window (owner, 2026-12-04): the print preview is its own window the size of Chrome's print dialog (1000×700,
// centred on the browser window, resizable, never under 720×500), not page-sized, with a themed title area holding the
// page title and a clear × (Arabic/English tip from kxPpClose); Esc and the × close it, and closing the window ends the
// preview. Node only, with fake Electron objects.
{
  const {createPrintPreview,previewWindowBounds,PREVIEW_SIZE,PREVIEW_MIN,TITLE_HEIGHT}=require(path.join(root,'electron','print-preview.js'));
  assert.deepEqual(PREVIEW_SIZE,{width:1000,height:700},'print window: Chrome dialog size');
  assert(PREVIEW_MIN.width>=640&&PREVIEW_MIN.height>=480&&PREVIEW_MIN.width<1000,'print window: a sensible minimum size');
  assert.deepEqual(previewWindowBounds({x:100,y:50,width:1600,height:1000}),{x:400,y:200,width:1000,height:700},'print window: centred on the browser window');
  assert.deepEqual(previewWindowBounds({x:0,y:0,width:800,height:600},{x:0,y:0,width:1366,height:728}),{x:0,y:0,width:1000,height:700},'print window: kept inside the screen when the browser window is small');
  const made=[];let closedHandler=null;
  class FakeContents{constructor(){this.handlers={};this.sent=[]}isDestroyed(){return false}on(n,h){this.handlers[n]=h}once(){}removeListener(){}setWindowOpenHandler(){}
    async loadURL(u){this.url=u}send(c,p){this.sent.push({c,p})}focus(){}close(){this.closed=true}setBackgroundColor(){}}
  class FakeView{constructor(o){this.options=o;this.webContents=new FakeContents()}setBounds(b){this.bounds=b}setVisible(){}}
  class FakeWindow{constructor(o){this.options=o;made.push(this);this.children=[];this.destroyed=false;const self=this;
      this.contentView={addChildView:v=>{self.children=self.children.filter(x=>x!==v);self.children.push(v)}, // as Electron: re-adding raises it
      removeChildView:v=>{self.children=self.children.filter(x=>x!==v)}}}
    isDestroyed(){return this.destroyed}getContentSize(){return [this.options.width,this.options.height]}on(n,h){if(n==='closed')closedHandler=h}once(n,h){this.on(n,h)}
    show(){this.shown=true}hide(){this.shown=false}isVisible(){return !!this.shown}focus(){}destroy(){this.destroyed=true;closedHandler?.()}setMenuBarVisibility(){}removeMenu(){}}
  const source={isDestroyed:()=>false,getURL:()=>'https://x.test/',getPrintersAsync:async()=>[],printToPDF:async()=>Buffer.from('%PDF-1.4'),print(){},on(){},once(){},removeListener(){}};
  const ipc={on(){}},contract={top(){throw Error('a window preview does not raise views in the browser window')},remove(){},rect(){return {x:0,y:132,width:1600,height:868}},canTakeEsc(){return true}};
  const os=require('node:os');
  const preview=createPrintPreview({WebContentsView:FakeView,BrowserWindow:FakeWindow,ipcMain:ipc,app:{getPath:()=>os.tmpdir()},fs,path,dialog:{},nativeText:k=>'['+k+']',
    printers:{defaultPrinter:async()=>'',capabilities:async()=>({}),forget(){},openPreferences:async()=>({ok:true})},contract});
  const parent={isDestroyed:()=>false,getBounds:()=>({x:100,y:50,width:1600,height:1000}),contentView:{addChildView(){throw Error('no views in the browser window')},removeChildView(){}}};
  (async()=>{
    assert.equal(await preview.show({win:parent,p:{activeId:1}},source,{title:'Receipt'}),true,'print window opens');
    assert.equal(made.length,1,'print window: exactly one window of its own');
    const o=made[0].options;
    assert.equal(o.parent,parent,'print window: owned by the browser window');
    assert.deepEqual([o.x,o.y,o.width,o.height],[400,200,1000,700],'print window: 1000×700 centred on the browser window');
    assert.equal(o.resizable,true);assert(o.minWidth===PREVIEW_MIN.width&&o.minHeight===PREVIEW_MIN.height,'print window: minimum size set');
    assert.equal(o.frame,false,'print window: KINAN draws its own title area');
    const [bar,paper]=[made[0].children.find(v=>v.options.webPreferences.preload),made[0].children.find(v=>!v.options.webPreferences.preload)];
    assert(bar&&paper,'print window: bar and paper live in the print window');
    assert.equal(paper.bounds.y,TITLE_HEIGHT,'print window: the paper starts under the title area');
    assert.equal(made[0].children.indexOf(paper)>made[0].children.indexOf(bar),true,'print window: once laid out, the paper sits above the bar page (which draws the title, sidebar and loading sheet)');
    let escaped=false;const esc={preventDefault(){escaped=true}};bar.webContents.handlers['before-input-event'](esc,{type:'keyDown',key:'Escape'});
    assert(escaped&&made[0].destroyed,'print window: Esc closes it');
    const html=read('electron/print-preview.html'),pre=read('electron/print-preview-preload.js');
    assert(/id="ppTitlebar"/.test(html)&&/id="ppWinClose"[^>]*type="button"/.test(html),'print window: title area with a × button');
    assert(/ppWinClose[\s\S]{0,300}kxPpClose/.test(pre)&&/'kinan:pp-close'/.test(pre),'print window: the × has the kxPpClose tip in Arabic/English and closes the preview');
    assert(/#ppTitlebar\{[^}]*-webkit-app-region:drag/.test(html)&&/#ppWinClose\{[^}]*-webkit-app-region:no-drag/.test(html),'print window: the title area drags the window, the × stays a button');
    assert(/BrowserWindow,ipcMain,app,fs,path/.test(read('electron/main.js'))||/createPrintPreview\(\{WebContentsView,BrowserWindow,/.test(read('electron/main.js')),'print window: main gives the preview BrowserWindow');
    console.log('PASS print window: 1000×700 centred, min '+PREVIEW_MIN.width+'×'+PREVIEW_MIN.height+', resizable, own title area and ×, Esc closes.');
  })().catch(e=>{console.error(e);process.exit(1)});
  passed.push('print preview in its own window');
}

// B2: the bookmark star opens an anchored popover under itself (the one placement rule, positionChromePopover), not a
// full-height sheet at the far edge; no dim over the page, like the other toolbar popovers.
{
  const app=read('ui/app.js'),fn=fnSource(app,'quickBookmarkDialog');
  assert(/positionChromePopover\(.*\$\('bookmark'\)/.test(fn),'B2: the star\'s popover is placed under the star');
  const rule=shellCss.filter(r=>r.selectors.some(s=>/data-dialog-kind="quick-bookmark"\] \.modal$/.test(s)));
  assert(rule.length,'B2: quick-bookmark has its own popover frame');
  const body=rule.map(r=>r.body).join(';');
  assert(/position:fixed/.test(body)&&/height:auto\s*!important/.test(body),'B2: a popover box (fixed, its own height), not a full-height sheet');
  assert(/border-radius:var\(--r-lg\)!important/.test(body)&&shellCss.some(r=>/--r-lg:[^;}]*var\(--r-k/.test(r.body)),'B2: popover corners follow the shared scaled large radius');
  assert(shellCss.some(r=>r.selectors.some(s=>/quick-bookmark"\] \.shade:not\(#_\)::before$/.test(s))&&/display:none/.test(r.body)),'B2: no dim over the page');
  passed.push('B2 star popover under the star');
}

// B3: the page and address-bar right-click menus are drawn by the shell like the tab menu (themed, RTL, KINAN's
// submenus), not as native white menus. Main sends a plain copy of the menu (electron/themed-menu.js), the shell draws
// it at the pointer, and the pick comes back on one checked channel; with no shell to draw in it stays native.
{
  const TM=require(path.join(root,'electron','themed-menu.js'));
  const clicked=[];
  const items=[{label:'Back',accelerator:'Alt+Left',click:()=>clicked.push('back')},{type:'separator'},{label:'Hidden',visible:false},
    {label:'Loop',type:'checkbox',checked:true,click:m=>clicked.push('loop:'+m.checked)},{label:'More',submenu:[{label:'Inner',click:()=>clicked.push('inner')}]},
    {label:'Off',enabled:false,click:()=>clicked.push('off')},{label:'Copy',role:'copy'}];
  const {list,actions}=TM.serializeMenu(items);
  assert.deepEqual(list.map(x=>x.sep?'-':x.label),['Back','-','Loop','More','Off','Copy'],'B3: hidden rows dropped, separators kept');
  assert.equal(list[0].accel,'Alt+Left');assert.equal(list[2].checked,true);assert.equal(list[3].submenu[0].label,'Inner');assert.equal(list[4].enabled,false);
  assert(!JSON.stringify(list).includes('function'),'B3: only plain data crosses to the shell');
  const target={copied:0,copy(){this.copied++},isDestroyed:()=>false,focus(){}};
  TM.runPick(actions,list[0].id,target);TM.runPick(actions,list[3].submenu[0].id,target);TM.runPick(actions,list[2].id,target);
  TM.runPick(actions,list[4].id,target);TM.runPick(actions,list[5].id,target);TM.runPick(actions,'999',target);
  assert.deepEqual(clicked,['back','inner','loop:false'],'B3: picks run the item\'s click; a disabled or unknown row does nothing');
  assert.equal(target.copied,1,'B3: an edit role runs on the target page or field');
  const states=[],radio={type:'radio',checked:false,click:m=>states.push(m.checked)};
  TM.runPick([radio],0,target);
  assert.deepEqual(states,[true],'B3: selecting a radio item delivers the selected state');
  assert.equal(radio.checked,false,'B3: the original menu template is not mutated');
  const cm=read('electron/context-menus.js');
  assert(/void popupThemedMenu\(p,items,null,t\.quickPeek\?wc:null,t\.quickPeek\?t\.view:null\);\n\}\nfunction shortcutHint/.test(cm),'B3: the page menu is themed');
  assert(/void popupThemedMenu\(p,items(?:,at(?:,p\.win\.webContents)?)?\);return true;/.test(cm),'B3: the address-bar edit menu is themed (at: the event point, UX item 10)');
  assert(/if\(currentRequest\(\)\)return popupNativeMenu\(p,items,at\?\.fallback\|\|null,owner,currentRequest\)/.test(fnSource(cm,'popupThemedMenu')),'B3: no shell to draw in: the native menu (at the point asked for, when the caller gave one)');
  assert(/'themed-menu-pick':\{private:'session',writes:'none'\}/.test(read('electron/channel-policy.js')),'B3: the pick channel has a policy entry');
  assert(read('electron/preload.js').includes("'themed-menu-pick'"),'B3: the shell can send the pick');
  assert(/handle\('themed-menu-pick',\(p,seq,id\)=>/.test(read('electron/main.js')),'B3: main takes the pick through the checked handle()');
  const ui=require('./ui-source.js').partSource('app-managers.js').replace(/\r\n/g,'\n'),show=fnSource(ui,'showThemedContext');
  assert(/placeAtPointer\(el,/.test(show)&&/KINAN_SUBMENU/.test(show)&&/\$\('tabContext'\)/.test(show),'B3: drawn in the tab menu\'s element at the pointer with KINAN submenus');
  assert(/themedMenuPick/.test(require('./ui-source.js').partSource('app-events.js').replace(/\r\n/g,'\n'))&&/themedMenuPick/.test(read('ui/app-autofill.js')),'B3: a pick or a close answers main');
  passed.push('B3 themed page and address-bar menus');
}

// B5: Customize closes on a press outside it, like every other side sheet (the Sports sheet did, Customize did not);
// a press in its own floating parts (submenu, tip, a question it asked) does not close it.
{
  const ev=require('./ui-source.js').partSource('app-events.js').replace(/\r\n/g,'\n');
  assert(!/activeModal!=='kinan-customize'&&!\$\('dialogRoot'\)/.test(ev),'B5: no Customize exception to the outside-press rule');
  const line=ev.split('\n').find(l=>/customizeModal/.test(l)&&/closeDialog\(\)/.test(l)&&/pointer|target/.test(l));
  assert(line&&/#kxSubmenu/.test(line)&&/\.k-hint-tip/.test(line),'B5: the press is outside the open sheet ('+(line||'none')+')');
  passed.push('B5 Customize closes on an outside press');
}

// G1: the window buttons fill the whole strip they sit in (48px horizontal strip, the vertical layout's nav row), so the
// red close hover reaches the strip's bottom edge (was 44px in a 48px strip, leaving a 4px band).
{
  const strip=lastValue(s=>/\.tabstrip:not\(#verticalTabs\)$/.test(s)&&s.startsWith('body:not(.kx-vertical-tabs)'),'height');
  const btn=lastValue(s=>/\.window-controls button$/.test(s)&&!/body\.popup-window|body\.kx-vertical-tabs/.test(s),'height');
  assert(strip&&btn&&btn.value.replace(/\s*!important/,'')===strip.value.replace(/\s*!important/,''),'G1: caption buttons '+JSON.stringify(btn)+' = strip '+JSON.stringify(strip));
  const box=lastValue(s=>/\.window-controls$/.test(s)&&!/body\.popup-window|body\.kx-vertical-tabs/.test(s),'height');
  assert(box&&box.value.replace(/\s*!important/,'')===strip.value.replace(/\s*!important/,''),'G1: the controls box is as tall as the strip');
  const v=lastValue(s=>/body\.kx-vertical-tabs.*\.window-controls button$/.test(s),'height');
  assert(v&&/var\(--vtabs-nav-h,48px\)/.test(v.value),'G1: in the vertical layout the buttons fill its nav row');
  passed.push('G1 caption buttons fill the strip');
}

// S1: one destructive red. --danger-fill is the one red for fills (danger buttons: --btn-danger derives from it);
// --danger (text, lines) is that red in light and a lighter red in dark, so red text stays readable on dark surfaces
// (#c33c52 on the dark surface was 3.0:1). No other red literal stands in for it (the one-off #ff8a9b, #c42b36, #ff5a5a66).
{
  const css=[...new Set(shellCss.map(r=>r.file))].map(f=>read('ui/'+f).replace(/\/\*[\s\S]*?\*\//g,'')).join('\n');
  for(const lit of ['#ff8a9b','#c42b36','#ff5a5a66'])assert(!css.toLowerCase().includes(lit)||/--danger:\s*#ff8a9b/i.test(css)&&lit==='#ff8a9b'&&css.toLowerCase().split(lit).length===2,'S1: '+lit+' is not used as a red of its own');
  assert(/--btn-danger:var\(--danger-fill\)/.test(css),'S1: --btn-danger derives from --danger-fill');
  assert(/--danger-fill:#c33c52/.test(css)&&/--danger:var\(--danger-fill\)/.test(css),'S1: light --danger is the fill red');
  const dark=shellCss.find(r=>r.selectors.some(s=>/body\.dark/.test(s))&&/--danger:/.test(r.body));
  assert(dark&&/--danger:#ff8a9b/i.test(dark.body),'S1: dark --danger is the lighter red (≥4.5:1 on dark surfaces)');
  assert(!/#ff5a5a66/i.test(read('electron/floating/floating-history.css')),'S1: the floating history uses the danger token too');
  passed.push('S1 one destructive red');
}

// S2: every dialog sits the same: one dim (--dim) behind every dialog/sheet/question and the bookmark editor, and one
// dialog shadow (--dlg-shadow) on every dialog box (#dialogRoot, #confirmRoot, #customizeModal).
{
  const dims=shellCss.filter(r=>r.selectors.some(s=>/\.shade(?::not\(#_\))?(?:::before)?$|\.bm-editor-overlay$/.test(s)&&!/home-shade/.test(s)));
  for(const r of dims){const bg=declValue(r.body,'background');if(bg&&!/^transparent/.test(bg))assert(/^var\(--dim[,)]/.test(bg),'S2: '+r.selectors.join(',')+' ('+r.file+') dims with '+bg)}
  assert.equal(shellCss.filter(r=>declValue(r.body,'--dim')!==null).length,1,'S2: --dim is defined once');
  // Dialogs v3 (owner-approved mockup, 2026-12-16): the question card (.kd3: KINAN box, kinanConfirm) wears --elev-3; every other dialog keeps --dlg-shadow.
  const sh=lastValue(s=>/#confirmRoot/.test(s)&&/\.modal(?::not\(:has\(>\.kd3\)\))?$/.test(s)&&/#dialogRoot/.test(s)&&/#customizeModal/.test(s),'box-shadow');
  assert(sh&&/^var\(--dlg-shadow\)/.test(sh.value),'S2: one dialog shadow for the three roots, not '+JSON.stringify(sh));
  const card=lastValue(s=>/#confirmRoot \.modal:has\(>\.kd3\)$/.test(s),'box-shadow');
  assert(card&&card.value==='var(--elev-3)','S2: the v3 question card wears --elev-3, not '+JSON.stringify(card));
  for(const r of shellCss)if(r.selectors.some(s=>/#(dialogRoot|confirmRoot|customizeModal)\b.*\.modal$/.test(s))){const b=declValue(r.body,'box-shadow');if(b)assert(/var\(--dlg-shadow\)|var\(--shadow\)/.test(b)||r.file!=='zen-sheet.css','S2: zen-sheet modal shadow '+b)}
  passed.push('S2 one dim and one dialog shadow');
}

// C8: Dusk's retuned Golden Hour is now orange, and Plum falls within the existing danger colour boundary.
// When the accent is close to the red for failure a running
// download looked failed. When the accent's hue is within 25° of the danger red, theme-preferences.js apply() marks
// data-accent-near-danger and the status marks (download badge, progress, segments, count badges) use the neutral ink.
{
  const T=require(path.join(root,'ui','theme-preferences.js'));
  const mark=accent=>{const el={style:{setProperty(){},removeProperty(){}},dataset:{}};T.apply(el,T.normalizeLook({accent}),false);return el.dataset.accentNearDanger};
  for(const a of ['sunsetFire','emberRose','fairRosy','plum'])assert.equal(mark(a),'true','C8: '+a+' reads as the danger red');
  for(const a of ['firstLight','graphiteMist','meadow','lagoon','violetNight','goldenHour','periwinkle','goldenTan','olive'])assert.equal(mark(a),'false','C8: '+a+' is not red');
  const css=shellCss.filter(r=>r.selectors.some(s=>s.includes('[data-accent-near-danger="true"]')));
  const all=css.flatMap(r=>r.selectors).join(' ');
  for(const target of ['.nav-badge','.download-segments i','.km-progress','.kc-count-badge'])assert(all.includes(target),'C8: '+target+' turns neutral beside a red accent');
  assert(css.every(r=>/var\(--icon-ink\)|var\(--text\)/.test(r.body)),'C8: the neutral is a theme token');
  passed.push('C8 status marks never share the danger red');
}

// B10: the main menu's zoom − / + have a name and a KINAN tip with their shortcut, like every icon button.
{
  const kx=read('ui/kinan-experience.js');
  const btn=/const zoomButton=\(dir,key,id,icon\)=>[^\n]*/.exec(kx)?.[0]||'';
  assert(/data-kx-zoom="'\+dir/.test(btn)&&/aria-label="'\+zoomName\(key,id\)/.test(btn)&&/data-k-tip="'\+zoomName\(key,id\)/.test(btn),'B10: zoom buttons carry a name and a tip');
  assert(/zoomName=\(key,id\)=>\{const k=h\.shortcutText\?\.\(id\)/.test(kx),'B10: the name includes the shortcut');
  assert(kx.includes("zoomButton('-1','shortcutZoomOut','zoomOut','minus')")&&kx.includes("zoomButton('1','shortcutZoomIn','zoomIn','plus')"),'B10: both buttons use it');
  const locales=require(path.join(root,'ui','i18n.js'));
  for(const l of ['ar','en'])for(const k of ['shortcutZoomOut','shortcutZoomIn'])assert(locales.t(l,k).trim(),'B10: '+l+' '+k);
  passed.push('B10 zoom buttons named');
}

// B9: a tip drops when its button is pressed and stays away while the surface it opened is open (☰'s tip stayed over
// the window buttons with the menu open), and a tip never covers the window buttons.
{
  const hint=read('ui/kinan-hint.js');
  assert(/document\.addEventListener\('pointerdown',\(\)=>\{if\(tip&&!tip\.hidden\)\{pressed=owner;hide\(0\)\}/.test(hint),'B9: any press drops the tip and remembers its control');
  const show=hint.slice(hint.indexOf('function show(target){'),hint.indexOf('function hide('));
  assert(/aria-expanded'\)==='true'\)return/.test(show)&&/target===pressed\)return/.test(show),'B9: no tip on a pressed control or one whose surface is open');
  assert(/\.window-controls/.test(show),'B9: a tip that would cover the window buttons goes under its control');
  passed.push('B9 tips drop on press and never cover the window buttons');
}

// G6: the tab-tool buttons (collapse, saved, tab search, new tab) are one size everywhere: 32×32 r9 (strip value),
// also in the expanded vertical list's head (was 32×30 r8).
{
  const h=lastValue(sel(/\.vtabs-head \.tab-action$/),'height'),r=lastValue(sel(/\.vtabs-head \.tab-action$/),'border-radius');
  assert(h&&h.value==='32px','G6: rail head buttons 32px tall, not '+JSON.stringify(h));
  assert(r&&/calc\(9px\*var\(--r-k,1\)\)/.test(r.value),'G6: rail head buttons r9, not '+JSON.stringify(r));
  passed.push('G6 one tab-tool button size');
}

// G10: «Customize look» in the site look popover is a filled row like the row above it, not a bordered box.
{
  const b=lastValue(sel(/^\.site-look-more$/),'border'),bg=lastValue(sel(/^\.site-look-more$/),'background');
  assert(b&&/^0\b|none/.test(b.value),'G10: no border on .site-look-more ('+JSON.stringify(b)+')');
  assert(bg&&/var\(--surface-2\)/.test(bg.value),'G10: the same fill as .site-dark-row');
  passed.push('G10 site look rows share one treatment');
}

// G11: first-run choice cards have one height (69px min) and the window's radius ladder is 22/12/9 (cards were 14).
{
  const fr=read('ui/first-run.css').replace(/\/\*[\s\S]*?\*\//g,'');
  const rule=/\.ks-opt,\.ks-switch\{[^}]*\}/.exec(fr)?.[0]||'';
  assert(/min-height:69px/.test(rule),'G11: equal min-height for the option cards');
  assert(read('ui/first-run.js').includes('ks-opt engine-option'),'G11: option cards use settings radii');
  // S4 (motion system 2026-12-20): keyboard focus is the shared tint (ui/kinan-motion.css §3); first-run keeps no ring of its own.
  assert(!/#kinanSetup \.primary:focus-visible\{[^}]*outline/.test(fr),'S4: first-run has no focus ring of its own');
  passed.push('G11 first-run card height and radius; S4 first-run focus is the shared tint');
}

// G15: the two rows at the foot of the downloads popover are the same height (50px) and both carry a trailing icon.
{
  const h=lastValue(sel(/^\.recent-download-history$/),'min-height');
  assert(h&&h.value==='50px','G15: footer rows 50px');
  const pad=lastValue(sel(/^\.recent-download-history$/),'padding');
  assert(pad&&/^0 18px/.test(pad.value),'G15: height from min-height, not from padding ('+JSON.stringify(pad)+')');
  const am=require('./ui-source.js').partSource('app-managers.js').replace(/\r\n/g,'\n');
  assert(/data-download-folder-setting>"\+esc\(t\("downloadFolderSetting"\)\)\+"\s*<span aria-hidden=\\"true\\">"\+KinanIcons\.svg\("folder"\)/.test(am),'G15: the folder row has its trailing icon too');
  passed.push('G15 downloads footer rows');
}

// C9: the empty wallpaper-folder card on Home is the card surface like its siblings (was a black #222 block in light);
// #222 only sits under a loaded picture. C10: the clock's seconds read on their card (were the accent mix, 1.6–2.4:1).
{
  const hb=read('ui/home-brave.css').replace(/\/\*[\s\S]*?\*\//g,'');
  assert(/#homeView \.hb-wall\.hb-wall-empty \.hb-wall-image\{background:var\(--hb-bg\)/.test(hb),'C9: empty wallpaper card uses the card surface');
  assert(/\.hb-wall-empty-msg\{[^}]*color:var\(--hb-ink\)/.test(hb),'C9: its message uses the card ink');
  assert(/\.digital-seconds\{[^}]*color:var\(--hb-muted\)/.test(hb)&&!/\.digital-seconds\{[^}]*color:var\(--hb-accent\)/.test(hb),'C10: clock seconds use the card\'s muted ink');
  passed.push('C9 empty wallpaper card surface; C10 clock seconds contrast');
}

// C5: the selected tint (--accent-soft) is a tint in dark too (was 34% accent there vs 17% in light: a saturated slab).
{
  const ts=read('ui/theme-system.css');
  const all=[...ts.matchAll(/--accent-soft:color-mix\(in oklab,var\(--accent\) (\d+)%,var\(--surface\)\)/g)].map(m=>+m[1]);
  assert(all.length>=2&&all.every(v=>v>=17&&v<=22),'C5: --accent-soft is 17–22% in light and dark, not '+all);
  passed.push('C5 dark selected tint');
}

// S3: the tab-group colours are defined once (design-settings.css, --group-hue on .tab-group-*), legacy names included;
// the strip's dots and headings, the swatches and the saved-group dots paint var(--group-hue) (were three hex copies).
{
  const HEX=/#(16b5b4|a68bf6|5aaae2|e0ae5e|e5645c|f29a45|4cb36e|ec6fb0|f2c94c|3fc3d6)\b/i;
  for(const r of shellCss)if(HEX.test(r.body))assert(r.file==='design-settings.css'&&r.selectors.every(s=>/^\.tab-group-\w+$/.test(s))||/var\(--group-hue,#/.test(r.body),'S3: group colour copied in '+r.file+' '+r.selectors.join(','));
  for(const n of ['teal','violet','amber','grey','blue','red','yellow','green','pink','purple','cyan','orange'])
    assert(shellCss.some(r=>r.file==='design-settings.css'&&r.selectors.includes('.tab-group-'+n)&&/--group-hue:/.test(r.body)),'S3: '+n+' defined once');
  passed.push('S3 group colours defined once');
}

// G4: the open tab in the horizontal strip is as tall as the others (40px). It grew 8% (43.2px) and rose 2px, so its top
// touched the window edge and its row no longer lined up with the + and tab-search buttons; it stands out by its face,
// rim and width instead.
{
  const cur=s=>/\.tabstrip:not\(#verticalTabs\) #tabs\S* \.tab\.current(?![-\w])/.test(s)&&!/:hover|split-tab\)|cv-board/.test(s.replace(':not(.split-tab)',''));
  const sc=lastValue(cur,'scale'),tr=lastValue(cur,'translate');
  assert(sc&&/^(none|1)$/.test(sc.value),'G4: open tab not scaled, got '+JSON.stringify(sc));
  assert(tr&&/^(none|0|0 0)$/.test(tr.value),'G4: open tab not lifted, got '+JSON.stringify(tr));
  passed.push('G4 open tab same height as the others');
}

// G5: in the vertical icon rail the open tab keeps the 48×40 tile of the others (it grew to 48×60, scaled to 52×65, so
// every tile under it jumped ~25px when the selection moved); its × is a 26×26 hit target laid over the tile's top end
// corner (an 18px disc), so it stays easy to hit without taking room.
{
  const zen=read('ui/zen-sheet.css').replace(/\/\*[\s\S]*?\*\//g,''),ana=read('ui/tab-anatomy.css').replace(/\/\*[\s\S]*?\*\//g,'');
  const railCur=/body\.kx-vertical-icons #verticalTabs #tabs[^{]*\.tab\.current[^{]*\{([^}]*)\}/g;
  for(const css of [zen,ana])for(const m of css.matchAll(railCur)){
    assert(!/height:\s*(6\d|5\d)px/.test(m[1]),'G5: the rail\'s open tab grows taller: '+m[0].slice(0,160));
  }
  const cur=s=>/kx-vertical-icons #verticalTabs #tabs\S* \.tab\.current(?![-\w])/.test(s)&&!/\.tabclose|\.tab-|\.site|split-tab\)[^,]*\.cv|:hover/.test(s);
  const sc=lastValue(cur,'scale');
  assert(sc&&/^(none|1)$/.test(sc.value),'G5: rail open tab not scaled, got '+JSON.stringify(sc));
  // Since owner 2026-12-06 the × shares its rule with the corner speaker (:is(.tabclose,.tab-sound)).
  const x=s=>/kx-vertical-icons #verticalTabs #tabs#tabs \.tab\.current:not\(\.accounts-open\) (?::is\()?\.tabclose(?:,\s*\.tab-sound\))?$/.test(s);
  const pos=lastValue(x,'position'),w=lastValue(x,'width'),h=lastValue(x,'height');
  assert(pos&&/^absolute/.test(pos.value),'G5: rail × is laid over the tile, got '+JSON.stringify(pos));
  assert(w&&h&&parseFloat(w.value)>=26&&parseFloat(h.value)>=26,'G5: rail × hit target at least 26×26, got '+JSON.stringify([w,h]));
  passed.push('G5 rail open tab keeps the tile size, × over its corner');
}

// B12: the upper controls occupy the reading end, and the lower row follows the document direction.
{
  const css=read('electron/floating/floating-bar.css'),html=read('electron/floating/floating-bar.html');
  const actions=markup=>[...markup.matchAll(/data-action="([^"]+)"/g)].map(m=>m[1]);
  const caption=html.match(/<header[^>]*>[\s\S]*?<div class="caption-controls">([\s\S]*?)<\/div>/)[1];
  assert.deepEqual(actions(caption),['close','collapse','fullscreen']);
  assert.match(css,/\.caption-controls\{[^}]*border-inline-start:[^}]*flex-direction:row-reverse/);
  const bar=html.match(/<main id="bar">([\s\S]*?)<\/main>/)[1];
  assert.deepEqual([...bar.matchAll(/<nav class="([^"]+)"|<form id="([^"]+)"/g)].map(m=>m[1]||m[2]),['navigation','search','tools']);
  assert.deepEqual(actions(bar.match(/<nav class="navigation"[^>]*>([\s\S]*?)<\/nav>/)[1]),['back','forward','reload','home']);
  const base=/#bar\{([^}]*)\}/.exec(css);
  assert(base&&!/direction:/.test(base[1]),'B12: the lower row follows the document direction');
  passed.push('B12 floating caption and lower toolbar order');
}

// B13: the floating bar's buttons show a KINAN tip (its own dark pill under the control, after a short rest, gone on a
// press or a key, never over the pointer's next target) instead of the white system tooltip from `title`.
{
  const js=read('electron/floating/floating-bar.js'),css=read('electron/floating/floating-bar.css');
  assert(!/\.title\s*=/.test(js),'B13: no system tooltips (title) on the floating bar');
  assert(/id="tip"|\.id='tip'|\.id="tip"/.test(js+read('electron/floating/floating-bar.html')),'B13: the bar has its own tip element');
  assert(/role['"]?\s*[,=]\s*['"]tooltip|role="tooltip"/.test(js+read('electron/floating/floating-bar.html')),'B13: the tip is a tooltip for assistive tech');
  assert(/pointerdown[^;]*hideTip|addEventListener\('pointerdown',hideTip/.test(js),'B13: a press drops the tip');
  assert(/#tip\{[^}]*pointer-events:none/.test(css),'B13: the tip never takes the pointer');
  passed.push('B13 floating bar KINAN tips');
}

// B7: Tab follows what the eye sees. In the window's top area (tab strip or icon rail, toolbar, bookmarks bar) and inside
// a dialog, the next control is the next one in reading order: rows top to bottom, and in a row right to left in Arabic,
// left to right in English (the DOM order ran the toolbar's end cluster and the window buttons backwards in Arabic).
{
  const ev=require('./ui-source.js').partSource('app-events.js').replace(/\r\n/g,'\n');
  const visualOrder=new Function(fnSource(ev,'visualOrder')+'\nreturn visualOrder;')();
  const box=(id,x,y,w=32,h=32)=>({id,getBoundingClientRect:()=>({left:x,top:y,width:w,height:h,right:x+w,bottom:y+h})});
  // A toolbar row with a slightly taller field in the middle, and a second row under it.
  const items=[box('home',900,52),box('reload',1100,52),box('back',1180,52),box('field',300,48,500,40),box('menu',10,52),box('bm',1150,96,90,24)];
  assert.deepEqual(visualOrder(items,true).map(x=>x.id),['back','reload','home','field','menu','bm'],'B7: Arabic reads right to left, row by row');
  assert.deepEqual(visualOrder(items,false).map(x=>x.id),['menu','field','home','reload','back','bm'],'B7: English reads left to right, row by row');
  assert(/function chromeTabOrder\(/.test(ev)&&/visualOrder\(/.test(fnSource(ev,'chromeTabOrder')),'B7: the top area uses the visual order');
  const keydown=ev.slice(ev.indexOf("document.addEventListener('keydown',e=>{"));
  assert(/activeModal&&e\.key==='Tab'[\s\S]{0,400}visualOrder\(/.test(keydown),'B7: dialogs use the visual order too');
  assert(/chromeTabOrder\(e\)/.test(keydown),'B7: Tab in the top area goes through chromeTabOrder');
  passed.push('B7 Tab follows the visual order');
}

console.log('PASS UI audit fixes: '+passed.join('; ')+'.');
