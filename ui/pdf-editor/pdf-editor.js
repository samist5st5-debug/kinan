/* KINAN PDF editor page (owner 2026-12-08; design docs/design/pdf-editor/PROPOSAL.ar.md).
 * Runs in its own sandboxed view (electron/pdf/pdf-editor.js) and talks only to window.kinanPdf (pdf-editor-preload.js).
 *   pdf.js (vendor/pdf/pdfjs) draws pages, text and form fields, with scripting off: a file's JavaScript never runs.
 *   The edit list (pages, items, field values) lives here; nothing touches the file until «Save».
 *   pdf-lib + fontkit + bidi-js (pdf-compose.js) write the edits into a copy with a font from this device, in the
 *   same order and shapes the page shows (pdf-text-layout.js), and only when saving, printing or extracting.
 * Coordinates: points on the page as shown at its own rotation (y down); a page the person turned shows its layer
 * turned, and an item made then carries the opposite angle so it stays upright where it was written. */
(function(){
'use strict';
// Load the local scan decoders in the PDF worker without relaxing the editor CSP.
const scanDecoders={wasmUrl:new URL('../vendor/pdfjs/wasm/',location.href).href,useWasm:true};
const api=window.kinanPdf;
// A failed save or file tool is written to the console as a fixed line (audit B-SH7, 2026-12-18): the error's
// message and stack can hold the document's name, a path on the device or the document's own words (pdf-lib names a
// form field and lists its choices when it refuses a value), so only the error's kind from a fixed list and one of the
// editor's own fixed codes are named. scripts/pdf-editor-error-log-qa.js.
function logFailure(where,error){
 const KINDS=['Error','TypeError','RangeError','SyntaxError','ReferenceError','AbortError','DataCloneError','InvalidStateError','NotReadableError','NotFoundError','SecurityError','EncodingError'];
 const CODES=['no-font','save','write','exists','bad-bytes','bad-name','bad-folder','no-file'];
 const kind=KINDS.includes(error?.name)?error.name:'other',code=CODES.includes(error?.message)?error.message:'';
 console.error('KINAN PDF editor: '+where+' failed ('+kind+(code?', '+code:'')+')');
}
const I18N=window.KINAN_I18N;
const params=new URLSearchParams(location.search);
let lang=params.get('lang')==='en'?'en':'ar';
const PT=96/72;                                    // CSS pixels per point at 100%
const ZOOMS=[.25,.33,.5,.67,.75,.8,.9,1,1.1,1.25,1.5,1.75,2,2.5,3,4,5]; // KINAN's zoom steps (browser-zoom.js)
const MARK_TOOLS=['check','checkbold','cross','dot','ring','box','boxcheck','boxcross','star','dash','aright','aleft','aup','adown'];
const BOX_TOOLS=['rect','ellipse','highlight','whiteout','strike','underline','triangle','diamond','hexagon','starshape','callout'];
const {LINE_TOOLS,itemBounds,overflow,shiftItem,keepOnPage,placeBox,cropOf,turnQuarter,displaySize}=window.KinanPdfGeometry;
// Items drawn with a line that can be dashed or dotted (batch 2 item 3a); pdf-compose.js writes the same pattern.
const DASH_TYPES=['rect','ellipse','line','arrow','arrow2','carrow','polyline','polygon','triangle','diamond','hexagon','starshape','callout'];
// Box-dragged shapes (outlines with an optional fill) and the closed shapes that take a fill.
const SHAPE_TOOLS=['rect','ellipse','triangle','diamond','hexagon','starshape','callout'];
const FILL_TOOLS=['rect','ellipse','polyline','polygon','triangle','diamond','hexagon','starshape','callout'];
const GEOM=()=>window.KinanPdfCompose?.GEOM||{};
// Everything drawn with a stroke of a chosen width (the width row of the options).
const STROKE_TOOLS=[...SHAPE_TOOLS,...LINE_TOOLS,'polyline','polygon','ink','strike','underline'];
// Every tool: its icon, its name and the key that picks it (owner 2026-12-08 «pro»: tools grouped by what they do,
// each group's button is the tool used last in it, the rest in its list).
const TOOLS={select:['pointer','pdfToolSelect','V'],hand:['hand','pdfToolHand','H'],text:['text-tool','pdfToolText','T'],
 check:['check','pdfToolCheck'],checkbold:['mark-check-bold','pdfToolCheckBold'],cross:['close','pdfToolCross','X'],dot:['mark-dot','pdfToolDot'],ring:['radio','pdfToolRing'],
 box:['checkbox','pdfToolBox'],boxcheck:['checkbox-checked','pdfToolBoxCheck'],boxcross:['mark-box-cross','pdfToolBoxCross'],star:['star-filled','pdfToolStar'],dash:['mark-dash','pdfToolDash'],
 aright:['arrow-right','pdfToolArrowRight'],aleft:['arrow-left','pdfToolArrowLeft'],aup:['arrow-up','pdfToolArrowUp'],adown:['arrow-down','pdfToolArrowDown'],
 strike:['mark-strike','pdfToolStrike'],underline:['mark-underline','pdfToolUnderline'],
 rect:['shape-rect','pdfToolRect','R'],ellipse:['shape-ellipse','pdfToolEllipse','O'],line:['shape-line','pdfToolLine'],arrow:['shape-arrow','pdfToolArrow','A'],polyline:['shape-polyline','pdfToolPolyline'],
 arrow2:['shape-arrow-double','pdfToolArrow2'],carrow:['shape-arrow-curved','pdfToolCurvedArrow'],polygon:['shape-polygon','pdfToolPolygon'],image:['image','pdfToolImage','I'],
 triangle:['shape-triangle','pdfToolTriangle'],diamond:['shape-diamond','pdfToolDiamond'],hexagon:['shape-hexagon','pdfToolHexagon'],starshape:['star','pdfToolStarShape'],callout:['shape-callout','pdfToolCallout'],
 ink:['pen','pdfToolPen','P'],marker:['marker','pdfToolMarker','L'],highlight:['highlight','pdfToolHighlight'],eraser:['eraser','pdfToolEraser','E'],whiteout:['whiteout','pdfToolWhiteout','W'],
 date:['date-stamp','pdfToolDate','D'],signature:['signature-image','pdfSignTool','G'],stamp:['stamp','pdfToolStamp','S'],qr:['qr-code','pdfToolQr','Q']};
const GROUPS=[{id:'marks',label:'pdfGroupMarks',key:'M',tools:['check','checkbold','cross','dot','ring','box','boxcheck','boxcross','star','dash','aright','aleft','aup','adown','strike','underline']},
 {id:'shapes',label:'pdfGroupShapes',key:'U',tools:['rect','ellipse','line','arrow','arrow2','carrow','polygon','polyline','triangle','diamond','hexagon','starshape','callout']},
 {id:'draw',label:'pdfGroupDraw',tools:['ink','marker','highlight','eraser','whiteout']},
 {id:'insert',label:'pdfGroupInsert',tools:['image','date','signature']}];
const groupOf=tool=>GROUPS.find(g=>g.tools.includes(tool));
// Tools that put no colour on the page: the properties panel shows no colour for them (owner 2026-12-11: the pen's
// colour stayed in the panel for every tool).
const COLOURLESS=['select','hand','eraser','whiteout','signature','image'];
// The tools the modifier keys change (ui/editor-tools.js) name them on a second line of their tip.
const MOD_TIP_TOOLS=['select',...SHAPE_TOOLS,...LINE_TOOLS,'image'];
const toolTip=name=>{const [,label,key]=TOOLS[name]||[];return t(label)+(key?' ('+key+')':'')+(MOD_TIP_TOOLS.includes(name)?'\n'+t('editorModTip'):'')};
const t=(key,vars)=>{let s;try{s=I18N.t(lang,key)}catch{s=key}for(const [k,v] of Object.entries(vars||{}))s=s.split('{'+k+'}').join(String(v));return s};
// Markup this page builds itself (icons, marks): parsed into nodes, never assigned as innerHTML.
const markup=html=>document.createRange().createContextualFragment(String(html||''));
const setMarkup=(el,html)=>el.replaceChildren(markup(html));
const icon=(name,size=20)=>window.KinanIcons.svg(name,{size});
function h(tag,attrs={},...kids){
 const el=document.createElement(tag);
 for(const [k,v] of Object.entries(attrs||{})){
  if(v==null||v===false)continue;
  if(k==='class')el.className=v;else if(k==='html')el.replaceChildren(markup(v));else if(k==='text')el.textContent=v;
  else if(k.startsWith('on')&&typeof v==='function')el.addEventListener(k.slice(2),v);
  else if(k==='style'&&typeof v==='object')for(const [p,val] of Object.entries(v))el.style.setProperty(p,val);
  else el.setAttribute(k,v===true?'':String(v));
 }
 for(const kid of kids.flat())if(kid!=null&&kid!==false)el.append(kid instanceof Node?kid:document.createTextNode(String(kid)));
 return el;
}
const ib=(name,label,onclick,extra={})=>h('button',{type:'button',class:'k-ib'+(extra.cls?' '+extra.cls:''),'aria-label':label,title:label,'aria-pressed':extra.pressed,'data-tool':extra.tool,'data-act':extra.act,disabled:extra.disabled,onclick},h('span',{html:icon(name)}).firstChild);

// ---------------------------------------------------------------------------------------------- state
const S={token:params.get('doc')||'',name:'',bytes:null,pdf:null,readOnly:false,locked:false,private:false,hasFile:false,
 pages:[],fields:[],values:{},changed:new Set(),zoom:1,tool:'select',sel:null,editing:null,current:0,panel:'fields',textScope:'page',
 undo:[],redo:[],savedKey:'',fonts:{families:[],defaultFamily:'',fallbacks:[]},font:'',size:14,color:'ink',bold:false,align:'start',markSize:16,
 selPages:new Set(),find:{q:'',hits:[],at:-1},assets:new Map(),
 last:{marks:'check',shapes:'rect',draw:'ink',insert:'date'},opts:{width:2,opacity:1,fill:null},poly:null,busy:false,rendered:new Map(),textCache:new Map(),ocr:new Map(),ocrOk:null,scanned:[],spots:new Map(),thumbs:new Map(),translation:null,
 docFonts:null,docFontsLoading:false,propsOpen:true,sideOpen:false,fontQuery:'',propsPos:null,railPos:null};
let pdfjs=null,composer=null,observer=null,thumbObserver=null;
const dialogs=window.KinanPdfDialog.create({h,t,icon});
const colours=window.KinanPdfColor.create({h,t,icon});
const $=sel=>document.querySelector(sel);
async function loadPdfjs(){
 if(pdfjs)return pdfjs;
 pdfjs=await import('../vendor/pdfjs/pdf.min.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdfjs/pdf.worker.min.mjs',location.href).href;
 return pdfjs;
}
function loadScript(src){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=reject;document.head.append(s)})}
// The writer is loaded at the first save, print or extract only.
async function loadComposer(){
 if(composer)return composer;
 for(const src of ['../vendor/pdf-lib.min.js','../vendor/fontkit.umd.min.js','../vendor/bidi.min.js'])await loadScript(src);
 if(!window.KinanPdfCompose)await loadScript('pdf-compose.js'); // index.html loads it first (its figures draw the marks)
 composer=window.KinanPdfCompose.createComposer({PDFLib:window.PDFLib,fontkit:window.fontkit,bidi:window.bidi_js()});
 return composer;
}

// ---------------------------------------------------------------------------------------------- theme
async function applyTheme(look){
 if(!look)try{look=await api.theme()}catch{look=null}
 if(!look)return;
 lang=look.lang==='en'?'en':'ar';
 document.documentElement.lang=lang;document.documentElement.dir=lang==='en'?'ltr':'rtl';setCursors();
 for(const [k,v] of Object.entries(look.vars||{}))if(/^--[\w-]+$/.test(k)&&typeof v==='string'&&v.length<(/^--wash(-stops|-sky)?$/.test(k)?4000:400))document.body.style.setProperty(k,v);
 if(look.font)document.body.style.setProperty('--kpdf-font',look.font);
 setOverhang(look.overhang);setFrame(look.frame);
 // The shell's light/dark scheme (not the device's), so scrollbars and form controls match a dark theme.
 document.documentElement.style.colorScheme=/^(light|dark)$/.test(String(look.scheme||'').trim())?String(look.scheme).trim():'';
 const keep=String(look.bodyClass||'').split(/\s+/).filter(c=>/^(kx-high-contrast|kx-reduced-motion|private-mode|theme-[\w-]+|dark|light)$/.test(c));
 document.body.className=keep.join(' ');
 S.private=!!look.private;
}

// The tab's view runs the page's corner radius past the window's bottom edge (square bottom corners); main says by
// how many CSS px, and the editor ends above that strip so its status bar is never cut.
function setOverhang(v){const n=Number(v);document.body.style.setProperty('--kpdf-overhang',(Number.isFinite(n)&&n>0?Math.min(64,Math.round(n)):0)+'px')}
// Where the view sits in the window (main's frame()): the theme's wash is laid over the whole window and the editor
// shows its own part of it (pdf-editor.css «Theme fabric»), so it continues the bars above without an edge.
function setFrame(f){const st=document.body.style;
 for(const k of ['x','y','w','h']){const n=Number(f&&f[k]);if(f&&Number.isFinite(n)&&(n>0||k==='x'||k==='y'))st.setProperty('--kpdf-f'+k,Math.max(-20000,Math.min(20000,Math.round(n)))+'px');else st.removeProperty('--kpdf-f'+k)}}
let overhangTimer=0;
function refreshOverhang(){clearTimeout(overhangTimer);overhangTimer=setTimeout(()=>{void api.theme().then(look=>{if(look){setOverhang(look.overhang);setFrame(look.frame)}}).catch(()=>{})},120)}

// ---------------------------------------------------------------------------------------------- shell
// A cursor for each tool (owner 2026-12-09, batch 2 item 1): the pen, marker and eraser draw with the icon library's
// own lines (dark on a light edge, so they show on any page), the point of each where it marks. The CSS reads them
// as variables (pdf-editor.css); text, hand and shapes use the system's I-beam, grab and crosshair.
function toolCursor(name,x,y,fallback){
 const ds=[...String(window.KinanIcons?.svg(name,{size:24})||'').matchAll(/\sd="([^"]+)"/g)].map(m=>m[1]);if(!ds.length)return fallback;
 const line=(c,w)=>ds.map(d=>'<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"/>').join('');
 return 'url("data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">'+line('#fff',4.2)+line('#1d2330',1.9)+'</svg>')+'") '+x+' '+y+', '+fallback;
}
function setCursors(){const st=document.documentElement.style;
 for(const [v,n,x,y] of [['pen','pen',4,20],['marker','marker',6,18],['eraser','eraser',7,18]])st.setProperty('--kpdf-cur-'+v,toolCursor(n,x,y,'crosshair'))
 // Owner 2026-12-11 («غير علامة الزايد…»): every other tool that draws or places shows its own icon instead of the plus
 // (shapes, lines, marks, highlight, whiteout, date, signature), marking at the icon's top corner where a drag starts.
 const rules=[];
 for(const [name,[ic]] of Object.entries(TOOLS)){if(['select','hand','text','ink','marker','eraser'].includes(name))continue;
  rules.push('.kpdf-main.tool-'+name+' .kpdf-layer{cursor:'+toolCursor(ic,3,4,'crosshair')+'}')}
 let sheet=document.getElementById('kpdfToolCursors');if(!sheet){sheet=document.createElement('style');sheet.id='kpdfToolCursors';document.head.append(sheet)}
 sheet.textContent=rules.join('\n')}
// The resize handle's cursor follows the item's turn: the corner it sits on points another way at 90° and 270°.
function render(){
 const root=$('#app');root.replaceChildren();
 if(!S.pdf){closeFind();root.append(startView());return}
 const view=h('section',{class:'kpdf-view'});
 view.append(toolbar());
 // PDF24's layout (Sami 2026-12-12): the tool rail beside the page, the selection's options in a bar right above it,
 // and the side panel (objects, pages, text, fields, translation) at the end side, closed until asked for.
 const middle=h('div',{class:'kpdf-middle',style:{display:'grid','grid-template-rows':'auto 1fr','min-height':'0'}});
 middle.append(S.locked?h('div',{class:'kpdf-banner',role:'status'},h('span',{html:icon('lock',16)}).firstChild,t('pdfLockedNote')):h('span',{hidden:true}));
 const body=h('div',{class:'kpdf-body'});
 body.append(rail(),paper(),panel(),propsPanel());
 body.classList.toggle('no-props',!S.propsOpen);body.classList.toggle('no-side',!S.sideOpen);
 middle.append(body);
 view.append(middle,status());
 root.append(view);
 layoutPages();
 refreshProps();syncFormBadge();
}
// One bar (owner 2026-12-09 «خليهم شريط واحد وزع الادوات حسب وظيفتها»; it was two since 2026-12-08): the file's
// name | undo/redo | zoom | form, find, print | save - a separator between groups. The editing tools live in the
// rail beside the paper and their options in the properties panel (owner 2026-12-10, hark/pdf-editor). It never
// wraps or scrolls: when it is too narrow (fitBar), form, find and print fold first, then zoom, each into «More»
// (bar-more), whose list holds exactly what is folded. The name gives way first by itself (it ellipsizes).
function toolbar(){
 const bar=h('div',{class:'kpdf-toolbar kpdf-onebar',role:'toolbar','aria-label':t('pdfBar'),'data-fold':'0'});
 const sep=at=>h('span',{class:'kpdf-sep','data-fold-at':at||null});
 const grp=(id,...kids)=>h('div',{class:'kpdf-tools','data-bar-group':id},...kids);
 const name=h('span',{class:'kpdf-filename',title:S.name,'data-bar-group':'file'},h('span',{html:icon('pdf-editor',18)}).firstChild,h('bdi',{text:S.name||t('pdfEditorTitle')}),
  h('span',{class:'kpdf-dot',id:'kpdfNameDirty',hidden:!dirty(),title:t('pdfUnsaved'),'aria-label':t('pdfUnsaved')}));
 const history=grp('history',ib('undo',t('screenshotEditUndo')+' (Ctrl+Z)',undo,{disabled:!S.undo.length,act:'undo'}),ib('redo',t('screenshotEditRedo')+' (Ctrl+Y)',redo,{disabled:!S.redo.length,act:'redo'}));
 // PDF24's top bar (Sami 2026-12-12): actions only — open, print | undo, redo | pages | zoom | the essential
 // features with their names (fields, text, translation) | the side panel | save. The tools are on the rail.
 const fileG=grp('open',ib('folder',t('pdfHomeChoose'),()=>void openDialog(),{act:'bar-open'}),ib('print',t('kxPrint')+' (Ctrl+P)',printDoc,{act:'print'}));
 const pageOf=h('output',{class:'kpdf-pageof',id:'kpdfBarPage',text:(S.current+1)+'/'+S.pages.length});
 const pagesG=grp('pages',ib('arrow-up',t('pdfPagePrev'),()=>{scrollToPage(Math.max(0,S.current-1))},{act:'page-prev',disabled:S.current<=0}),pageOf,
  ib('arrow-down',t('pdfPageNext'),()=>{scrollToPage(Math.min(S.pages.length-1,S.current+1))},{act:'page-next',disabled:S.current>=S.pages.length-1}));
 const named=(icon_,label,act,run)=>{const b=h('button',{type:'button',class:'kpdf-btn kpdf-named','data-act':act,title:label,onclick:run},h('span',{html:icon(icon_,18)}).firstChild,h('span',{text:label}));return b};
 const feat=grp('features',named('form',t('pdfPanelFields'),'bar-fields',()=>openFormPanel()),named('read-text',t('pdfPanelText'),'bar-text',()=>showSide('text')),named('language',t('pdfPanelTranslate'),'bar-translate',()=>showSide('translate')));
 feat.dataset.foldAt='1';
 bar.append(name,sep(),fileG,sep(),history,sep(),pagesG,h('span',{class:'kpdf-grow'}));
 const zoom=h('div',{class:'kpdf-zoom',role:'group','aria-label':t('pdfZoomLevel'),'data-bar-group':'zoom','data-fold-at':'2'},
  h('button',{type:'button','data-act':'zoom-out','aria-label':t('zoomBubbleOut'),title:t('zoomBubbleOut')+' (Ctrl+−)',html:icon('minus'),onclick:()=>stepZoom(-1)}),
  h('output',{id:'kpdfZoom',text:Math.round(S.zoom*100)+'%',title:t('pdfZoomLevel')+' (Ctrl+0)'}),
  h('button',{type:'button','data-act':'zoom-in','aria-label':t('zoomBubbleIn'),title:t('zoomBubbleIn')+' (Ctrl+=)',html:icon('plus'),onclick:()=>stepZoom(1)}),
  h('button',{type:'button','data-act':'zoom-fit','aria-label':t('pdfZoomFit'),title:t('pdfZoomFit'),html:icon('zoom-fit'),onclick:()=>{fitWidth();setZoom(S.zoom)}}),
  h('button',{type:'button','data-act':'zoom-full','aria-label':t('pdfZoomFull'),title:t('pdfZoomFull')+' (Ctrl+0)',html:icon('fullscreen'),onclick:()=>setZoom(1)}));
 const formB=ib('form',formFillLabel(),()=>openFormPanel(),{act:'form'});
 formB.append(h('span',{class:'kpdf-form-badge',id:'kpdfFormBadge',hidden:true}));
 // Unified editor: the file tools and the picture mode sit with form/find/print and fold into «More» with them.
 formB.hidden=true; // the labelled «الحقول» button carries it now (its badge too)
 const output=grp('output',formB,ib('pdf-merge',t('pdfFileTools'),e=>fileToolsMenu(e.currentTarget),{act:'file-tools',disabled:S.locked}),
  ib('image',t('editorModeImage'),()=>void switchToPicture(),{act:'mode-picture'}),
  ib('search',t('kxFind')+' (Ctrl+F)',openFind,{act:'find'}));
 output.dataset.foldAt='1';
 const more=ib('more',t('pdfBarMore'),()=>barMore(bar,more),{act:'bar-more'});more.dataset.kTip=t('pdfBarMore');more.setAttribute('aria-haspopup','menu');
 // One save button (owner 2026-12-08 19:48): KINAN's own dialog asks for the name, the folder and the kind.
 const save=h('button',{type:'button',class:'kpdf-save',id:'kpdfSave',title:t('pdfSave')+' (Ctrl+S)',disabled:S.locked,onclick:()=>void saveDialog(),html:icon('save',18)+'<span></span>'});
 save.querySelector('span').textContent=t('pdfSave');
 const props=ib('customize',propsToggleLabel(),toggleProps,{act:'props-toggle',pressed:String(S.propsOpen)});props.dataset.kTip=propsToggleLabel();
 const side=ib('sidebar',sideLabel(),toggleSide,{act:'side-toggle',pressed:String(S.sideOpen)});side.dataset.kTip=sideLabel();
 // Grouped by what they do (review 2026-12-12): view (the side panel, zoom, the properties panel), the file's tools
 // (form, file tools, picture mode, find, print), then save.
 bar.append(sep('2'),zoom,sep('1'),feat,sep('1'),output,sep(),grp('panels',side,props),sep(),grp('save',more,save));
 (barFit||=new ResizeObserver(entries=>{for(const e of entries)fitBar(e.target)})).observe(bar);
 return h('div',{class:'kpdf-bars'},bar);
}
// Fold until the bar fits (none, form/find/print, + zoom); measured again whenever the bar is built or changes size.
function fitBar(bar){
 if(!bar||!bar.isConnected)return;
 let f=0;bar.dataset.fold='0';
 while(f<2&&bar.scrollWidth>bar.clientWidth+1){f++;bar.dataset.fold=String(f)}
}
let barFit=null;
// «More»: what is folded, in the bar's order.
function barMore(bar,anchor){
 const f=Number(bar.dataset.fold)||0,items=[];
 if(f>=1)items.push({icon:'form',label:formFillLabel(),act:'bar-form',run:()=>openFormPanel()},...(S.locked?[]:[{icon:'pdf-merge',label:t('pdfFileTools'),act:'bar-file-tools',run:()=>fileToolsMenu(anchor)}]),{icon:'image',label:t('editorModeImage'),act:'bar-mode-picture',run:()=>void switchToPicture()},{icon:'search',label:t('kxFind'),key:'Ctrl+F',act:'bar-find',run:openFind},{icon:'print',label:t('kxPrint'),key:'Ctrl+P',act:'bar-print',run:printDoc});
 if(f>=2){if(items.length)items.push('-');items.push({icon:'minus',label:t('zoomBubbleOut'),key:'Ctrl+−',act:'zoom-out',run:()=>stepZoom(-1)},{icon:'plus',label:t('zoomBubbleIn'),key:'Ctrl+=',act:'zoom-in',run:()=>stepZoom(1)})}
 const box=menu(anchor,items);box.dataset.menu='bar-more';
}
// The form button: opens the fields panel and puts the cursor on the first empty field (focusField's own path).
function openFormPanel(){
 showSide('fields');
 const f=uniqueFields().find(x=>!isFilled(x));if(f)focusField(f.name);
}
function formFillLabel(){
 const n=uniqueFields().filter(f=>!isFilled(f)).length;
 return n?t('pdfFieldsFillCount',{'العدد':n,n}):t('pdfFieldsFill');
}
// The badge on the form button: how many fields are still empty; kept in step whenever anything changes.
function syncFormBadge(){
 const badge=$('#kpdfFormBadge'),btn=document.querySelector('.kpdf-toolbar [data-act="form"]');
 const named=document.querySelector('.kpdf-toolbar [data-act="bar-fields"]');if(named){const n=uniqueFields().filter(f=>!isFilled(f)).length;named.dataset.count=n?String(n):'';named.title=formFillLabel()}
 if(!badge||!btn)return;
 const n=uniqueFields().filter(f=>!isFilled(f)).length;
 badge.hidden=!n;badge.textContent=n?String(n):'';
 btn.title=formFillLabel();btn.setAttribute('aria-label',formFillLabel());
}
function toolBtn(name,extra={}){
 const [ic]=TOOLS[name];
 const b=ib(ic,toolTip(name),()=>setTool(name),{pressed:String(S.tool===name),tool:name,disabled:S.readOnly&&!['select','hand'].includes(name),...extra});
 if(/^a(right|left|up|down)$/.test(name))b.classList.add('kpdf-literal');
 b.dataset.kTip=toolTip(name);
 return b;
}
// The options past the colour for the current tool (in the bar, or in «More» when the bar is narrow).
function optionSpecs(){
 const tool=S.tool,out=[],add=(ic,label,act,run)=>out.push({icon:ic==='size'?'customize':ic,label:t(label),act,run});
 if(STROKE_TOOLS.includes(tool))add('stroke-width','pdfOptWidth','opt-width',widthMenu);
 if(DASH_TYPES.includes(tool))add('line-style','pdfOptDash','opt-dash',dashMenu);
 if(FILL_TOOLS.includes(tool))add('fill','pdfOptFill','opt-fill',fillMenu);
 if(!['select','hand','eraser','whiteout','highlight','marker','text','date','signature'].includes(tool))add('opacity','pdfOptOpacity','opt-opacity',opacityMenu);
 if(MARK_TOOLS.includes(tool))add('size','pdfOptSize','opt-size',sizeMenu);
 if(tool==='date')add('date-stamp','pdfDateForm','opt-date',dateMenu);
 return out;
}
function optBtn(ic,label,act,run){const b=ib(ic==='size'?'customize':ic,label,()=>run(b),{act});b.setAttribute('aria-haspopup','menu');b.dataset.kTip=label;return b}
// A change in the options: the next items take it, and so does the selected item when it has that property.
function setOpt(key,value){
 S.opts[key]=value;if(key==='markSize')S.markSize=value;
 const item=selectedItem();
 if(item&&!S.readOnly){
  const ok=key==='width'?STROKE_TOOLS.includes(item.type):key==='fill'?FILL_TOOLS.includes(item.type):key==='dash'?DASH_TYPES.includes(item.type):key==='opacity'?!['whiteout','highlight'].includes(item.type):key==='markSize'?MARK_TOOLS.includes(item.type):false;
  if(ok){pushUndo();if(key==='fill')item.fill=value==='same'?(item.color||toolColour()).slice():value||undefined;else if(key==='dash'){if(value)item.dash=value;else delete item.dash}else if(key==='markSize'){item.w=item.h=value}else item[key]=value;drawItems(S.sel.page);changed();showFormatBar()}
 }
}
function widthMenu(anchor){menu(anchor,[1,2,3,4,6,8,12].map(v=>({label:t('pdfUnitPt',{'العدد':v,n:v}),icon:'stroke-width',act:'width-'+v,pressed:(selectedItem()?.width??S.opts.width)===v,run:()=>setOpt('width',v)})))}
function opacityMenu(anchor){menu(anchor,[100,80,60,40,20].map(v=>({label:v+'%',icon:'opacity',act:'opacity-'+v,pressed:Math.round((selectedItem()?.opacity??S.opts.opacity)*100)===v,run:()=>setOpt('opacity',v/100)})))}
function dashMenu(anchor){const cur=(selectedItem()?selectedItem().dash:S.opts.dash)||null;menu(anchor,[[null,'mark-dash','pdfOptDashSolid','solid'],['dashed','line-dashed','pdfOptDashDashed','dashed'],['dotted','line-dotted','pdfOptDashDotted','dotted']].map(([v,ic,label,act])=>({label:t(label),icon:ic,act:'dash-'+act,pressed:cur===v,run:()=>setOpt('dash',v)})))}
// The dash pattern of a line «lw» wide, as in pdf-compose.js: dashes three widths long, dots of the line's width.
function dashAttr(item,lw){if(!DASH_TYPES.includes(item.type)||!item.dash)return '';const u=Math.max(lw,.5);return ' stroke-dasharray="'+(item.dash==='dotted'?[.01,u*2]:[u*3,u*3]).map(v=>+v.toFixed(2)).join(' ')+'"'}
function sizeMenu(anchor){menu(anchor,[10,12,14,16,20,24,32,48].map(v=>({label:t('pdfUnitPt',{'العدد':v,n:v}),icon:'customize',act:'size-'+v,pressed:(selectedItem()?.w??S.markSize)===v,run:()=>setOpt('markSize',v)})))}
function fillMenu(anchor){
 const cur=selectedItem()?.fill||S.opts.fill;
 menu(anchor,[{label:t('pdfOptFillNone'),icon:'close',act:'fill-none',pressed:!cur,run:()=>setOpt('fill',null)},{label:t('pdfOptFillSame'),icon:'fill',act:'fill-same',pressed:cur==='same',run:()=>setOpt('fill','same')},
  {label:t('pdfOptFillPick'),icon:'color-picker',act:'fill-pick',run:()=>colours.open(anchor,{value:Array.isArray(cur)?cur:toolColour(),title:t('pdfOptFill'),onPick:rgb=>setOpt('fill',rgb)})}]);
}
function refreshToolbar(){const old=document.querySelector('.kpdf-bars');if(old){const fresh=toolbar();old.replaceWith(fresh)}refreshRail()}
function refreshRail(){const old=document.querySelector('.kpdf-rail');if(old){const fresh=rail();old.replaceWith(fresh)}}
// The panel shows when the user has not closed it (F4) and there is something to set (propsContext).
function applyPropsOpen(){document.querySelector('.kpdf-body')?.classList.toggle('no-props',!S.propsOpen||!propsContext());
 const b=document.querySelector('.kpdf-toolbar [data-act="props-toggle"]');if(b){b.setAttribute('aria-pressed',String(S.propsOpen));const l=propsToggleLabel();b.setAttribute('aria-label',l);b.title=l;b.dataset.kTip=l}}
// The properties panel's switch (owner 2026-12-11: once closed there was no clear way back): one button in the top bar
// that never folds, pressed while the panel shows, and F4 (the common «properties» key) from anywhere in the editor.
const propsToggleLabel=()=>t(S.propsOpen?'pdfPropsHide':'pdfPropsShow')+' (F4)';
function toggleProps(){S.propsOpen=!S.propsOpen;applyPropsOpen();if(S.propsOpen){refreshProps();$('.kpdf-toast')?.remove()}else toast(t('pdfPropsWhere'))}
// Keep frequent editor actions one click away; shapes share one compact chooser.
const RAIL=[['select','hand','text'],['ink','marker','highlight','eraser'],['shapes','underline','strike','date'],['image','stamp','signature','qr','more']];
const RAIL_SHAPES=GROUPS.find(g=>g.id==='shapes').tools;
const MORE_TOOLS=Object.keys(TOOLS).filter(n=>!RAIL.flat().includes(n)&&!RAIL_SHAPES.includes(n));
function railToolGroup(id,tools,label,iconName){
 const active=tools.includes(S.tool);
 return h('span',{class:'kpdf-group'+(id==='more'?' kpdf-rail-more':'')+(active?' is-active':''),'data-group':id,'data-tools':tools.join(' ')},
  h('button',{type:'button',class:'k-ib kpdf-group-more','data-group-more':id,'aria-haspopup':'menu','aria-pressed':String(active),'aria-label':label,title:label,'data-k-tip':label,disabled:S.readOnly,
   html:icon(active?TOOLS[S.tool][0]:iconName),onclick:e=>railToolMenu(e.currentTarget,id,tools,label)}));
}
function rail(){
 const r=h('div',{class:'kpdf-rail kx-rail kx-float',role:'toolbar','aria-label':t('pdfRailTools'),'aria-orientation':'vertical'});
 RAIL.forEach((list,k)=>{
  if(k)r.append(h('span',{class:'kpdf-rail-sep kx-rail-sep',role:'separator'}));
  const g=h('div',{class:'kpdf-rail-group kx-rail-group',role:'group','data-rail-group':String(k+1)});
  for(const n of list){
   if(n==='shapes')g.append(railToolGroup(n,RAIL_SHAPES,t('pdfGroupShapes'),'shape-rect'));
   else if(n==='more')g.append(railToolGroup(n,MORE_TOOLS,t('pdfRailMore'),'more'));
   else g.append(toolBtn(n));
  }
  r.append(g);
 });
 // PDF24's dot (Sami 2026-12-13): always the current colour as a solid dot, also with Select and the other tools
 // without a colour of their own (it was a hatched empty circle there); picking it sets the colour the next shape takes.
 r.append(h('span',{class:'kpdf-rail-sep kx-rail-sep',role:'separator'}),
  h('button',{type:'button',class:'kpdf-rail-colour kx-rail-colour','data-act':'rail-colour','aria-label':t('pdfColorForTool'),title:t('pdfColorForTool'),'data-k-tip':t('pdfColorForTool'),'aria-haspopup':'dialog',
   disabled:S.readOnly,style:{'--sw':cssColour(toolColour())},onclick:e=>openToolColour(e.currentTarget)}),
  dockGrip());
 queueMicrotask(()=>placeRail());
 return r;
}
// The rail's grip: dragged, it moves the rail anywhere (and the rail is no longer docked); pressed without a move it
// opens PDF24's 3x3 grid that docks the rail at an edge or a corner of the work area (kpdf.railDock). Docked at the
// top or the bottom the rail lies in a row.
const DOCKS=[['tl','pdfDockTopLeft',-45],['t','pdfDockTop',0],['tr','pdfDockTopRight',45],['l','pdfDockLeft',-90],null,['r','pdfDockRight',90],['bl','pdfDockBottomLeft',-135],['b','pdfDockBottom',180],['br','pdfDockBottomRight',135]];
function railDock(){if(S.railDock===undefined){let v=null;try{v=localStorage.getItem('kpdf.railDock')}catch{}S.railDock=DOCKS.some(d=>d&&d[0]===v)?v:null}return S.railDock}
function dockGrip(){
 const g=floatGrip('kpdf-rail-grip','rail-grip',t('pdfRailMoveDock'));let at=null;
 g.setAttribute('aria-haspopup','menu');
 g.addEventListener('pointerdown',()=>{const r=g.closest('.kpdf-rail');at=r?{x:r.offsetLeft,y:r.offsetTop}:null},true);
 g.addEventListener('click',()=>{const r=g.closest('.kpdf-rail');if(!r)return;
  if(at&&(Math.abs(r.offsetLeft-at.x)>2||Math.abs(r.offsetTop-at.y)>2)){setDock(null,true);return}
  dockMenu(g)});
 return g;
}
function setDock(d,moved){
 S.railDock=d;try{if(d)localStorage.setItem('kpdf.railDock',d);else localStorage.removeItem('kpdf.railDock')}catch{}
 const el=document.querySelector('.kpdf-rail');if(!el)return;
 if(d){S.railPos=null;delete FLOAT.cache.railPos;try{localStorage.removeItem('kpdf.railPos')}catch{}}
 const was=el.classList.contains('is-row');el.classList.toggle('is-row',d==='t'||d==='b');
 if(moved&&was)floatPut(el,{x:el.offsetLeft,y:el.offsetTop},true);
 if(d)placeRail();
}
function dockMenu(anchor){
 closeMenus();
 const cur=railDock(),box=h('div',{class:'kpdf-menu kpdf-dock',role:'menu','aria-label':t('pdfDockTitle'),'data-menu':'dock'});
 for(const d of DOCKS){
  if(!d){box.append(h('span',{class:'kpdf-dock-here','aria-hidden':'true'}));continue}
  const b=h('button',{type:'button',role:'menuitemradio',class:'k-ib','data-dock':d[0],'aria-checked':String(cur===d[0]),'aria-label':t(d[1]),title:t(d[1]),'data-k-tip':t(d[1]),
   onclick:()=>{closeMenus();setDock(d[0])}},h('span',{html:icon('arrow-up',18)}).firstChild);
  b.firstChild.style.transform='rotate('+d[2]+'deg)';box.append(b);
 }
 document.body.append(box);
 const r=anchor.getBoundingClientRect(),w=box.offsetWidth,hh=box.offsetHeight;
 let left=r.left+r.width/2-w/2,top=r.bottom+6;if(top+hh>innerHeight-8)top=r.top-6-hh;
 const rail=anchor.closest('.kpdf-rail')?.getBoundingClientRect();
 if(rail&&!anchor.closest('.kpdf-rail').classList.contains('is-row')&&top<rail.bottom-4){left=rail.left>innerWidth/2?rail.left-w-6:rail.right+6;top=Math.min(innerHeight-hh-8,Math.max(8,r.bottom-hh))}
 box.style.left=Math.round(Math.max(8,Math.min(innerWidth-w-8,left)))+'px';box.style.top=Math.round(Math.max(8,top))+'px';
 setTimeout(()=>{if(box.isConnected)document.addEventListener('pointerdown',outside,{capture:true})},0);
 function outside(e){if(!box.isConnected){document.removeEventListener('pointerdown',outside,{capture:true});return}if(!box.contains(e.target))closeMenus()}
 box._outside=outside;
 box.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMenus();anchor.focus()}});
 (box.querySelector('[aria-checked="true"]')||box.querySelector('button'))?.focus();
 return box;
}
function railToolMenu(anchor,id,tools,label){
 const box=menu(anchor,tools.map(n=>({icon:TOOLS[n][0],label:t(TOOLS[n][1]),key:TOOLS[n][2]||'',tool:n,
  tip:MOD_TIP_TOOLS.includes(n)?toolTip(n):undefined,description:MOD_TIP_TOOLS.includes(n)?t('editorModTip'):undefined,pressed:S.tool===n,literal:/^a(right|left|up|down)$/.test(n),run:()=>setTool(n)})),{cols:2});
 box.dataset.menu=id;box.setAttribute('aria-label',label);
}
// Floating panels (the rail and the options bar, Sami 2026-12-13): moved only by their own grip, with the mouse or the
// arrow keys, kept inside .kpdf-body, and remembered per editor in localStorage (kpdf.railPos, kpdf.propsPos). The
// logic is KinanEditorTools.floatKit, the same the picture editor's rail and pill use (ui/editor-tools.js).
const floatKey=el=>el.classList.contains('kpdf-rail')?'railPos':'propsPos';
const FLOAT=window.KinanEditorTools.floatKit({area:()=>document.querySelector('.kpdf-body'),prefix:'kpdf.',keyOf:floatKey});
function floatGrip(cls,act,label){return FLOAT.wire(h('button',{type:'button',class:'kx-grip '+cls,'data-act':act,'aria-label':label,title:label,'data-k-tip':label,html:icon('grip',16)}))}
function floatPut(el,pos,keep){const p=FLOAT.put(el,pos,keep);if(keep)S[floatKey(el)]=FLOAT.saved(floatKey(el));return p}
function floatSaved(key){return S[key]||FLOAT.saved(key)}
const floatAt=(el,v)=>FLOAT.at(el,v);
// The rail's own place: where it was put, or at the reading start of the grey, 12px in.
function placeRail(){
 const el=document.querySelector('.kpdf-rail'),body=document.querySelector('.kpdf-body');if(!el||!body)return;
 const dock=railDock();el.classList.toggle('is-row',dock==='t'||dock==='b');
 if(dock){const bw=body.clientWidth,bh=body.clientHeight,w=el.offsetWidth,hh=el.offsetHeight,pad=12;
  const x=/l/.test(dock)?pad:/r/.test(dock)?bw-w-pad:(bw-w)/2,y=/t/.test(dock)?pad:/b/.test(dock)?bh-hh-pad:(bh-hh)/2;
  floatPut(el,{x,y},false);return}
 const saved=floatSaved('railPos'),rtl=document.documentElement.dir==='rtl';
 floatPut(el,saved?floatAt(el,saved):{x:rtl?body.clientWidth-el.offsetWidth-12:12,y:12},false);
}
function propsPanel(){
 const aside=h('aside',{class:'kpdf-props kx-pill kx-float',id:'kpdfProps','aria-label':t('pdfPropsTitle')});
 aside.append(floatGrip('kpdf-props-grip','props-grip',t('pdfPropsMove')));
 aside.append(h('div',{class:'kpdf-props-head'},h('span',{class:'kpdf-props-title',text:t('pdfPropsTitle')}),
  ib('close',t('pdfPropsHide')+' (F4)',()=>{S.propsOpen=false;applyPropsOpen();toast(t('pdfPropsWhere'))},{act:'props-hide'})));
 aside.append(h('div',{class:'kpdf-props-body',id:'kpdfPropsBody'}));
 queueMicrotask(()=>refreshProps());
 return aside;
}
// KINAN's own look fonts, by their device family name; only the ones installed on this device can be written
// into a PDF, so only those are listed (the «local» pick is not known to this page and sits in System fonts).
const KINAN_FONTS=['IBM Plex Sans Arabic','Cairo','Rubik','Almarai','Tahoma','Segoe UI'];
function normFontName(s){return String(s||'').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g,'')}
// A PDF's font name to a family name: drop the subset tag (ABCDEF+) and the style suffix (Arial-BoldMT -> Arial).
function cleanDocFontName(raw){
 let n=String(raw||'').trim();
 n=n.replace(/^[A-Z]{6}\+/,'');
 n=n.replace(/[-,](bold|italic|regular|medium|light|black|semibold|demi|oblique|condensed).*$/i,'');
 n=n.replace(/(PSMT|PS|MT)$/,'');
 return n.trim();
}
function matchFamily(name){
 const key=normFontName(name);
 return S.fonts.families.find(f=>normFontName(f.family)===key)||S.fonts.families.find(f=>{const k=normFontName(f.family);return k.startsWith(key)||key.startsWith(k)})||null;
}
// The fonts the open file itself uses (pdf.js: each text run names its font, and the page's commonObjs holds the
// font object with its real name — systemFontInfo.baseFontName, else fallbackName). Matched against the fonts
// installed on this device, so the person can write in the file's own font; unmatched ones are shown disabled.
async function docFonts(){
 if(S.docFonts)return S.docFonts;
 if(S.docFontsLoading)return [];
 S.docFontsLoading=true;
 const found=new Map();
 try{
  for(let i=0;i<S.pages.length;i++){
   const entry=S.pages[i];if(entry.src==null)continue;
   const page=await S.pdf.getPage(entry.src+1);
   const tc=await page.getTextContent();
   for(const it of tc.items||[]){
    if(!it.fontName)continue;
    let f=null;
    try{if(page.commonObjs&&page.commonObjs.has(it.fontName))f=page.commonObjs.get(it.fontName)}catch{}
    if(!f)continue;
    const raw=f.systemFontInfo&&f.systemFontInfo.baseFontName?f.systemFontInfo.baseFontName:(f.fallbackName||'');
    const name=cleanDocFontName(raw);
    if(!name)continue;
    const k=normFontName(name);
    if(!found.has(k))found.set(k,{name,family:matchFamily(name)?.family||null});
   }
  }
 }catch{}
 S.docFonts=[...found.values()];S.docFontsLoading=false;
 return S.docFonts;
}
// The font list, in sections (English family names only, one per row): the file's fonts, KINAN's fonts, then
// every font on the device (filtered by the search box). A file font that is not installed is shown disabled.
function fillFontOptions(fontSel,item){
 const current=S.fonts.families.find(f=>f.regular===item.font||f.bold===item.font)?.family||S.fonts.defaultFamily;
 fontSel.replaceChildren();
 const docs=S.docFonts||[];
 if(docs.length){
  const g=h('optgroup',{label:t('pdfFontDoc')});
  for(const d of docs){
   const o=h('option',{value:d.family||'',text:d.name,dir:'ltr',disabled:d.family?null:''});
   if(d.family)o.selected=d.family===current;else o.title=t('pdfFontNotInstalled',{'الاسم':d.name,name:d.name});
   g.append(o);
  }
  fontSel.append(g);
 }
 const kinan=KINAN_FONTS.map(n=>S.fonts.families.find(f=>f.family===n)).filter(Boolean);
 if(kinan.length){
  const g=h('optgroup',{label:t('pdfFontKinan')});
  for(const f of kinan)g.append(h('option',{value:f.family,selected:f.family===current,text:f.family,dir:'ltr'}));
  fontSel.append(g);
 }
 const sys=h('optgroup',{label:t('pdfFontSystem')});
 const q=normFontName(S.fontQuery||'');
 for(const f of S.fonts.families){if(q&&!normFontName(f.family).includes(q))continue;sys.append(h('option',{value:f.family,selected:f.family===current,text:f.family,dir:'ltr'}))}
 fontSel.append(sys);
 fontSel.title=t('pdfFmtFont')+': '+(current||'');
}
// Alt + wheel over the paper: the selected text grows or shrinks a point at a time (Ctrl + wheel still zooms).
function bumpTextSize(d){
 const it=selectedItem();if(!it||it.type!=='text'||S.readOnly)return;
 const v=Math.max(4,Math.min(400,Math.round(it.size||S.size)+d));
 S.size=v;pushUndo();it.size=v;
 if(S.editing&&S.editing.item===it){const el=S.editing.el,s=scaleOf();el.style.fontSize=it.size*s+'px';el.style.setProperty('--s',it.size*s+'px');it.w=el.offsetWidth/s}
 else drawItems(S.sel.page);
 changed();refreshProps();
}
function openToolColour(btn){
 colours.open(btn,{value:toolColour(),title:t('pdfColorForTool'),onPick:rgb=>{if(S.tool==='highlight')S.hl=rgb;else S.rgb=rgb;syncToolColour()}});
}
function syncToolColour(){const bar=document.querySelector('[data-act="tool-colour"] .kpdf-colour-bar');if(bar&&!COLOURLESS.includes(S.tool))bar.style.setProperty('--sw',cssColour(toolColour()));
 const dot=document.querySelector('.kpdf-rail-colour');if(dot)dot.style.setProperty('--sw',cssColour(toolColour()))}
function menu(anchor,items,{grid=false,cols=1}={}){
 closeMenus();
 const box=h('div',{class:'kpdf-menu'+(cols>1?' two-col':''),role:'menu'});
 const content=grid?h('div',{class:'kpdf-menu-grid'}):box;
 if(grid)box.append(content);
 for(const item of items){
  if(item==='-'){box.append(h('div',{class:'kpdf-menu-sep'}));continue}
  if(item.grid){const g=h('div',{class:'kpdf-menu-grid'});for(const x of item.grid)g.append(ib(x.icon,x.label,()=>{closeMenus();x.run()},{pressed:x.pressed===undefined?undefined:String(x.pressed),tool:x.tool}));box.append(g);continue}
  box.append(h('button',{type:'button',role:'menuitem',title:item.tip,'data-k-tip':item.description?item.tip:undefined,'aria-description':item.description,class:item.literal?'kpdf-literal':null,'data-act':item.act,'data-tool':item.tool,'aria-pressed':item.pressed===undefined?undefined:String(item.pressed),onclick:()=>{closeMenus();item.run()}},
   h('span',{html:icon(item.icon,18)}).firstChild,h('span',{class:'kpdf-menu-label',text:item.label}),item.key?h('kbd',{class:'kpdf-key',text:item.key}):null));
 }
 document.body.append(box);
 const r=anchor.getBoundingClientRect(),w=box.offsetWidth;
 const rtl=document.documentElement.dir==='rtl';
 // Below its button, or above it when it would run past the window's foot (a button low in the properties panel left
 // its last rows off screen); a list taller than both scrolls.
 const hgt=box.offsetHeight,below=innerHeight-r.bottom-14,above=r.top-14;
 let top=r.bottom+6;
 if(hgt>below&&above>below){top=Math.max(8,r.top-6-hgt);if(hgt>above){box.style.maxHeight=above+'px';box.style.overflowY='auto'}}
 else if(hgt>below){box.style.maxHeight=Math.max(120,below)+'px';box.style.overflowY='auto'}
 box.style.top=Math.round(top)+'px';
 box.style.left=Math.round(Math.max(8,Math.min(innerWidth-w-8,rtl?r.right-w:r.left)))+'px';
 // «Press outside» closes it. The listener goes with the menu: it is added only if the menu is still there when it
 // comes due, and a menu that left the page some other way takes its listener with it at the next press - left behind
 // it shut every later menu at the press, before its item took the click (batch2 12b, owner 2026-12-09).
 setTimeout(()=>{if(box.isConnected)document.addEventListener('pointerdown',outside,{capture:true})},0);
 function outside(e){if(!box.isConnected){document.removeEventListener('pointerdown',outside,{capture:true});return}if(!box.contains(e.target)){closeMenus()}}
 box._outside=outside;
 box.querySelector('button')?.focus();
 return box;
}
function closeMenus(){for(const m of document.querySelectorAll('.kpdf-menu')){document.removeEventListener('pointerdown',m._outside,{capture:true});m.remove()}}

function status(){
 const bar=h('footer',{class:'kpdf-status'},h('span',{id:'kpdfPageOf',text:t('pdfPageOf',{'الرقم':S.current+1,'العدد':S.pages.length,n:S.current+1,total:S.pages.length})}));
 const end=h('span',{class:'kpdf-status-end'});
 end.append(h('span',{class:'kpdf-unsaved',id:'kpdfUnsaved',hidden:!dirty()},h('span',{class:'kpdf-dot','aria-hidden':'true'}),t('pdfUnsaved')));
 end.append(h('span',{class:'kpdf-private'},h('span',{html:icon('lock',14)}).firstChild,t('pdfEditorPrivacy')));
 bar.append(end);return bar;
}

// ---------------------------------------------------------------------------------------------- side panel
function panel(){
 const aside=h('aside',{class:'kpdf-panel',id:'kpdfPanel'});
 const seg=h('div',{class:'kpdf-seg',role:'tablist'});
 // Five tabs (Sami 2026-12-12, PDF24's sidebar plus KINAN's essentials): what was placed, the pages, the text, the
 // fields and the translation.
 const TAB={objects:'pdfPanelObjects',pages:'pdfPanelPages',text:'pdfPanelText',fields:'pdfPanelFields',translate:'pdfPanelTranslate'};
 // Icon-only and evenly spaced (Sami 2026-12-13); the open tab's name is the panel's title.
 const TAB_ICON={objects:'list',pages:'file',text:'text-size',fields:'form',translate:'language'};
 for(const id of Object.keys(TAB))seg.append(h('button',{type:'button',role:'tab','data-panel':id,'aria-selected':String(S.panel===id),class:S.panel===id?'selected':'',
  'aria-label':t(TAB[id]),title:t(TAB[id]),'data-k-tip':t(TAB[id]),html:icon(TAB_ICON[id],18),onclick:()=>showSide(id)}));
 aside.append(seg,h('h2',{class:'kpdf-panel-title',id:'kpdfPanelTitle',text:t(TAB[S.panel]||'pdfPanelFields')}),h('div',{class:'kpdf-panel-body',id:'kpdfPanelBody'}));
 queueMicrotask(()=>fillPanel());
 return aside;
}
// One side panel (pages, text, fields), closed when a file opens (review 2026-12-12, Sami: the page is the main thing;
// Acrobat/Edge, design reference B§4). Its switch is in the top bar; a tab, «fill the form», «detect fields» and a
// translation open it at their page.
const sideLabel=()=>t(S.sideOpen?'pdfSideHide':'pdfSideShow');
// Opening or closing it changes the page's room: a page shown fitted to the width is fitted again (otherwise a part
// of it would sit out of view beside the panel); a zoom the user chose stays.
function applySide(){const was=fitZoom(),fitted=was!=null&&Math.abs(S.zoom-was)<1e-6;
 document.querySelector('.kpdf-body')?.classList.toggle('no-side',!S.sideOpen);
 if(fitted){const z=fitZoom();if(z!=null&&Math.abs(z-S.zoom)>1e-6)setZoom(z)}
 const b=document.querySelector('.kpdf-toolbar [data-act="side-toggle"]');if(b){b.setAttribute('aria-pressed',String(S.sideOpen));const l=sideLabel();b.setAttribute('aria-label',l);b.title=l;b.dataset.kTip=l}}
function showSide(id){if(id)S.panel=id;S.sideOpen=true;applySide();refreshPanel();placeRail();placeFormatBar()}
function toggleSide(){S.sideOpen=!S.sideOpen;applySide();if(S.sideOpen)refreshPanel();placeRail();placeFormatBar()}
function refreshPanel(){
 const aside=$('#kpdfPanel');if(!aside)return;
 for(const b of aside.querySelectorAll('[data-panel]')){const on=b.dataset.panel===S.panel;b.setAttribute('aria-selected',String(on));b.className=on?'selected':''}
 const title=$('#kpdfPanelTitle'),cur=aside.querySelector('[data-panel].selected');if(title&&cur)title.textContent=cur.getAttribute('aria-label');
 fillPanel();
}
function fillPanel(){
 const body=$('#kpdfPanelBody');if(!body)return;
 body.replaceChildren();
 body.dataset.objects=S.panel==='objects'?S.pages.reduce((a,e,i)=>a+i+':'+e.items.length+',',''):'';
 if(S.panel==='fields')fieldsPanel(body);else if(S.panel==='text')textPanel(body);else if(S.panel==='objects')objectsPanel(body);else if(S.panel==='translate')translatePanel(body);else pagesPanel(body);
}
const isFilled=f=>{const v=S.values[f.name];return f.type==='checkbox'?v===true:!!String(v??'').trim()};
function fieldsPanel(body){
 const fields=uniqueFields();
 const spots=[...S.spots.values()].reduce((n,l)=>n+l.length,0);
 const convert=S.readOnly||!spots?null:h('button',{type:'button',class:'kpdf-btn primary','data-act':'convert-fields',title:t('pdfFieldsConvertTip'),onclick:()=>convertSpots()},
  h('span',{html:icon('form',18)}).firstChild,h('span',{text:t('pdfFieldsConvert')}));
 if(!fields.length){body.append(h('div',{class:'kpdf-note'},h('span',{html:icon('info',16)}).firstChild,h('div',{class:'kpdf-note-body'},h('span',{text:t('pdfFieldsNoneFlat')}),
  S.readOnly?null:h('button',{type:'button',class:'kpdf-btn','data-act':'detect-fields',onclick:()=>void detectFields()},h('span',{html:icon('checkbox',18)}).firstChild,h('span',{text:t('pdfFieldsDetect')})),
  convert?h('span',{class:'kpdf-muted',text:t('pdfFieldsConvertTip')}):null,convert)));return}
 const done=fields.filter(isFilled).length;
 // the browser's one progress bar (KinanMotion.progress): accent or loading gradient, success when every field is filled
 const head=h('div',{class:'kpdf-panel-head'},h('span',{class:'kpdf-muted',id:'kpdfFieldsDone',text:t('pdfFieldsDone',{'المكتمل':done,'العدد':fields.length,done,n:fields.length})}));
 head.insertAdjacentHTML('afterbegin',KinanMotion.progress(Math.round(done/fields.length*100)));body.append(head);
 const list=h('ul',{class:'kpdf-flist'});
 for(const f of fields){
  const v=S.values[f.name];
  const shown=f.type==='checkbox'?(v?t('pdfFieldChecked'):''):f.type==='radio'?(v?String(v):''):String(v??'');
  const kind=f.type==='checkbox'?'checkbox-checked':f.type==='radio'?'radio-on':f.type==='choice'?'list':f.date?'date-stamp':'text-tool';
  list.append(h('li',{class:'kpdf-frow','data-field':f.name,onclick:()=>focusField(f.name)},h('span',{class:'kpdf-frow-icon',html:icon(kind,18)}),
   h('span',{class:'kpdf-frow-text'},h('span',{class:'kpdf-frow-name'},h('bdi',{text:f.label||f.name})),h('span',{class:'kpdf-frow-val'},h('bdi',{text:shown||t('pdfFieldEmpty')}))),
   f.required&&!isFilled(f)?h('span',{class:'kpdf-chip',text:t('pdfFieldRequired')}):null));
 }
 body.append(list,h('div',{class:'kpdf-panel-foot'},h('button',{type:'button',class:'kpdf-btn',onclick:()=>{const f=fields.find(x=>!isFilled(x));if(f)focusField(f.name)}},
  h('span',{html:icon('arrow-down',18)}).firstChild,h('span',{text:t('pdfFieldNextEmpty')}))));
}
function uniqueFields(){const seen=new Set();return S.fields.filter(f=>{if(seen.has(f.name))return false;seen.add(f.name);return true})}
function textPanel(body){
 const seg=h('div',{class:'kpdf-seg two',role:'radiogroup'},
  ...['page','all'].map(id=>h('button',{type:'button','data-scope':id,'aria-selected':String(S.textScope===id),class:S.textScope===id?'selected':'',text:t(id==='page'?'pdfTextThisPage':'pdfTextAllPages'),onclick:()=>{S.textScope=id;fillPanel()}})));
 // A few lines show until «show all the text» (review 2026-12-12, Sami: the tab dumped the whole page's text).
 const out=h('div',{class:'kpdf-text'+(S.textFull?'':' is-clamped'),id:'kpdfText',dir:'auto',tabindex:'0'});
 const more=h('button',{type:'button',class:'kpdf-btn kpdf-text-more','data-act':'text-more','aria-expanded':String(!!S.textFull),text:t(S.textFull?'pdfTextLess':'pdfTextMore'),
  onclick:()=>{S.textFull=!S.textFull;out.classList.toggle('is-clamped',!S.textFull);more.textContent=t(S.textFull?'pdfTextLess':'pdfTextMore');more.setAttribute('aria-expanded',String(S.textFull))}});
 const note=h('div',{class:'kpdf-note',id:'kpdfScanNote',hidden:true},h('span',{html:icon('info',16)}).firstChild,
  h('div',{class:'kpdf-note-body'},h('span',{id:'kpdfScanText'}),
   h('button',{type:'button',class:'kpdf-btn','data-act':'ocr-page',hidden:!S.ocrOk,onclick:e=>readScanned(e.currentTarget)},h('span',{html:icon('read-text',18)}).firstChild,h('span',{text:t('pdfTextOcr')}))));
 // Only a computer that can read text in a picture (Windows with an OCR language) shows «Extract text».
 if(S.ocrOk==null){S.ocrOk=false;void api.ocrAvailable?.().then(r=>{S.ocrOk=!!r?.available;const b=$('#kpdfScanNote [data-act="ocr-page"]');if(b)b.hidden=!S.ocrOk}).catch(()=>{})}
 const btns=h('div',{class:'kpdf-row-btns'},
  h('button',{type:'button',class:'kpdf-btn','data-act':'copy-text',onclick:async()=>{if(await api.copyText(await panelText()))toast(t('pdfCopied'))}},h('span',{html:icon('copy',18)}).firstChild,h('span',{text:t('pdfTextCopy')})),
  h('button',{type:'button',class:'kpdf-btn','data-act':'save-text',onclick:async()=>{await exportText(async()=>api.saveText(await panelText(),S.name))}},h('span',{html:icon('download',18)}).firstChild,h('span',{text:t('pdfTextExport')})));
 const tr=h('div',{class:'kpdf-row-btns'},
  h('button',{type:'button',class:'kpdf-btn','data-act':'translate-selection',onclick:()=>translate('selection')},h('span',{html:icon('language',18)}).firstChild,h('span',{text:t('pdfTranslateSelection')})),
  h('button',{type:'button',class:'kpdf-btn','data-act':'translate-all',onclick:()=>translate('all')},h('span',{html:icon('language',18)}).firstChild,h('span',{text:t('pdfTranslateAll')})));
 body.append(h('div',{class:'kpdf-panel-head kpdf-panel-head-col'},seg,btns),out,more,note);
 void tr;
 void panelText().then(text=>{out.textContent=text||'';});
}
// «الترجمة» (Sami 2026-12-12: one of the three essentials): its own tab with the two actions and the result.
function translatePanel(body){
 body.append(h('div',{class:'kpdf-row-btns'},
  h('button',{type:'button',class:'kpdf-btn','data-act':'translate-selection',onclick:()=>translate('selection')},h('span',{html:icon('language',18)}).firstChild,h('span',{text:t('pdfTranslateSelection')})),
  h('button',{type:'button',class:'kpdf-btn','data-act':'translate-all',onclick:()=>translate('all')},h('span',{html:icon('language',18)}).firstChild,h('span',{text:t('pdfTranslateAll')}))),translationBox());
}
// «العناصر المُدرجة» / «Inserted items» (PDF24's first tab, owner 2026-12-13, image-7d3cf2296a5a): every placed item
// grouped by page, each row with its icon, a dot in the item's colour, its name and a delete button; a press on a row
// selects the item on its page and brings it into view. The list follows each change while the tab is open.
function objectsPanel(body){
 let any=false;
 S.pages.forEach((entry,i)=>{
  const list=entry.items.map((it,k)=>({it,k})).filter(({it})=>it.type!=='image'||it.asset);if(!list.length)return;any=true;
  body.append(h('p',{class:'kpdf-section-title',text:t('pdfPageN',{'الرقم':i+1,n:i+1})}));
  const ul=h('ul',{class:'kpdf-objects'});
  for(const {it,k} of list){const label=TOOLS[it.type]?t(TOOLS[it.type][1]):it.type==='image'?t('pdfPropPicture'):it.type;
   ul.append(h('li',{class:'kpdf-object'+(S.sel&&S.sel.page===i&&S.sel.index===k?' is-current':''),'data-page':String(i),'data-item':String(k)},
    h('button',{type:'button',class:'kpdf-object-pick',onclick:()=>pickObject(i,k)},
     h('span',{html:icon(TOOLS[it.type]?.[0]||'image',16)}).firstChild,h('span',{class:'kpdf-object-dot','aria-hidden':'true',style:{'--sw':cssColour(it.color||[0,0,0])}}),
     h('bdi',{text:it.type==='text'&&it.text?it.text.slice(0,40):label})),
    S.readOnly?null:withTip(ib('trash',t('pdfFmtDelete'),()=>{if(S.editing)commitText();pushUndo();S.pages[i].items.splice(k,1);S.sel=null;drawItems(i);changed();refreshProps();fillPanel()},{act:'object-delete'}),t('pdfFmtDelete'))));
  }
  body.append(ul);
 });
 if(!any)body.append(h('p',{class:'kpdf-muted',text:t('pdfObjectsNone')}));
}
function pickObject(i,k){
 if(S.editing)commitText();S.sel={page:i,index:k};S.current=i;scrollToPage(i);drawItems(i);showFormatBar();fillPanel();
 requestAnimationFrame(()=>document.querySelector('.kpdf-item[data-page="'+i+'"][data-item="'+k+'"]')?.scrollIntoView({block:'center',inline:'nearest'}));
}
// The open «Inserted items» tab follows the pages (an item added, moved to another page or deleted) and the selection.
function syncObjects(){if(!S.sideOpen||S.panel!=='objects')return;const body=$('#kpdfPanelBody');if(!body)return;
 const n=S.pages.reduce((a,e,i)=>a+i+':'+e.items.length+',','');if(body.dataset.objects!==n){fillPanel();body.dataset.objects=n;return}
 for(const li of body.querySelectorAll('li.kpdf-object'))li.classList.toggle('is-current',!!S.sel&&S.sel.page===+li.dataset.page&&S.sel.index===+li.dataset.item)}
async function exportText(write){
 try{
  const r=await write();
  if(r?.ok)toast(t('pdfSavedAs',{'الاسم':r.name,name:r.name}));
  else if(r?.error!=='cancelled')toast(t('pdfSaveFailed'));
 }catch{toast(t('pdfSaveFailed'))}
}
function translationBox(){
 const tr=S.translation;
 const box=h('div',{class:'kpdf-translation',id:'kpdfTranslation',hidden:!tr});
 if(!tr)return box;
 box.append(h('p',{class:'kpdf-section-title',text:tr.title}));
 if(tr.text)box.append(h('div',{class:'kpdf-text',id:'kpdfTranslated',dir:'auto',tabindex:'0',text:tr.text}),
  h('div',{class:'kpdf-row-btns'},h('button',{type:'button',class:'kpdf-btn',onclick:async()=>{if(await api.copyText(tr.text))toast(t('pdfCopied'))}},h('span',{html:icon('copy',18)}).firstChild,h('span',{text:t('pdfTextCopy')})),
   h('button',{type:'button',class:'kpdf-btn',onclick:async()=>{await exportText(async()=>api.saveText(tr.text,(S.name||'').replace(/\.pdf$/i,'')+'-'+tr.to))}},h('span',{html:icon('download',18)}).firstChild,h('span',{text:t('pdfTextExport')}))));
 else box.append(h('p',{class:'kpdf-note',text:tr.message}),tr.google?h('button',{type:'button',class:'kpdf-btn',onclick:()=>api.translateGoogle(tr.source)},h('span',{html:icon('open-external',18)}).firstChild,h('span',{text:t('translateOpenGoogle')})):null);
 return box;
}
// Lines of text pieces in reading order (the text panel and a copy from the page, batch 2 items 6 and 10; owner
// 2026-12-12 item 5). A line is [{item:{str,dir,width,height,transform:[,,,,x]},k}], k the piece's place in the file's
// (or the page's) order. The pieces are put left to right as they are seen on the page, given the levels of the
// Unicode bidirectional algorithm, and read back in logical order by reversing the runs (the visual→logical step):
// a file printed by Chromium (KINAN, Chrome, Edge) writes one glyph per piece, left to right, so an Arabic line
// with a code or an English word in it was read in the wrong direction («اهتطيرخو» for «وخريطتها»).
// The line's direction is the one most of its letters have (not the first letter in the file's order, which for a
// file written left to right is the line's last word); an English-only line set flush with the Arabic lines' right
// edge on an Arabic page is an English phrase in an Arabic paragraph (its full stop is drawn at its left).
const BIDI_R=/[\u0590-\u05ff\u0600-\u065f\u066a-\u06ef\u06fa-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const BIDI_L=/[A-Za-z\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff]/;
const BIDI_MARK=/^[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8\u06ea-\u06ed]+$/;
const BIDI_MIRROR={'(':')',')':'(','[':']',']':'[','{':'}','}':'{','<':'>','>':'<','«':'»','»':'«','‹':'›','›':'‹'};
function orderLines(lines){
 const countR=s=>(s.match(new RegExp(BIDI_R.source,'g'))||[]).length,countL=s=>(s.match(new RegExp(BIDI_L.source,'g'))||[]).length;
 const lineDir=entries=>{const s=entries.map(e=>e.item.str).join(''),r=countR(s),l=countL(s);return r>l?'rtl':l>r?'ltr':null};
 const dirs=lines.map(lineDir);const rtlLines=dirs.filter(d=>d==='rtl').length,ltrLines=dirs.filter(d=>d==='ltr').length;
 const ext=entries=>{let a=Infinity,b=-Infinity;for(const e of entries){const x=e.item.transform[4];a=Math.min(a,x);b=Math.max(b,x+(e.item.width||0))}return {a,b}};
 const exts=lines.map(ext);
 const rtlRight=Math.max(...exts.filter((_,n)=>dirs[n]==='rtl').map(x=>x.b),-Infinity),allLeft=Math.min(...exts.map(x=>x.a));
 return lines.map((entries,n)=>{
  let rtl=dirs[n]?dirs[n]==='rtl':rtlLines||ltrLines?rtlLines>ltrLines:entries.filter(e=>e.item.dir==='rtl').length>entries.length/2;
  if(!rtl&&dirs[n]==='ltr'&&rtlLines>ltrLines&&Math.abs(exts[n].b-rtlRight)<=3&&exts[n].a>allLeft+3)rtl=true;
  // pieces: a space drawn with no width (pdf.js adds one where the pen moved back) is dropped; the punctuation at
  // either end of an English piece is its own piece (it can belong to the Arabic around it).
  const marks=[],pieces=[];
  for(const e of entries){
   const it=e.item,str=it.str;
   if(!str||!str.trim()&&!(it.width>0.3))continue;
   if(BIDI_MARK.test(str)){marks.push(e);continue}
   const m=!BIDI_R.test(str)&&BIDI_L.test(str)?/^([^\p{L}\p{N}\s]*)([\s\S]*?)([^\p{L}\p{N}\s]*)$/u.exec(str):null;
   if(m&&(m[1]||m[3])){const per=(it.width||0)/Math.max(1,str.length),x=it.transform[4];let at=0;
    for(const part of [m[1],m[2],m[3]]){if(part)pieces.push({str:part,x:x+at*per,w:part.length*per,h:it.height,k:e.k,sub:at,e});at+=part.length}}
   else pieces.push({str,x:it.transform[4],w:it.width||0,h:it.height,k:e.k,sub:0,e});
  }
  const cls=s=>{const r=countR(s),l=countL(s);if(r||l)return r>=l?'R':'L';if(/[0-9]/.test(s))return 'EN';if(/[\u0660-\u0669\u06f0-\u06f9]/.test(s))return 'AN';return 'N'};
  const isAlef=s=>/^[\u0622\u0623\u0625\u0627]/.test(s),isLam=s=>/^\u0644/.test(s);
  // left to right as seen; at one point (a lam-alef ligature written as two glyphs) the alef is the left one
  pieces.sort((a,b)=>{const d=a.x-b.x;if(Math.abs(d)>0.5)return d;if(isAlef(a.str)&&isLam(b.str))return -1;if(isLam(a.str)&&isAlef(b.str))return 1;
   return cls(a.str)==='R'?(b.k-a.k)||(b.sub-a.sub):(a.k-b.k)||(a.sub-b.sub)});
  const c=pieces.map(p=>cls(p.str)),N=pieces.length,base=rtl?'R':'L';
  // the strong direction nearest a piece on each side (the line's own direction past its ends)
  const near=(i,step)=>{for(let j=i+step;j>=0&&j<N;j+=step)if(c[j]==='L'||c[j]==='R')return c[j];return base};
  // numbers: with English on either side they are part of it; otherwise they keep their own left-to-right order
  for(let i=0;i<N;i++)if((c[i]==='EN'||c[i]==='AN')&&(near(i,-1)==='L'||near(i,1)==='L')&&c[i]==='EN')c[i]='L';
  const num=i=>c[i]==='EN'||c[i]==='AN';
  // a separator between two numbers of one kind (15/15, 1,000) joins them
  for(let i=1;i<N-1;i++)if(c[i]==='N'&&/^[\/.,:\u066b\u066c-]$/.test(pieces[i].str.trim())&&num(i-1)&&c[i-1]===c[i+1])c[i]=c[i-1];
  const side=(i,step)=>{for(let j=i+step;j>=0&&j<N;j+=step){if(c[j]==='N')continue;if(num(j))return rtl?'R':(near(j,-1)==='R'||near(j,1)==='R'?'R':'L');return c[j]}return base};
  const level=c.map((k,i)=>{
   if(k==='R')return 1;if(k==='L')return rtl?2:0;
   if(k==='EN'||k==='AN')return rtl?2:(near(i,-1)==='R'||near(i,1)==='R'?2:0);
   const a=side(i,-1),b=side(i,1),d=a===b?a:base;return d==='R'?1:(rtl?2:0);
  });
  // visual → logical: from the highest level down to the lowest odd one, each run at that level or above is reversed
  const order=pieces.map((p,i)=>i);const top=Math.max(0,...level);
  for(let lv=top;lv>=1;lv--){for(let i=0;i<N;){if(level[order[i]]<lv){i++;continue}let j=i;while(j<N&&level[order[j]]>=lv)j++;order.splice(i,j-i,...order.slice(i,j).reverse());i=j}}
  const seq=order.map(i=>({...pieces[i],str:level[i]%2&&c[i]==='N'?pieces[i].str.replace(/[()[\]{}<>«»‹›]/g,ch=>BIDI_MIRROR[ch]):pieces[i].str}));
  // a mark (shadda, a vowel) is one piece of its own: it goes after its letter - the piece next to it in the file's
  // order on the side the file was written from (a file written left to right puts a mark before its letter)
  for(const m of marks){
   const byK=entries.filter(e=>e!==m&&!BIDI_MARK.test(e.item.str||'')&&(e.item.str||'').trim()).sort((a,b)=>a.k-b.k);
   const prev=byK.filter(e=>e.k<m.k).pop(),next=byK.find(e=>e.k>m.k);
   const lr=prev&&next?next.item.transform[4]>prev.item.transform[4]:!prev;
   const host=lr&&next?next:prev||next;
   const at=host?seq.findIndex(p=>p.k===host.k):-1;
   const piece={str:m.item.str,x:m.item.transform[4],w:0,h:m.item.height,k:m.k,sub:0,mark:true,e:m};
   if(at<0)seq.push(piece);else{let j=at+1;while(j<seq.length&&seq[j].k===host.k)j++;while(j<seq.length&&seq[j].mark)j++;seq.splice(j,0,piece)}
  }
  seq.rtl=rtl;return seq;
 });
}
function linesText(lines){
 return orderLines(lines).map(seq=>{
  let out='';let prev=null;
  for(const p of seq){
   if(prev&&!p.mark){const gap=Math.max(p.x,prev.x)-Math.min(p.x+p.w,prev.x+prev.w);if(gap>Math.max(1.5,(p.h||8)*0.18)&&!/\s$/.test(out)&&!/^\s/.test(p.str))out+=' '}
   out+=p.str;if(!p.mark)prev=p;
  }
  // a mark pdf.js put after a space goes back onto its letter
  out=out.normalize('NFKC').replace(/(\s+)([\u064b-\u065f\u0670]+)/g,'$2$1').replace(/[ \t]{2,}/g,' ').replace(/\s+$/,'');
  // a line whose first letter is of the other direction («Esc يخرج …») starts with an invisible direction mark, so
  // the panel (unicode-bidi: plaintext, each line in its own direction) and a paste elsewhere show it the right way
  const first=(out.match(new RegExp('['+BIDI_R.source.slice(1,-1)+']|'+BIDI_L.source))||[''])[0];
  if(first&&BIDI_R.test(first)!==seq.rtl)out=(seq.rtl?'\u200f':'\u200e')+out;
  return out;
 }).filter(Boolean).join('\n');
}
// A copy from the page (Ctrl+C, «Copy» in the menu) of text selected in the text layer: the selected pieces read as
// the text panel reads them - lines from the top, each in its own direction (batch 2 item 10). pdf.js puts the
// pieces in the file's order, which for Arabic and for a row of boxes and numbers is not the reading order.
function selectedPageText(){
 const sel=getSelection();if(!sel||sel.isCollapsed||!sel.rangeCount)return '';
 const r=sel.getRangeAt(0);const inLayer=n=>(n.nodeType===1?n:n.parentElement)?.closest?.('.textLayer');
 if(!inLayer(r.startContainer)&&!inLayer(r.endContainer))return '';
 const out=[];
 for(const layer of document.querySelectorAll('.kpdf-sheet .textLayer')){
  if(!sel.containsNode(layer,true))continue;
  const pieces=[];let k=0;
  for(const span of layer.querySelectorAll('span')){
   const tn=span.firstChild;if(span.children.length||!tn||tn.nodeType!==3||!sel.containsNode(tn,true))continue;
   let str=tn.data;if(tn===r.startContainer&&tn===r.endContainer)str=str.slice(r.startOffset,r.endOffset);else if(tn===r.startContainer)str=str.slice(r.startOffset);else if(tn===r.endContainer)str=str.slice(0,r.endOffset);
   // a space the file draws with no width (fitTextLayer: where the file's pen moved back) is not a space
   const b=span.getBoundingClientRect();if(!str||!str.trim()&&b.width<0.5)continue;
   pieces.push({item:{str,dir:'',width:b.width,height:b.height,transform:[0,0,0,0,b.left,0]},cy:b.top+b.height/2,k:k++});
  }
  pieces.sort((p,q)=>p.cy-q.cy||p.k-q.k);
  const lines=[];for(const p of pieces){const last=lines[lines.length-1];if(last&&Math.abs(p.cy-last.cy)<=Math.max(2,p.item.height*.5))last.list.push(p);else lines.push({cy:p.cy,list:[p]})}
  const text=linesText(lines.map(l=>l.list));if(text)out.push(text);
 }
 return out.join('\n');
}
// The editor's page cannot write the clipboard itself (a sandboxed view): the text goes through the editor's own copy.
document.addEventListener('copy',e=>{const text=selectedPageText();if(!text)return;e.preventDefault();e.clipboardData.setData('text/plain',text);void api.copyText(text)});
// Each piece of the text layer as wide as its glyphs on the page (owner 2026-12-12 batch B item 6). pdf.js stretches a
// piece of two or more letters to the file's width, but leaves a piece of one letter at the width this computer's
// font gives it; a file printed by Chromium has one piece per Arabic glyph, so the selection's boxes overlapped or
// left gaps and missed the glyphs under them. A piece the file draws with no width (a mark, a space where the pen
// moved back) gets none.
function fitTextLayer(layer,content,s){
 const items=(content.items||[]).filter(it=>typeof it.str==='string'&&it.str!=='');
 const spans=[...layer.querySelectorAll('span')].filter(x=>!x.classList.contains('markedContent'));
 if(spans.length!==items.length)return;
 const widths=spans.map(x=>x.offsetWidth);
 spans.forEach((x,n)=>{const it=items[n];if(it.str.length!==1||!widths[n])return;const want=Math.max(0,Number(it.width)||0)*s;x.style.setProperty('--scale-x',String(want>0?want/widths[n]:0.0001))});
}
// The page's text layer in reading order (owner 2026-12-12 batch B item 6). pdf.js puts a piece of text in the layer
// for each piece of the file, in the file's order; a file printed by Chromium writes Arabic one glyph at a time from
// left to right, so a drag from a word in an Arabic line selected the part of the line on the wrong side of the
// pointer (and of the next lines the left part instead of the start). The pieces are put in the order the text panel
// reads them (orderLines: each line in its direction, English and numbers in it left to right), line after line.
function orderTextLayer(layer,rotation){
 const lr=layer.getBoundingClientRect();if(!lr.width||!lr.height)return;
 const spans=[...layer.querySelectorAll('span')].filter(s=>!s.classList.contains('markedContent')&&!s.children.length&&s.firstChild?.nodeType===3);
 if(spans.length<2)return;
 const rot=((rotation%360)+360)%360,W=rot%180?lr.height:lr.width;
 // a box on the page as its text runs (left to right, top to bottom) whatever the page's turn
 const frame=b=>{const l=b.left-lr.left,t=b.top-lr.top,r=b.right-lr.left,bt=b.bottom-lr.top;
  if(rot===90)return {x:t,w:bt-t,y:lr.width-r,h:r-l};if(rot===180)return {x:lr.width-r,w:r-l,y:lr.height-bt,h:bt-t};if(rot===270)return {x:lr.height-bt,w:bt-t,y:l,h:r-l};return {x:l,w:r-l,y:t,h:bt-t}};
 const pieces=[];let k=0;
 for(const span of spans){
  const f=frame(span.getBoundingClientRect());
  // a space the file draws with no width (fitTextLayer) is no space on the page
  const zero=!span.textContent.trim()&&f.w<0.5;
  if(span.style.getPropertyValue('--rotate')&&span.style.getPropertyValue('--rotate')!=='0deg')return; // turned text: left as the file has it
  pieces.push({item:{str:span.textContent,dir:'',width:zero?0:f.w,height:f.h,transform:[0,0,0,0,f.x,0]},cy:f.y+f.h/2,k:k++,span});
 }
 if(!W)return;
 const sorted=pieces.slice().sort((p,q)=>p.cy-q.cy||p.k-q.k);
 const lines=[];for(const p of sorted){const last=lines[lines.length-1];if(last&&Math.abs(p.cy-last.cy)<=Math.max(2,p.item.height*.5))last.list.push(p);else lines.push({cy:p.cy,list:[p]})}
 const ordered=orderLines(lines.map(l=>l.list));
 const frag=document.createDocumentFragment(),placed=new Set();
 ordered.forEach((seq,n)=>{
  for(const p of seq){const s=p.e.span;if(placed.has(s))continue;placed.add(s);frag.append(s)}
  for(const p of lines[n].list)if(!placed.has(p.span)){placed.add(p.span);frag.append(p.span)} // dropped (no width): kept, after the line
  if(n<ordered.length-1)frag.append(h('br',{role:'presentation'}));
 });
 for(const br of layer.querySelectorAll('br'))br.remove();
 for(const mc of layer.querySelectorAll('.markedContent'))if(!mc.querySelector('span:not(.markedContent)'))mc.remove();
 layer.prepend(frag);
}
// A drag that leaves the text for an empty part of the page (between lines, past a line's end, below the last line)
// keeps its end where the pointer last was over the text, as pdf.js's own viewer does: the layer's «end of content»
// box covers the page while selecting and sits next to the last piece the pointer went over (after it when the drag
// goes forward, before it when it goes back), so the empty page hits it there. It follows the pointer itself, not
// the selection's events (they come later and would put it back where the pointer was a moment before).
let selectingLayer=null;
function textLayerEnd(layer){let end=layer.querySelector(':scope > .endOfContent');if(!end){end=h('div',{class:'endOfContent'});layer.append(end)}return end}
function resetTextLayerEnd(layer){const end=textLayerEnd(layer);end.style.userSelect='';layer.append(end);layer.classList.remove('selecting')}
document.addEventListener('pointerdown',e=>{const layer=e.target.closest?.('.kpdf-sheet .textLayer');if(layer&&e.button===0){selectingLayer=layer;layer.classList.add('selecting');textLayerEnd(layer)}},true);
addEventListener('pointerup',()=>{if(selectingLayer)resetTextLayerEnd(selectingLayer);selectingLayer=null},true);
document.addEventListener('pointermove',e=>{
 const layer=selectingLayer;if(!layer||!(e.buttons&1))return;
 const span=e.target;if(!span||span.parentElement!==layer||span.tagName!=='SPAN')return;
 const sel=getSelection(),end=textLayerEnd(layer);end.style.userSelect='text';
 const back=sel.anchorNode&&layer.contains(sel.anchorNode)&&!!(span.compareDocumentPosition(sel.anchorNode)&Node.DOCUMENT_POSITION_FOLLOWING);
 if(back){if(span.previousSibling!==end)layer.insertBefore(end,span)}else if(span.nextSibling!==end)layer.insertBefore(end,span.nextSibling);
},true);
// One page's text in reading order: pdf.js items grouped into lines; an Arabic line reads its runs from the right.
async function pageText(index){
 const entry=S.pages[index];if(!entry||entry.src==null)return {text:'',images:false};
 if(S.textCache.has(entry.src))return S.textCache.get(entry.src);
 const page=await S.pdf.getPage(entry.src+1);
 const content=await page.getTextContent();
 const lines=[];let line=[];
 const flush=()=>{if(line.length)lines.push(line);line=[]};
 // A line ends where pdf.js says (hasEOL) unless the next item is drawn over the same spot of the same baseline: a
 // ligature or a mark this editor writes as glyphs at one point (batch 2 item 6, «لا» came out as two lines).
 let lastY=null,eol=null,k=0;
 for(const item of content.items){
  if(typeof item.str!=='string')continue;
  const y=Math.round(item.transform?.[5]??0),x=item.transform?.[4]??0;
  if(lastY!=null&&Math.abs(y-lastY)>Math.max(2,(item.height||8)*0.5))flush();
  else if(eol&&!(Math.abs(y-lastY)<=1&&x>=eol.x-1&&x<=eol.x+eol.w+1))flush();
  eol=null;
  if(item.str)line.push({item,k:k++});lastY=y;
  if(item.hasEOL)eol={x,w:item.width||0};
 }
 flush();
 let text=linesText(lines);
 let images=false;
 if(!text.trim()){try{const ops=await page.getOperatorList();images=ops.fnArray.some(fn=>fn===pdfjs.OPS.paintImageXObject||fn===pdfjs.OPS.paintInlineImageXObject||fn===pdfjs.OPS.paintJpegXObject)}catch{}}
 // a scanned page read with «Extract text»: its lines, already in reading order
 if(!text.trim()&&S.ocr.has(entry.src))text=S.ocr.get(entry.src).lines.map(l=>l.text).join('\n');
 const result={text,images};S.textCache.set(entry.src,result);return result;
}
async function panelText(){
 const indexes=S.textScope==='all'?S.pages.map((_,i)=>i):[S.current];
 const parts=[];const scanned=[];
 for(const i of indexes){
  const r=await pageText(i);
  if(r.images&&!r.text.trim())scanned.push(i+1);
  // The page's own text, then its text boxes and date stamps top to bottom (they are items, not yet page text, in a
  // file reopened with its items).
  const own=S.pages[i].items.filter(x=>(x.type==='text'||x.type==='stamp')&&String(x.text||'').trim()).sort((a,b)=>a.y-b.y||a.x-b.x).map(x=>String(x.text).trim()).join('\n');
  const body=[r.text||'',own].filter(Boolean).join('\n');
  if(S.textScope==='all')parts.push(t('pdfTextPageMark',{'الرقم':i+1,n:i+1})+'\n'+body);else parts.push(body);
 }
 S.scanned=scanned.map(n=>n-1);
 const note=$('#kpdfScanNote');
 if(note){note.hidden=!scanned.length;const s=$('#kpdfScanText');if(s)s.textContent=t('pdfTextScanned',{'الرقم':scanned.join('، '),n:scanned.join(', ')})}
 return parts.join('\n\n');
}
function pagesPanel(body){
 const count=S.selPages.size||1;
 body.append(h('div',{class:'kpdf-panel-head kpdf-pages-actions'},
  h('span',{class:'kpdf-sel-count',id:'kpdfSelCount',text:t('pdfPagesSelected',{'العدد':count,'الكل':S.pages.length,n:count,total:S.pages.length})}),
  h('span',{class:'kpdf-pages-tools'},ib('rotate-page',t('pdfPageRotate'),rotatePages,{act:'rotate',disabled:S.readOnly}),pageInsertButton(),
   ib('page-extract',t('pdfPageExtract'),extractPages,{act:'extract',disabled:S.locked}),
   h('button',{type:'button',class:'kpdf-del','data-act':'delete-pages','aria-label':t('pdfPageDeleteTip'),title:t('pdfPageDeleteTip'),disabled:S.readOnly||targetPages().length>=S.pages.length,onclick:deletePages},
    h('span',{html:icon('trash',18)}).firstChild,h('span',{text:t('pdfPageDelete')})))));
 // PDF24's thumbnails (Sami 2026-12-13): one column of page cards, a «+» spot before, between and after them.
 const list=h('ol',{class:'kpdf-thumbs',id:'kpdfThumbs'});
 list.append(thumbGap(0));
 S.pages.forEach((entry,i)=>list.append(thumb(entry,i),thumbGap(i+1)));
 body.append(h('p',{class:'kpdf-muted kpdf-thumbs-hint',text:t('pdfThumbsHint')}),list);
 thumbObserver?.disconnect();
 thumbObserver=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){thumbObserver.unobserve(e.target);void drawThumb(e.target)}},{root:list,rootMargin:'200px'});
 for(const li of list.querySelectorAll('.kpdf-thumb'))thumbObserver.observe(li);
}
// A «+» spot: its buttons show while the pointer is over it (or a key has focus in it): a PDF or pictures, a blank
// page, a scan, each inserted at this place.
const tipIb=(name,label,onclick,act,extra={})=>h('button',{type:'button',class:'k-ib'+(extra.cls?' '+extra.cls:''),'data-act':act,'aria-label':label,title:label,'data-k-tip':label,disabled:extra.disabled,
 onclick:e=>{e.stopPropagation();onclick(e)},onpointerdown:e=>e.stopPropagation()},h('span',{html:icon(name,extra.size||16)}).firstChild);
function thumbGap(at){
 return h('li',{class:'kpdf-thumb-gap','data-insert':at},
  tipIb('plus',t('pdfGapFiles'),()=>void insertFilesAt(at),'gap-files',{disabled:S.readOnly}),
  tipIb('page-add',t('pdfGapBlank'),()=>insertBlankAt(at),'gap-blank',{disabled:S.readOnly}),
  tipIb('scanner',t('pdfGapScan'),()=>void openScan({at}),'gap-scan',{disabled:S.readOnly}));
}
function thumb(entry,i){
 const sel=S.selPages.has(i);
 const li=h('li',{class:'kpdf-thumb'+(sel?' is-selected':'')+(i===S.current?' is-current':''),'data-index':i,draggable:'false','aria-selected':String(sel),
  onclick:e=>{if(li.dataset.dragged){delete li.dataset.dragged;return}
   if(e.ctrlKey||e.metaKey){sel?S.selPages.delete(i):S.selPages.add(i)}else if(e.shiftKey&&S.selPages.size){const a=Math.min(i,...S.selPages),b=Math.max(i,...S.selPages);for(let k=a;k<=b;k++)S.selPages.add(k)}else{S.selPages=new Set([i])}
   S.current=i;scrollToPage(i);fillPanel()},
  onpointerdown:e=>{if(e.button===0&&!S.readOnly)thumbDrag(e,li,i)},
  ondragover:e=>{if(e.dataTransfer.types.includes('text/x-kpdf-page')){e.preventDefault();for(const x of document.querySelectorAll('.drop-before'))x.classList.remove('drop-before');li.classList.add('drop-before')}},
  ondrop:e=>{if(!e.dataTransfer.types.includes('text/x-kpdf-page'))return;e.preventDefault();const raw=e.dataTransfer.getData('text/x-kpdf-page'),from=raw===''?NaN:Number(raw);if(Number.isInteger(from))movePage(from,i)}},
  // the card's own tools (PDF24): its number, rotate left, rotate right, and delete at the foot
  h('span',{class:'kpdf-thumb-side'},h('span',{class:'kpdf-thumb-n',text:String(i+1)}),
   tipIb('rotate-left',t('pdfThumbRotateLeft'),()=>rotatePage(i,270),'page-rotate-left',{disabled:S.readOnly}),
   tipIb('rotate-right',t('pdfThumbRotateRight'),()=>rotatePage(i,90),'page-rotate-right',{disabled:S.readOnly}),
   h('span',{class:'kpdf-thumb-gapfill'}),
   tipIb('trash',t('pdfThumbDelete'),()=>deletePage(i),'page-delete',{cls:'is-danger',disabled:S.readOnly||S.pages.length<2})),
  h('span',{class:'kpdf-thumb-paper'},entry.src==null?h('span',{class:'kpdf-thumb-blank'}):h('canvas',{width:1,height:1}),sel?h('span',{class:'kpdf-thumb-check',html:icon('check',14)}):null),
  h('span',{class:'kpdf-thumb-label',text:t('pdfPageN',{'الرقم':i+1,n:i+1})}));
 return li;
}
// Dragging a card with the mouse (pointer events, so the page under it follows the pointer): past 5px the card is
// lifted, a line shows where it lands, and letting go moves the page there (one undo step).
function thumbDrag(e,li,from){
 const list=li.parentElement,x0=e.clientX,y0=e.clientY;let on=false,to=from;
 const mark=()=>{for(const x of list.querySelectorAll('.drop-before,.drop-after'))x.classList.remove('drop-before','drop-after');
  const cards=[...list.querySelectorAll('.kpdf-thumb')];if(to>=cards.length)cards.at(-1)?.classList.add('drop-after');else cards[to]?.classList.add('drop-before')};
 const move=ev=>{
  if(!on){if(Math.hypot(ev.clientX-x0,ev.clientY-y0)<5)return;on=true;li.classList.add('is-dragging');try{li.setPointerCapture(e.pointerId)}catch{}}
  const cards=[...list.querySelectorAll('.kpdf-thumb')];to=cards.length;
  for(const [k,c] of cards.entries()){const r=c.getBoundingClientRect();if(ev.clientY<r.top+r.height/2){to=k;break}}
  const lr=list.getBoundingClientRect();if(ev.clientY<lr.top+24)list.scrollTop-=12;else if(ev.clientY>lr.bottom-24)list.scrollTop+=12;
  mark();
 };
 const up=()=>{removeEventListener('pointermove',move,true);removeEventListener('pointerup',up,true);removeEventListener('pointercancel',up,true);
  if(!on)return;li.dataset.dragged='1';setTimeout(()=>{delete li.dataset.dragged},0);li.classList.remove('is-dragging');
  for(const x of list.querySelectorAll('.drop-before,.drop-after'))x.classList.remove('drop-before','drop-after');
  if(to!==from&&to!==from+1)movePage(from,to);
 };
 addEventListener('pointermove',move,true);addEventListener('pointerup',up,true);addEventListener('pointercancel',up,true);
}
async function drawThumb(li){
 const i=Number(li.dataset.index),entry=S.pages[i];if(!entry||entry.src==null)return;
 const canvas=li.querySelector('canvas');if(!canvas)return;
 try{
  const page=await S.pdf.getPage(entry.src+1);
  const base=page.getViewport({scale:1,rotation:(page.rotate+entry.rot)%360});
  if(!li.isConnected||entry!==S.pages[i])return;
  const scale=Math.min(104/base.width,140/base.height)*(devicePixelRatio||1);
  const vp=page.getViewport({scale,rotation:(page.rotate+entry.rot)%360});
  canvas.width=Math.round(vp.width);canvas.height=Math.round(vp.height);
  canvas.style.width=Math.round(vp.width/(devicePixelRatio||1))+'px';canvas.style.height=Math.round(vp.height/(devicePixelRatio||1))+'px';
  await page.render({canvasContext:canvas.getContext('2d'),viewport:vp,annotationMode:pdfjs.AnnotationMode.ENABLE}).promise;
  page.cleanup?.();
 }catch{}
}

// ---------------------------------------------------------------------------------------------- pages
function paper(){
 const main=h('div',{class:'kpdf-main tool-'+S.tool,id:'kpdfMain',tabindex:'-1'});
 const pages=h('div',{class:'kpdf-pages',id:'kpdfPages'});
 main.append(pages);
 main.addEventListener('wheel',e=>{if(e.ctrlKey){e.preventDefault();wheelZoomStep(e)}else if(e.altKey){const it=selectedItem();if(it&&it.type==='text'&&!S.readOnly){e.preventDefault();bumpTextSize(e.deltaY<0?1:-1)}}},{passive:false});
 main.addEventListener('scroll',()=>{trackCurrent();placeFormatBar()},{passive:true});
 main.addEventListener('pointerdown',panStart);
 // The grey around the pages: the same as empty paper (typing ends, the selection goes).
 // (On the paper, in Select, the press may land on the page's text layer, which keeps its text selection.)
 main.addEventListener('pointerdown',e=>{if(e.button!==0||e.kpdfDone||e.target.closest('.kpdf-item,.kpdf-field'))return;if(e.target.closest('.kpdf-sheet')&&S.tool!=='select')return;if(S.editing){commitText();if(S.tool==='text')setTool('select')}else if(S.sel)deselect()});
 return main;
}
const scaleOf=()=>S.zoom*PT;
const paintedPages=new WeakMap();
function layoutPages(){
 const box=$('#kpdfPages');if(!box)return;
 syncCreated();
 const typing=keepTyping();
 // Each page keeps its last drawing, stretched to the new size, until it is drawn again at the new zoom (drawPage puts
 // the new one in its place): zooming never flashes white pages.
 const drawn=new Map();
 for(const canvas of box.querySelectorAll('.kpdf-sheet>canvas.kpdf-canvas')){
  const paint=paintedPages.get(canvas);
  if(paint&&paint.pdf===S.pdf&&paint.entry.src===paint.src&&paint.entry.rot===paint.rot)drawn.set(paint.entry,canvas);
 }
 for(const ticket of S.rendered.values())ticket.task?.cancel();
 box.replaceChildren();S.rendered.clear();
 observer?.disconnect();
 observer=new IntersectionObserver(es=>{
  for(const {target,isIntersecting} of es){
   if(!target.isConnected)continue;
   const i=Number(target.dataset.index);
   if(isIntersecting){void drawPage(i);continue}
   // Release off-screen pixel buffers while retaining edits, form controls and page geometry.
   S.rendered.get(i)?.task?.cancel();S.rendered.delete(i);
   const canvas=target.querySelector('canvas.kpdf-canvas');
   if(canvas){canvas.width=canvas.height=0;canvas.remove()}
   target.querySelector('.textLayer')?.remove();
  }
 },{root:$('#kpdfMain'),rootMargin:'600px 0px'});
 S.pages.forEach((entry,i)=>{
  const s=scaleOf(),d=displaySize(entry);
  const sheet=h('div',{class:'kpdf-sheet'+(i===S.current?' is-current':''),'data-index':i,style:{width:Math.round(d.w*s)+'px',height:Math.round(d.h*s)+'px'}});
  const layer=h('div',{class:'kpdf-layer','data-index':i});
  placeLayer(layer,entry);
  layer.addEventListener('pointerdown',e=>layerDown(e,i));
  const old=entry.src==null?null:drawn.get(entry);if(old)sheet.append(old);
  sheet.append(layer);box.append(sheet);
  drawItems(i);drawFields(i);
  observer.observe(sheet);
 });
 typing?.();
}
// The pages are built again on every zoom (owner 2026-12-11: Ctrl+= / Ctrl+- / Ctrl+0 / Ctrl + wheel while typing closed
// the text box): the open text box is the same element, moved into its page's new layer, placed and sized for the new
// zoom, focused again with its caret or selection as it was; a form's text field being typed in keeps its value (handed
// over as on leaving it), the focus and the caret in its new element. Returns what puts it back, or null.
function keepTyping(){
 const sel=getSelection(),ed=S.editing;
 if(ed&&ed.el){
  const el=ed.el,mark=sel.rangeCount&&el.contains(sel.anchorNode)&&el.contains(sel.focusNode)?[sel.anchorNode,sel.anchorOffset,sel.focusNode,sel.focusOffset]:null;
  return ()=>{
   const layer=document.querySelector('.kpdf-layer[data-index="'+ed.page+'"]');
   if(S.editing!==ed||!layer){if(S.editing===ed)commitText();return}
   const item=ed.item,s=scaleOf();
   el.style.left=item.x*s+'px';el.style.top=item.y*s+'px';el.style.fontSize=item.size*s+'px';el.style.setProperty('--s',item.size*s+'px');if(item.w)el.style.minWidth=item.w*s+'px';
   layer.append(el);el.focus({preventScroll:true});
   try{if(mark&&el.contains(mark[0])&&el.contains(mark[2]))sel.setBaseAndExtent(...mark);else{const r=document.createRange();r.selectNodeContents(el);r.collapse(false);sel.removeAllRanges();sel.addRange(r)}}catch{}
  };
 }
 const a=document.activeElement;
 if(!a||!a.classList?.contains('kpdf-field')||!a.closest('#kpdfPages'))return null;
 const page=a.closest('.kpdf-layer')?.dataset.index,name=a.dataset.field,exp=a.dataset.export;
 const text=a.tagName==='TEXTAREA'||a.type==='text',range=text?[a.selectionStart,a.selectionEnd,a.selectionDirection]:null,scroll=[a.scrollLeft,a.scrollTop];
 if((a.tagName==='SELECT'||text)&&a.value!==String(S.values[name]??''))a.dispatchEvent(new Event('change'));
 return ()=>{
  const n=[...document.querySelectorAll('.kpdf-layer[data-index="'+page+'"] .kpdf-field')].find(x=>x.dataset.field===name&&x.dataset.export===exp);if(!n)return;
  n.focus({preventScroll:true});if(range)try{n.setSelectionRange(...range)}catch{}
  [n.scrollLeft,n.scrollTop]=scroll;
 };
}
function placeLayer(layer,entry){
 const s=scaleOf(),W=entry.w*s,H=entry.h*s;
 layer.style.width=W+'px';layer.style.height=H+'px';
 const r=entry.rot%360;
 layer.style.transform=r===90?`translate(${H}px,0) rotate(90deg)`:r===180?`translate(${W}px,${H}px) rotate(180deg)`:r===270?`translate(0,${W}px) rotate(270deg)`:'';
}
async function drawPage(i){
 const entry=S.pages[i],sheet=document.querySelector('.kpdf-sheet[data-index="'+i+'"]');
 if(!entry||!sheet||entry.src==null)return;
 const key=S.zoom+':'+entry.rot;
 if(S.rendered.get(i)?.key===key)return;
 const pdf=S.pdf,ticket={key};
 S.rendered.set(i,ticket);
 const valid=()=>sheet.isConnected&&S.pdf===pdf&&S.pages[i]===entry&&S.rendered.get(i)===ticket;
 let page,canvas,rotation;
 const s=scaleOf();
 try{
  page=await pdf.getPage(entry.src+1);
  if(!valid())return;
  rotation=(page.rotate+entry.rot)%360;
  const base=page.getViewport({scale:1,rotation});
  const scale=Math.min(s*(devicePixelRatio||1),Math.sqrt(12000000/(base.width*base.height)),8192/Math.max(base.width,base.height));
  const vp=page.getViewport({scale,rotation});
  canvas=h('canvas',{class:'kpdf-canvas','data-rot':String(entry.rot),width:Math.max(1,Math.round(vp.width)),height:Math.max(1,Math.round(vp.height))});
  ticket.task=page.render({canvasContext:canvas.getContext('2d'),viewport:vp,annotationMode:pdfjs.AnnotationMode.ENABLE_FORMS});
  await ticket.task.promise;
 }catch{
  if(S.rendered.get(i)===ticket)S.rendered.delete(i);
  if(canvas)canvas.width=canvas.height=0;
  return;
 }finally{ticket.task=null;page?.cleanup?.()}
 if(!valid()){canvas.width=canvas.height=0;return}
 sheet.querySelector('canvas.kpdf-canvas')?.remove();sheet.querySelector('.textLayer')?.remove();
 paintedPages.set(canvas,{pdf,entry,src:entry.src,rot:entry.rot});
 sheet.prepend(canvas);
 // The text layer: selection (to copy or translate) and find, exactly over the drawn letters.
 const tvp=page.getViewport({scale:s,rotation});
 const layer=h('div',{class:'textLayer'});
 layer.style.setProperty('--total-scale-factor',String(s));layer.style.setProperty('--scale-factor',String(s));
 canvas.after(layer);
 try{const content=await page.getTextContent();if(!valid())return;const tl=new pdfjs.TextLayer({textContentSource:content,container:layer,viewport:tvp});await tl.render();if(!valid())return;fitTextLayer(layer,content,s);orderTextLayer(layer,rotation);textLayerEnd(layer);markFind(i)}catch{}
 if(valid()){drawOcr(i);drawSpots(i)}
}
// «Extract text» on a scanned page (batch 2 item 10): the page is drawn as a picture (as the file shows it, before this
// editor's own turning) and read by the computer's OCR (Windows only, offline; api.ocrPage). Its lines become the
// page's text (text panel, find, translate) and a text layer over the page, so they can be selected and copied.
async function readScanned(button){
 const list=S.scanned.filter(i=>S.pages[i]?.src!=null&&!S.ocr.has(S.pages[i].src));if(!list.length)return;
 const label=button?.querySelector('span:last-child'),was=label?.textContent;
 if(button){button.disabled=true;if(label)label.textContent=t('pdfTextOcrBusy')}
 let read=0,error='';
 try{
  for(const i of list){
   const entry=S.pages[i],page=await S.pdf.getPage(entry.src+1),one=page.getViewport({scale:1});
   const vp=page.getViewport({scale:Math.min(3,2200/Math.max(one.width,one.height))});
   const canvas=h('canvas',{width:Math.round(vp.width),height:Math.round(vp.height)}),ctx=canvas.getContext('2d');
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   await page.render({canvasContext:ctx,viewport:vp}).promise;
   const blob=await new Promise(res=>canvas.toBlob(res,'image/png'));
   const r=await api.ocrPage(new Uint8Array(await blob.arrayBuffer()));
   if(!r?.ok){error||=r?.error||'failed';continue}
   S.ocr.set(entry.src,{width:r.width,height:r.height,lines:r.lines});S.textCache.delete(entry.src);read++;
   for(let k=0;k<S.pages.length;k++)if(S.pages[k].src===entry.src)drawOcr(k);
  }
 }catch{error||='failed'}
 if(button?.isConnected){button.disabled=false;if(label)label.textContent=was}
 if(error)toast(t(error==='empty'?'pdfTextOcrEmpty':'pdfTextOcrFailed'));
 if(read)fillPanel();
}
// «Detect fields» (batch 2 item 5): a PDF with no form fields but printed boxes (☐ □) and lines (____) to fill by hand.
// They are found in the page's text (pdf.js gives a piece of text, not each letter, so a box inside a piece is placed
// by its share of the piece, from the right in a right-to-left piece) and marked on the page; a press on a box puts a
// tick there, on a line a text box on it. Boxes and lines DRAWN on the page (a stroked square, a thin bar, a stroked
// rule: how Chromium, Word and most form makers write them) are found in its drawing operations by pdf-fields.js
// (owner 2026-12-11 item 1); a line with text right on it (a heading's rule) and a real form field are left alone.
async function detectFields(){
 if(S.readOnly)return;
 S.spots.clear();let n=0;
 for(let i=0;i<S.pages.length;i++){
  const entry=S.pages[i];if(entry.src==null)continue;
  let content,vp;try{const page=await S.pdf.getPage(entry.src+1);vp=page.getViewport({scale:1});content=await page.getTextContent()}catch{continue}
  const list=[];
  for(const it of content.items){
   const str=it.str;if(typeof str!=='string'||!/[\u2610\u25a1]|_{4,}/.test(str))continue;
   const tr=it.transform||[],x0=tr[4]||0,y0=tr[5]||0,size=Math.hypot(tr[2]||0,tr[3]||0)||it.height||10,w=it.width||0,len=str.length,rtl=it.dir==='rtl';
   const re=/[\u2610\u25a1]|_{4,}/g;let m;
   while((m=re.exec(str))){
    let f0=m.index/len,f1=(m.index+m[0].length)/len;if(rtl)[f0,f1]=[1-f1,1-f0];
    const a=vp.convertToViewportPoint(x0+w*f0,y0),b=vp.convertToViewportPoint(x0+w*f1,y0+size);
    const x=Math.min(a[0],b[0]),y=Math.min(a[1],b[1]),W=Math.abs(b[0]-a[0]),H=Math.abs(b[1]-a[1]);
    if(m[0].startsWith('_'))list.push({kind:'line',x,y,w:W,h:H,size});
    else{const side=Math.min(W,H)*.9;list.push({kind:'check',x:x+W/2-side/2,y:a[1]-H*.38-side/2,w:side,h:side,size})}
   }
  }
  try{
   const page=await S.pdf.getPage(entry.src+1),ops=await page.getOperatorList();
   const texts=[];
   for(const it of content.items){
    if(typeof it.str!=='string'||!it.str.trim())continue;
    const tr=it.transform||[],x0=tr[4]||0,y0=tr[5]||0,size=Math.hypot(tr[2]||0,tr[3]||0)||it.height||10;
    const a=vp.convertToViewportPoint(x0,y0),b=vp.convertToViewportPoint(x0+(it.width||0),y0+size);
    texts.push({x:Math.min(a[0],b[0]),y:Math.min(a[1],b[1]),w:Math.abs(b[0]-a[0]),h:Math.abs(b[1]-a[1]),baseline:a[1],size});
   }
   let fields=[];try{fields=(await page.getAnnotations()).filter(x=>x.subtype==='Widget'&&Array.isArray(x.rect)).map(x=>{const r=vp.convertToViewportRectangle(x.rect);return {x:Math.min(r[0],r[2]),y:Math.min(r[1],r[3]),w:Math.abs(r[2]-r[0]),h:Math.abs(r[3]-r[1])}})}catch{}
   const F=window.KPDF_FIELDS,drawn=F?F.findDrawnFields(F.drawnShapes(ops,pdfjs.OPS,(x,y)=>vp.convertToViewportPoint(x,y)),{texts,fields}):[];
   const same=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))>.3*Math.min(a.w*a.h,b.w*b.h);
   for(const spot of drawn)if(!list.some(s=>same(s,spot)))list.push(spot);
  }catch{}
  if(list.length){spotLabels(list,content.items,vp);S.spots.set(i,list);n+=list.length}
  drawSpots(i);
 }
 if(S.panel==='fields')fillPanel();
 toast(n?t('pdfFieldsDetected',{'العدد':n,n}):t('pdfFieldsDetectNone'));
}
// The words that name a place to fill: the words on its row next to it, up to the first wide gap («الاسم:» before a
// line, the item after a box), read in order as the text panel reads them (a file printed by Chromium writes Arabic
// one glyph at a time). They become the real field's name as other readers show it (/TU), and a line named as a date
// («التاريخ», "Date") becomes a date field.
function spotLabels(list,items,vp){
 const words=[];let k=0;
 for(const it of items){
  const str=String(it.str||'').replace(/[\u2610\u25a1]|_{2,}/g,' ');if(!str.trim()){if(str)k++;continue}
  const tr=it.transform||[],x0=tr[4]||0,y0=tr[5]||0,size=Math.hypot(tr[2]||0,tr[3]||0)||it.height||10;
  const a=vp.convertToViewportPoint(x0,y0),b=vp.convertToViewportPoint(x0+(it.width||0),y0+size);
  const x=Math.min(a[0],b[0]),y=Math.min(a[1],b[1]),w=Math.abs(b[0]-a[0]),hh=Math.abs(b[1]-a[1]);
  words.push({str,x,y,w,h:hh,k:k++,item:{str,dir:'',width:w,height:hh,transform:[0,0,0,0,x,0]}});
 }
 for(const spot of list){
  const cy=spot.kind==='line'?spot.y+spot.h*.7:spot.y+spot.h/2,reach=Math.max(spot.kind==='line'?spot.h:spot.h*1.2,8);
  const row=words.filter(w=>Math.abs(w.y+w.h/2-cy)<=reach&&(w.x>=spot.x+spot.w-1||w.x+w.w<=spot.x+1));
  const gapTo=w=>w.x>=spot.x+spot.w-1?w.x-(spot.x+spot.w):spot.x-(w.x+w.w);
  const near=row.slice().sort((p,q)=>gapTo(p)-gapTo(q))[0];
  spot.label='';
  if(near&&gapTo(near)<120){
   const after=near.x>=spot.x+spot.w-1,side=row.filter(w=>(w.x>=spot.x+spot.w-1)===after).sort((p,q)=>gapTo(p)-gapTo(q));
   const run=[near];let edge=after?near.x+near.w:near.x;
   for(const w of side){if(w===near)continue;const gap=after?w.x-edge:edge-(w.x+w.w);if(gap>Math.max(12,w.h*1.2))break;run.push(w);edge=after?Math.max(edge,w.x+w.w):Math.min(edge,w.x)}
   spot.label=linesText([run.sort((p,q)=>p.k-q.k).map(w=>({item:w.item,k:w.k}))]).replace(/[\u200e\u200f]/g,'').replace(/[:：]\s*$/,'').trim().slice(0,80);
  }
  if(spot.kind==='line'&&/\u062a\u0627\u0631[\u064a\u06cc]\u062e|\bdate\b|\bdob\b/i.test(spot.label))spot.date=true;
 }
}
// «Convert to real fields» (owner 2026-12-12): every place «Detect fields» marked becomes a real form field of the
// file, kept on its page (pages[i].fields, so undo, page moves and deletes carry it): a text field on a line, a check
// box on a box, a date field on a line named as a date. They are filled here like the file's own fields and saved as
// AcroForm fields (pdf-compose.js createFields) that other readers (Acrobat, Chrome, Edge) show and fill too.
function convertSpots(){
 if(S.readOnly||!S.spots.size)return;
 if(S.editing)commitText();
 pushUndo();
 const taken=new Set(S.fields.map(f=>f.name));
 const nameFor=base=>{let k=1,name;do{name=base+'_'+(k++)}while(taken.has(name));taken.add(name);return name};
 let n=0;
 for(const [i,list] of S.spots){
  const entry=S.pages[i];if(!entry||entry.src==null)continue;
  entry.fields=Array.isArray(entry.fields)?entry.fields:[];
  for(const spot of list){
   n++;
   if(spot.kind==='check'){
    const m=Math.max(spot.w,spot.h,6);
    entry.fields.push({name:nameFor('kinan_check'),label:spot.label||t('pdfSpotCheck')+' '+n,type:'checkbox',x:spot.x+spot.w/2-m/2,y:spot.y+spot.h/2-m/2,w:m,h:m});
   }else{
    const type=spot.date?'date':'text';
    entry.fields.push({name:nameFor('kinan_'+type),label:spot.label||t(type==='date'?'pdfFieldDate':'pdfSpotLine')+' '+n,type,x:spot.x,y:spot.y,w:spot.w,h:spot.h,size:Math.round(Math.max(8,Math.min(16,spot.size||11)))});
   }
  }
 }
 S.spots.clear();for(const layer of document.querySelectorAll('.kpdf-spots'))layer.remove();
 S.panel='fields';layoutPages();showSide('fields');changed();
 toast(t('pdfFieldsConverted',{'العدد':n,n}));
}
// The fields made here (convertSpots) join the file's own in S.fields, from the pages that hold them.
function syncCreated(){
 const list=S.fields.filter(f=>!f.created),seen=new Set(list.map(f=>f.name));
 for(const e of S.pages){
  if(e.src==null||!Array.isArray(e.fields))continue;
  for(const c of e.fields){
   if(seen.has(c.name))continue;seen.add(c.name);
   list.push({name:c.name,label:c.label||c.name,type:c.type==='checkbox'?'checkbox':'text',date:c.type==='date',src:e.src,x:c.x,y:c.y,w:c.w,h:c.h,multiline:false,align:'start',
    daSize:c.size||0,required:false,readOnly:false,exportValue:'On',options:[],maxLen:0,created:true});
   if(!(c.name in S.values))S.values[c.name]=c.type==='checkbox'?false:'';
  }
 }
 S.fields=list;
}
function drawSpots(i){
 const entry=S.pages[i],sheet=document.querySelector('.kpdf-sheet[data-index="'+i+'"]');
 sheet?.querySelector('.kpdf-spots')?.remove();
 const list=S.spots.get(i);if(!sheet||!entry||!list?.length)return;
 const layer=h('div',{class:'kpdf-spots'});placeLayer(layer,entry);
 list.forEach(spot=>{
  const b=h('button',{type:'button',class:'kpdf-spot','data-kind':spot.kind,'aria-label':t(spot.kind==='line'?'pdfSpotLine':'pdfSpotCheck'),title:t(spot.kind==='line'?'pdfSpotLine':'pdfSpotCheck')});
  b.style.cssText='left:'+spot.x/entry.w*100+'%;top:'+spot.y/entry.h*100+'%;width:'+spot.w/entry.w*100+'%;height:'+spot.h/entry.h*100+'%';
  b.addEventListener('pointerdown',e=>{e.stopPropagation();e.preventDefault()});
  b.addEventListener('click',e=>{e.stopPropagation();useSpot(i,spot)});
  layer.append(b);
 });
 sheet.append(layer);
}
function useSpot(i,spot){
 if(S.readOnly)return;
 if(S.editing)commitText();
 const entry=S.pages[i],angle=-entry.rot%360||0,list=S.spots.get(i)||[];
 list.splice(list.indexOf(spot),1);drawSpots(i);S.current=i;
 if(spot.kind==='check'){const m=Math.max(spot.w,6);addItem(i,{type:'check',x:spot.x+spot.w/2-m/2,y:spot.y+spot.h/2-m/2,w:m,h:m,color:toolColour('check'),angle});showFormatBar();return}
 const size=Math.max(8,Math.min(S.size,spot.size*1.1)),f=currentFont();
 const k=addItem(i,{type:'text',text:'',x:spot.x+2,y:spot.y+spot.h-size*1.15,w:0,size,color:toolColour('text'),bold:S.bold,align:'start',angle,...f});
 editText(i,k,true);
}
function drawOcr(i){
 const entry=S.pages[i],sheet=document.querySelector('.kpdf-sheet[data-index="'+i+'"]');
 sheet?.querySelector('.kpdf-ocr-layer')?.remove();
 const got=entry&&S.ocr.get(entry.src);if(!sheet||!got)return;
 const s=scaleOf(),layer=h('div',{class:'textLayer kpdf-ocr-layer'});
 layer.style.setProperty('--total-scale-factor',String(s));layer.style.setProperty('--scale-factor',String(s));
 placeLayer(layer,entry);
 const measure=document.createElement('canvas').getContext('2d');
 for(const l of got.lines){
  const fh=l.h/got.height*entry.h,w=l.w/got.width*entry.w;
  measure.font=fh+'px sans-serif';const natural=measure.measureText(l.text).width||1;
  const span=h('span',{dir:'auto',text:l.text});
  span.style.cssText='left:'+(l.x/got.width*100)+'%;top:'+(l.y/got.height*100)+'%;font-family:sans-serif;--font-height:'+fh+'px;--scale-x:'+(w/natural);
  layer.append(span);
 }
 const base=sheet.querySelector('.textLayer:not(.kpdf-ocr-layer)');
 if(base)base.after(layer);else sheet.querySelector('canvas.kpdf-canvas')?.after(layer);
 markFind(i);
}
function trackCurrent(){
 const main=$('#kpdfMain');if(!main)return;
 const mid=main.getBoundingClientRect().top+main.clientHeight/3;
 let best=S.current;
 for(const sheet of main.querySelectorAll('.kpdf-sheet')){const r=sheet.getBoundingClientRect();if(r.top<=mid&&r.bottom>=mid){best=Number(sheet.dataset.index);break}}
 setCurrentPage(best,main);
}
function setCurrentPage(best,main=$('#kpdfMain')){
 if(best!==S.current){
  S.current=best;
  for(const s of (main?.querySelectorAll('.kpdf-sheet')||[]))s.classList.toggle('is-current',Number(s.dataset.index)===best);
  const bp=$('#kpdfBarPage');if(bp)bp.textContent=(best+1)+'/'+S.pages.length;
  const pp=document.querySelector('[data-act="page-prev"]'),pn=document.querySelector('[data-act="page-next"]');if(pp)pp.disabled=best<=0;if(pn)pn.disabled=best>=S.pages.length-1;
  const of=$('#kpdfPageOf');if(of)of.textContent=t('pdfPageOf',{'الرقم':best+1,'العدد':S.pages.length,n:best+1,total:S.pages.length});
  if(S.panel==='text'&&S.textScope==='page')fillPanel();
  if(S.panel==='pages')for(const li of document.querySelectorAll('.kpdf-thumb'))li.classList.toggle('is-current',Number(li.dataset.index)===best);
 }
}
function scrollToPage(i){const sheet=document.querySelector('.kpdf-sheet[data-index="'+i+'"]');sheet?.scrollIntoView({block:'start',behavior:'auto'})}
// Zooming keeps the point of the page under the pointer (Ctrl+wheel, a pinch) or the middle of the view (the buttons)
// where it was: the page is found under that point before the size changes and scrolled back under it after.
function setZoom(z,anchor){
 const main=$('#kpdfMain');const ratio=main?main.scrollTop/Math.max(1,main.scrollHeight):0;
 const box=main?.getBoundingClientRect(),ax=box?(anchor?anchor.x:box.left+main.clientWidth/2):0,ay=box?(anchor?anchor.y:box.top+main.clientHeight/2):0;
 let held=null;
 if(main)for(const sheet of main.querySelectorAll('.kpdf-sheet')){const r=sheet.getBoundingClientRect();if(ay>=r.top&&ay<=r.bottom){held={index:sheet.dataset.index,fx:(ax-r.left)/Math.max(1,r.width),fy:(ay-r.top)/Math.max(1,r.height)};break}}
 S.zoom=Math.min(5,Math.max(.25,z));
 const out=$('#kpdfZoom');if(out)out.textContent=Math.round(S.zoom*100)+'%';
 layoutPages();
 const again=held&&main?.querySelector('.kpdf-sheet[data-index="'+held.index+'"]');
 if(main&&again){const r=again.getBoundingClientRect();main.scrollLeft+=r.left+held.fx*r.width-ax;main.scrollTop+=r.top+held.fy*r.height-ay}
 else if(main)main.scrollTop=ratio*main.scrollHeight;
 // the box or field being typed in stays in view
 const typing=S.editing?.el||(document.activeElement?.classList?.contains('kpdf-field')?document.activeElement:null);
 if(typing&&main?.contains(typing))typing.scrollIntoView({block:'nearest',inline:'nearest'});
 placeFormatBar();
}
function stepZoom(dir,anchor){
 const z=S.zoom;
 if(dir>0){const next=ZOOMS.find(v=>v>z+1e-9);setZoom(next||5,anchor)}
 else if(dir<0){const prev=[...ZOOMS].reverse().find(v=>v<z-1e-9);setZoom(prev||.25,anchor)}
 else setZoom(1,anchor);
}
// Ctrl+wheel and a touchpad pinch. A wheel notch (a large step) is one zoom level; a pinch sends many small steps, which
// add up to one level per 60 units. Either way the zoom moves at most once per display frame, around the pointer.
let wheelZoom=null,wheelCarry=0;
function wheelZoomStep(e){
 const dy=e.deltaMode===1?e.deltaY*33:e.deltaY;
 if(!wheelZoom){wheelZoom={steps:0,anchor:null};requestAnimationFrame(()=>{const w=wheelZoom;wheelZoom=null;if(!w||!w.steps)return;for(let n=0;n<Math.min(4,Math.abs(w.steps));n++)stepZoom(w.steps<0?1:-1,w.anchor)})}
 if(Math.abs(dy)>=50){wheelZoom.steps+=Math.sign(dy);wheelCarry=0}
 else{wheelCarry+=dy;if(Math.abs(wheelCarry)>=60){wheelZoom.steps+=Math.sign(wheelCarry);wheelCarry=0}}
 wheelZoom.anchor={x:e.clientX,y:e.clientY};
}
const RAIL_ROOM=62; // the rail's width and its margin, kept free on both sides of a fitted page (.kpdf-pages padding)
function fitZoom(){
 const main=$('#kpdfMain');const first=S.pages[0];if(!main||!first)return null;
 const d=displaySize(first);const avail=main.clientWidth-56-2*RAIL_ROOM;
 const z=avail/(d.w*PT);const step=[...ZOOMS].reverse().find(v=>v<=z)||.25;return Math.min(1.5,step);
}
function fitWidth(){const z=fitZoom();if(z!=null)S.zoom=z}
// The whole first page in view (a document made from a picture opens this way): the width fit, or less when the page
// is taller than the view (.kpdf-pages pads 24px above and below).
function fitPage(){const main=$('#kpdfMain'),first=S.pages[0],w=fitZoom();if(!main||!first||w==null)return;const d=displaySize(first);
 const zh=(main.clientHeight-48-8)/(d.h*PT);S.zoom=Math.min(w,[...ZOOMS].reverse().find(v=>v<=zh)||ZOOMS[0])}
let pan=null;
function panStart(e){
 if(S.tool!=='hand'||e.button!==0)return;
 const main=$('#kpdfMain');pan={x:e.clientX,y:e.clientY,l:main.scrollLeft,t:main.scrollTop};main.classList.add('is-panning');main.setPointerCapture(e.pointerId);
 const move=ev=>{main.scrollLeft=pan.l-(ev.clientX-pan.x);main.scrollTop=pan.t-(ev.clientY-pan.y)};
 const up=()=>{main.classList.remove('is-panning');main.removeEventListener('pointermove',move);main.removeEventListener('pointerup',up);pan=null};
 main.addEventListener('pointermove',move);main.addEventListener('pointerup',up);
}

// ---------------------------------------------------------------------------------------------- items
const SWATCHES=['ink','red','orange','yellow','green','blue','accent'];
const SWATCH_LABEL={ink:'pdfColorInk',accent:'pdfColorAccent',red:'pdfColorRed',green:'pdfColorGreen',orange:'pdfColorOrange',yellow:'pdfColorYellow',blue:'pdfColorBlue'};
const swatchVar={ink:'--doc-ink',accent:'--doc-accent',red:'--doc-red',green:'--doc-green',yellow:'--doc-yellow',orange:'--doc-orange',blue:'--doc-blue'};
// The colour a swatch writes into the file, as 0..1 RGB, read from what the page itself paints.
function rgbOf(name){
 const probe=h('span',{style:{color:'var('+(swatchVar[name]||'--doc-ink')+')',position:'absolute',visibility:'hidden'}});document.body.append(probe);
 const css=getComputedStyle(probe).color;probe.remove();
 const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});c.fillStyle='#000';c.fillStyle=css;c.fillRect(0,0,1,1);
 const d=c.getImageData(0,0,1,1).data;return [d[0]/255,d[1]/255,d[2]/255].map(v=>Math.round(v*1000)/1000);
}
// The colour new items take: the pen/text/mark colour, or the highlighter's own (yellow until changed).
function toolColour(tool=S.tool){if(tool==='highlight'){if(!S.hl)S.hl=rgbOf('yellow');return S.hl.slice()}if(!S.rgb)S.rgb=rgbOf('ink');return S.rgb.slice()}
// The colour control reads as a colour picker (owner 2026-12-08): a dropper from the icon library with the current
// colour as a bar under it, not a bare dot of the colour.
function colourButton(rgb,label,act,run){
 const b=h('button',{type:'button',class:'k-ib kpdf-colour-btn','data-act':act,'data-k-tip':label,'aria-label':label,title:label,'aria-haspopup':'dialog'},
  h('span',{html:icon('color-picker',18)}).firstChild,h('span',{class:'kpdf-colour-bar','aria-hidden':'true',style:{'--sw':cssColour(rgb||[0,0,0])}}));
 b.addEventListener('click',()=>run(b));return b;
}
const cssColour=c=>'rgb('+c.map(v=>Math.round(v*255)).join(' ')+')';
function fontFamilyCss(item){
 const fam=S.fonts.families.find(f=>f.regular===item.font||f.bold===item.font);
 const fallbacks=S.fonts.fallbacks.map(id=>S.fonts.families.find(f=>f.regular===id)?.family).filter(Boolean);
 return [fam?.family,...fallbacks].filter(Boolean).map(n=>'"'+n.replace(/"/g,'')+'"').join(',')+',sans-serif';
}
// A font without Arabic letters chosen for Arabic text (owner 2026-12-13 15:04): the Arabic is written in the first
// installed font that has them (the same fallbacks as the saved file), and the person is told which.
function arabicFallbackFamily(){return S.fonts.fallbacks.map(id=>S.fonts.families.find(f=>f.regular===id)).find(f=>f&&f.arabic)?.family||S.fonts.families.find(f=>f.arabic)?.family||''}
function noteFontScript(fam,item){if(!fam||fam.arabic||!item||!HAS_ARABIC.test(String(item.text||'')))return;const alt=arabicFallbackFamily();
 toast(alt?t('pdfFontNoArabic',{name:fam.family,alt}):t('pdfFontNoArabicNone',{name:fam.family}))}
function currentFont(){const fam=S.fonts.families.find(f=>f.family===S.font)||S.fonts.families.find(f=>f.family===S.fonts.defaultFamily);return {font:fam?.regular||'',fontBold:fam?.bold||''}}
function drawItems(i){
 const layer=document.querySelector('.kpdf-layer[data-index="'+i+'"]');if(!layer)return;
 for(const el of layer.querySelectorAll('.kpdf-item'))if(el!==S.editing?.el)el.remove();
 const s=scaleOf();
 S.pages[i].items.forEach((item,k)=>{
  if(S.editing&&S.editing.item===item)return;
  layer.append(itemEl(item,i,k,s));
 });
 placeFormatBar();
}
function itemEl(item,i,k,s){
 const el=h('div',{class:'kpdf-item kpdf-item-'+item.type+(S.sel&&S.sel.page===i&&S.sel.index===k?' is-selected':''),'data-page':i,'data-item':k,'data-type':item.type});
 el.style.left=item.x*s+'px';el.style.top=item.y*s+'px';
 if(item.angle)el.style.transform='rotate('+item.angle+'deg)';
 const c=cssColour(item.color||[0,0,0]);
 if(item.type==='text'||item.type==='stamp'){
  el.textContent=item.text;
  el.style.fontFamily=fontFamilyCss(item);el.style.fontSize=item.size*s+'px';el.style.color=c;el.style.setProperty('--s',item.size*s+'px');
  if(item.bold)el.style.fontWeight='700';if(item.italic)el.style.fontStyle='italic';if(item.underline||item.strike)el.style.textDecorationLine=textDeco(item);
  if(item.type==='text'){el.classList.add('kpdf-item-text');el.style.textAlign=item.align==='start'?'start':item.align;if(item.w)el.style.minWidth=item.w*s+'px'}
 }else if(LINE_TOOLS.includes(item.type)){
  const dx=(item.x2-item.x)*s,dy=(item.y2-item.y)*s,lw=(item.width||2)*s;
  el.style.width='1px';el.style.height='1px';
  const g=lineGeom(item.type,dx,dy,lw,6*s),d=g.path;
  setMarkup(el,`<svg viewBox="0 0 1 1" preserveAspectRatio="none" style="overflow:visible"><path d="${d}" fill="none" stroke="${c}" stroke-width="${lw}" stroke-linecap="round"${dashAttr(item,lw)}/>`+
   g.heads.map(hd=>`<path d="${hd}" fill="${c}"/>`).join('')+`<path d="${d}" fill="none" stroke="transparent" stroke-width="${Math.max(12,lw*3)}" style="pointer-events:stroke"/></svg>`);
 }else if(item.type==='polyline'){
  const pts=item.points||[];const minX=Math.min(...pts.map(p=>p[0])),minY=Math.min(...pts.map(p=>p[1]));
  el.style.left=minX*s+'px';el.style.top=minY*s+'px';el.style.width=Math.max(1,(Math.max(...pts.map(p=>p[0]))-minX)*s)+'px';el.style.height=Math.max(1,(Math.max(...pts.map(p=>p[1]))-minY)*s)+'px';
  const d=pts.map((p,j)=>(j?'L':'M')+((p[0]-minX)*s).toFixed(1)+' '+((p[1]-minY)*s).toFixed(1)).join('')+(item.closed?'Z':'');
  const fill=Array.isArray(item.fill)&&item.closed?cssColour(item.fill):'none';
  setMarkup(el,`<svg style="overflow:visible"><path d="${d}" fill="${fill}" stroke="${c}" stroke-width="${(item.width||2)*s}" stroke-linecap="round" stroke-linejoin="round"${dashAttr(item,(item.width||2)*s)}/><path d="${d}" fill="none" stroke="transparent" stroke-width="12" style="pointer-events:stroke"/></svg>`);
 }else if(item.type==='ink'){
  const pts=item.strokes.flat();const minX=Math.min(...pts.map(p=>p[0])),minY=Math.min(...pts.map(p=>p[1]));
  el.style.left=minX*s+'px';el.style.top=minY*s+'px';el.style.width=Math.max(1,(Math.max(...pts.map(p=>p[0]))-minX)*s)+'px';el.style.height=Math.max(1,(Math.max(...pts.map(p=>p[1]))-minY)*s)+'px';
  const d=item.strokes.map(st=>st.map((p,j)=>(j?'L':'M')+((p[0]-minX)*s).toFixed(1)+' '+((p[1]-minY)*s).toFixed(1)).join('')).join('');
  setMarkup(el,`<svg style="overflow:visible"><path d="${d}" fill="none" stroke="${c}" stroke-width="${(item.width||2)*s}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="transparent" stroke-width="12" style="pointer-events:stroke"/></svg>`);
 }else{
  el.style.width=item.w*s+'px';el.style.height=item.h*s+'px';
  if(item.type==='highlight')el.style.setProperty('--c',c);
  else if(item.type==='strike'||item.type==='underline'){const lw=item.width||Math.max(.8,item.h*.08),y=item.type==='strike'?item.h*.52:item.h-lw/2;
   setMarkup(el,`<svg viewBox="0 0 ${item.w*s} ${item.h*s}" style="overflow:visible"><line x1="0" y1="${y*s}" x2="${item.w*s}" y2="${y*s}" stroke="${c}" stroke-width="${lw*s}"/></svg>`)}
  else if(item.type==='image'){const a=S.assets.get(item.asset),img=h('img',{src:a?.url||'',alt:t('pdfImageItem'),draggable:'false'}),cr=cropOf(item);
   // cropped: the whole picture at its size, moved so the part that shows fills the box, the rest clipped
   if(cr){const FW=item.w/(1-cr.l-cr.r),FH=item.h/(1-cr.t-cr.b);Object.assign(img.style,{position:'absolute',width:FW*s+'px',height:FH*s+'px',left:-cr.l*FW*s+'px',top:-cr.t*FH*s+'px'});el.append(h('span',{class:'kpdf-crop'},img))}
   else el.append(img)}
  else if(item.type!=='whiteout')setMarkup(el,markSvg(item,s,c));
 }
 if(item.opacity!=null&&item.opacity<1)el.style.opacity=String(item.opacity);
 if(item.comment){el.classList.add('has-comment');el.title=item.comment}
 if(item.blend==='multiply')el.style.mixBlendMode='multiply';
 const cropping=S.cropping===item&&S.sel&&S.sel.page===i&&S.sel.index===k;
 if(cropping){const side=((Math.round((Number(item.angle)||0)/90)%2)+2)%2;for(const edge of ['l','t','r','b'])el.append(h('span',{class:'kpdf-handle kpdf-crop-handle','data-handle':'crop','data-edge':edge,style:{cursor:(edge==='l'||edge==='r')!==!!side?'ew-resize':'ns-resize'}}))}
 else if(S.sel&&S.sel.page===i&&S.sel.index===k)el.append(...handlesOf(item,s));
 el.addEventListener('pointerdown',e=>itemDown(e,i,k));
 el.addEventListener('dblclick',()=>{if(item.type==='text')editText(i,k)});
 return el;
}
// Full control of a selected item (owner 2026-12-13, PDF24): a box has 8 resize handles (corners and edge middles,
// the bottom-right one first, where the one handle was) and a rotate handle below its bottom middle (as in PDF24's demo); a text box or stamp (sized by its font) and a
// mark (kept square) have the 4 corners; a line has a handle on each end. Handles turn with the item.
const HANDLE_DIRS=['se','e','s','sw','w','nw','n','ne'],CORNER_DIRS=['se','sw','nw','ne'];
const DIR_DEG={e:0,se:45,s:90,sw:135,w:180,nw:225,n:270,ne:315};
function dirCursor(dir,angle){const a=((Math.round(((DIR_DEG[dir]||0)+(Number(angle)||0))/45)%4)+4)%4;return ['ew-resize','nwse-resize','ns-resize','nesw-resize'][a]}
function handlesOf(item,s){
 if(LINE_TOOLS.includes(item.type))return [1,2].map(n=>h('span',{class:'kpdf-handle kpdf-end','data-handle':'end','data-end':String(n),style:{left:((n===1?0:item.x2-item.x)*s-5)+'px',top:((n===1?0:item.y2-item.y)*s-5)+'px',cursor:'move'}}));
 const dirs=item.type==='text'||item.type==='stamp'||MARK_TOOLS.includes(item.type)?CORNER_DIRS:HANDLE_DIRS;
 return [...dirs.map(d=>h('span',{class:'kpdf-handle','data-handle':'resize','data-dir':d,style:{cursor:dirCursor(d,item.angle)}})),
  h('span',{class:'kpdf-handle kpdf-rotate','data-handle':'rotate',title:t('pdfRotateItem'),style:{cursor:'grab'}})];
}
// The window's sheet under a point (by its box: while an item is dragged over another page it covers that page).
function sheetAt(x,y){for(const sh of document.querySelectorAll('.kpdf-sheet')){const r=sh.getBoundingClientRect();if(x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)return sh}return null}
function markSvg(item,s,c){
 const w=item.w*s,hh=item.h*s,m=Math.min(w,hh),lw=Math.max(.5*s,(item.width||Math.max(1,Math.min(item.w,item.h)*.1))*s);
 const st=`fill="none" stroke="${c}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"`;
 const check=(x,y,ww,hh2)=>`<path d="M${x+ww*.12} ${y+hh2*.55}L${x+ww*.4} ${y+hh2*.82}L${x+ww*.9} ${y+hh2*.18}" ${st}/>`;
 let body='';
 if(item.type==='check')body=check(0,0,w,hh);
 else if(item.type==='cross')body=`<path d="M${w*.18} ${hh*.18}L${w*.82} ${hh*.82}M${w*.82} ${hh*.18}L${w*.18} ${hh*.82}" ${st}/>`;
 else if(item.type==='dot')body=`<ellipse cx="${w/2}" cy="${hh/2}" rx="${w/2}" ry="${hh/2}" fill="${c}"/>`;
 else if(item.type==='ring'){const r=Math.max(.8*s,m*.08);body=`<ellipse cx="${w/2}" cy="${hh/2}" rx="${(w-lw)/2}" ry="${(hh-lw)/2}" fill="none" stroke="${c}" stroke-width="${r}"/>`}
 else if(item.type==='box'||item.type==='boxcheck'){const b=Math.max(.8*s,m*.07);body=`<rect x="${b/2}" y="${b/2}" width="${w-b}" height="${hh-b}" fill="none" stroke="${c}" stroke-width="${b}"/>`+(item.type==='boxcheck'?check(w*.12,hh*.12,w*.76,hh*.76).replace(/stroke-width="[^"]+"/,'stroke-width="'+Math.max(s,m*.1)+'"'):'')}
 else if(item.type==='rect')body=`<rect x="0" y="0" width="${w}" height="${hh}" ${st.replace('fill="none"','fill="'+(Array.isArray(item.fill)?cssColour(item.fill):'none')+'"')} stroke-linejoin="miter"${dashAttr(item,lw)}/>`;
 else if(item.type==='ellipse')body=`<ellipse cx="${w/2}" cy="${hh/2}" rx="${w/2}" ry="${hh/2}" ${st.replace('fill="none"','fill="'+(Array.isArray(item.fill)?cssColour(item.fill):'none')+'"')}${dashAttr(item,lw)}/>`;
 else if(GEOM()[item.type]){
  // The same figure the file gets (pdf-compose.js GEOM), in the item's box.
  const g=GEOM()[item.type],gw=(item.width?item.width*s:Math.max(.6*s,m*(g.lw||.1)));const P=([x,y])=>(x*w).toFixed(2)+' '+(y*hh).toFixed(2);
  if(g.outline==='callout'){const fc=Array.isArray(item.fill)&&g.fill?cssColour(item.fill):'none';body+=`<path d="${window.KinanShapes.svgPath(window.KinanShapes.calloutInBox(w,hh,gw))}" fill="${fc}" stroke="${c}" stroke-width="${gw}" stroke-linecap="round" stroke-linejoin="round"${dashAttr(item,gw)}/>`}
  if(g.box){const b=Math.max(.8*s,m*.07);body+=`<rect x="${b/2}" y="${b/2}" width="${w-b}" height="${hh-b}" fill="none" stroke="${c}" stroke-width="${b}"/>`}
  if(g.strokes)body+=`<path d="${g.strokes.map(l=>'M'+l.map(P).join('L')).join('')}" fill="none" stroke="${c}" stroke-width="${gw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  if(g.fills){const fc=Array.isArray(item.fill)&&g.fill?cssColour(item.fill):c;body+=`<path d="${g.fills.map(l=>'M'+l.map(P).join('L')+'Z').join('')}" fill="${fc}"/>`;}
 }
 return `<svg viewBox="0 0 ${w} ${hh}" style="overflow:visible">${body}</svg>`;
}
// From the pointer to page points (y down, at the page's own rotation), whatever the person turned it to.
function pointOf(e,i){
 const entry=S.pages[i],sheet=document.querySelector('.kpdf-sheet[data-index="'+i+'"]');
 const r=sheet.getBoundingClientRect(),s=scaleOf();
 const dx=(e.clientX-r.left)/s,dy=(e.clientY-r.top)/s,d=displaySize(entry),rot=entry.rot%360;
 if(rot===90)return {x:dy,y:d.w-dx};
 if(rot===180)return {x:entry.w-dx,y:entry.h-dy};
 if(rot===270)return {x:d.h-dy,y:dx};
 return {x:dx,y:dy};
}
// Where an item reaches on its page, in page points: a box turns about its top left by its angle (an item written on
// a turned page carries the opposite angle), so on a turned page its width runs along the page's height.
// W,H: the box as drawn (a text box measures its element).
// Ctrl's guides on page i (KinanEditorTools.guidesOf): its edges and centre and every other item's box.
function pageGuides(i,skip){const e=S.pages[i];return window.KinanEditorTools.guidesOf(e.w,e.h,e.items.filter(x=>x!==skip&&x.w&&x.h).map(x=>({x:x.x,y:x.y,w:x.w,h:x.h})))}
const snapPt=(p,g)=>{const K=window.KinanEditorTools;return {x:K.snapTo(p.x,g.xs),y:K.snapTo(p.y,g.ys)}};
const snapshot=()=>JSON.stringify({pages:S.pages,values:S.values});
function pushUndo(){S.undo.push({state:snapshot(),changed:[...S.changed]});if(S.undo.length>200)S.undo.shift();S.redo=[];syncUndo()}
function restore(entry){const st=JSON.parse(entry.state);S.pages=st.pages;S.values=st.values;S.changed=new Set(entry.changed);S.sel=null;S.editing=null;S.textCache.clear();layoutPages();fillPanel();changed()}
function undo(){if(S.editing)commitText();if(!S.undo.length)return;S.redo.push({state:snapshot(),changed:[...S.changed]});restore(S.undo.pop());syncUndo()}
function redo(){if(!S.redo.length)return;S.undo.push({state:snapshot(),changed:[...S.changed]});restore(S.redo.pop());syncUndo()}
function syncUndo(){const u=document.querySelector('[data-act="undo"]'),r=document.querySelector('[data-act="redo"]');if(u)u.disabled=!S.undo.length;if(r)r.disabled=!S.redo.length}
const dirty=()=>snapshot()!==S.savedKey;
let lastDirty=null,scanActive=false;
// A scanner job and its previews have no file yet. Keep the tab protected until handoff.
function reportDirty(d){
 const value=scanActive||d;
 if(value!==lastDirty){lastDirty=value;void api.state({dirty:value})}
}
function protectScan(active){
 if(scanActive===active)return;
 scanActive=active;reportDirty(!!S.pdf&&dirty());
}
function changed(){
 const d=dirty();const el=$('#kpdfUnsaved');if(el)el.hidden=!d;const nd=$('#kpdfNameDirty');if(nd)nd.hidden=!d;
 reportDirty(d);
 syncUndo();syncFormBadge();syncObjects();
}
function setTool(tool){
 if(S.readOnly&&!['select','hand'].includes(tool))return;
 if(S.editing)commitText();
 cancelPoly();
 S.tool=tool;S.sel=null;
 const g=groupOf(tool);if(g)S.last[g.id]=tool;
 const main=$('#kpdfMain');if(main)main.className='kpdf-main tool-'+tool;
 refreshToolbar();
 if(tool==='signature'&&!S.sigArmed)void signatureDialog();
 if(tool==='stamp'&&!S.stampArmed)void stampDialog();
 if(tool==='qr'&&!S.qrArmed)void qrDialog();
 for(let i=0;i<S.pages.length;i++)drawItems(i);
 hideFormatBar();
}
function addItem(i,item){pushUndo();S.pages[i].items.push(item);const k=S.pages[i].items.length-1;S.sel={page:i,index:k};drawItems(i);changed();return k}
// The date tool (owner 2026-12-08, item 7): plain text with no frame, in the chosen form, editable as any text box.
// Forms: dd/mm/yyyy, yyyy-mm-dd, the long form and the Hijri date (Umm al-Qura); Arabic or Latin digits.
const DATE_FORMS=['dmy','ymd','long','hijri'];
const DATE_KEY='kinan-pdf-date-form';
function datePref(){try{const v=JSON.parse(localStorage.getItem(DATE_KEY)||'{}');return {form:DATE_FORMS.includes(v.form)?v.form:'dmy',digits:v.digits==='arab'?'arab':'latn'}}catch{return {form:'dmy',digits:'latn'}}}
function setDatePref(change){const v={...datePref(),...change};try{localStorage.setItem(DATE_KEY,JSON.stringify(v))}catch{}return v}
function formatDate(d,{form,digits}=datePref()){
 const nu=digits==='arab'?'arab':'latn',loc=lang==='en'?'en-GB':'ar';
 try{
  if(form==='long')return new Intl.DateTimeFormat(loc,{day:'numeric',month:'long',year:'numeric',numberingSystem:nu}).format(d);
  if(form==='hijri')return new Intl.DateTimeFormat((lang==='en'?'en':'ar-SA')+'-u-ca-islamic-umalqura',{day:'numeric',month:'long',year:'numeric',numberingSystem:nu}).format(d);
 }catch{}
 const p=n=>String(n).padStart(2,'0');
 const out=form==='ymd'?d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()):p(d.getDate())+'/'+p(d.getMonth()+1)+'/'+d.getFullYear();
 return nu==='arab'?out.replace(/[0-9]/g,c=>'٠١٢٣٤٥٦٧٨٩'[c]):out;
}
const DATE_LABEL={dmy:'pdfDateDmy',ymd:'pdfDateYmd',long:'pdfDateLong',hijri:'pdfDateHijri'};
// The form list: each form shown as today's date in it; then the digits. A selected date box is rewritten too.
function dateMenu(anchor,forItem=false){
 const now=new Date(),cur=datePref(),item=forItem?selectedItem():null,dated=!!(item&&item.type==='text'&&item.date);
 const pick=change=>{let v=setDatePref(change);if(dated&&!S.readOnly){v={form:item.date,digits:item.digits==='arab'?'arab':'latn',...change};pushUndo();item.date=v.form;item.digits=v.digits;item.text=formatDate(new Date(item.dateAt||Date.now()),v);drawItems(S.sel.page);changed();showFormatBar()}};
 const box=menu(anchor,[
  ...DATE_FORMS.map(f=>({icon:'date-stamp',label:t(DATE_LABEL[f])+' — '+formatDate(now,{form:f,digits:cur.digits}),act:'date-'+f,pressed:(dated?item.date:cur.form)===f,run:()=>pick({form:f})})),
  {icon:'text-tool',label:t('pdfDateDigitsArab')+' — ٠١٢٣',act:'digits-arab',pressed:(dated?item.digits:cur.digits)==='arab',run:()=>pick({digits:'arab'})},
  {icon:'text-tool',label:t('pdfDateDigitsLatn')+' — 0123',act:'digits-latn',pressed:(dated?item.digits:cur.digits)!=='arab',run:()=>pick({digits:'latn'})}]);
 box.dataset.menu='date';
 for(const row of box.querySelectorAll('.kpdf-menu-label'))row.dir='auto';
}
// A line item's path and arrowheads in CSS pixels from its start (0,0) to (dx,dy): a straight line, an arrow (head at the
// end), a double arrow (both ends) or a curved arrow (a bow to the left of its direction, head along the curve's end).
// pdf-compose.js writes the same geometry (KinanPdfCompose.lineGeom).
function lineGeom(type,dx,dy,lw,minHead){
 const G=window.KinanPdfCompose?.lineGeom;if(G)return G(type,dx,dy,lw,minHead);
 return {path:`M0 0L${dx} ${dy}`,heads:[]};
}
// A press on the page: what it does depends on the tool.
function layerDown(e,i){
 if(e.button!==0||S.readOnly||e.target.closest('.kpdf-item,.kpdf-field'))return;
 e.kpdfDone=true; // answered here (the grey's handler on #kpdfMain leaves it)
 // A press beside the box being typed in ends the typing and goes back to selecting (owner 2026-12-08, like
 // Acrobat/Word): the next press on an item selects it with its handles; it does not open a second box.
 if(S.editing){commitText();if(S.tool==='text'){e.preventDefault();setTool('select');return}}
 // Selecting: a press on empty paper lets go of the selected item.
 if(S.tool==='select'){
  if(S.sel)deselect();
  // A plain press on another sheet in Pages replaces the stale thumbnail selection.
  if(S.panel==='pages'&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){
   const changedSelection=S.selPages.size!==1||!S.selPages.has(i);
   if(changedSelection)S.selPages=new Set([i]);
   setCurrentPage(i);
   if(changedSelection)fillPanel();
  }
  return;
 }
 const entry=S.pages[i],p=pointOf(e,i),angle=-entry.rot%360||0,color=toolColour();
 S.current=i;
 const look=S.opts.opacity<1?{opacity:S.opts.opacity}:{};
 if(S.tool==='text'){e.preventDefault();const f=currentFont();
  const k=addItem(i,{type:'text',text:'',x:p.x,y:p.y-S.size*0.6,w:0,size:S.size,color,bold:S.bold,align:S.align,angle,...f});editText(i,k,true);return}
 if(MARK_TOOLS.includes(S.tool)){e.preventDefault();const m=S.markSize;addItem(i,{type:S.tool,x:p.x-m/2,y:p.y-m/2,w:m,h:m,color,angle,...look});showFormatBar();return}
 if(S.tool==='date'){e.preventDefault();const f=currentFont(),pref=datePref();
  addItem(i,{type:'text',text:formatDate(new Date(),pref),date:pref.form,digits:pref.digits,dateAt:Date.now(),x:p.x,y:p.y-S.size*0.6,w:0,size:S.size,color,bold:S.bold,align:'start',angle,...f});showFormatBar();return}
 if(S.tool==='signature'){e.preventDefault();if(S.sigArmed)void placeSignature(i,p);else void signatureDialog();return}
 if(S.tool==='stamp'){e.preventDefault();if(S.stampArmed)placeStamp(i,p);else void stampDialog();return}
 if(S.tool==='qr'){e.preventDefault();if(S.qrArmed)void placeQr(i,p);else void qrDialog();return}
 if(S.tool==='eraser'){e.preventDefault();eraseDrag(e,i);return}
 if(S.tool==='polyline'||S.tool==='polygon'){e.preventDefault();polyPoint(e,i,p,color);return}
 if(S.tool==='image'){e.preventDefault();void placeImageTool(i,p);return}
 if(BOX_TOOLS.includes(S.tool)||LINE_TOOLS.includes(S.tool)||S.tool==='ink'||S.tool==='marker'){e.preventDefault();dragCreate(e,i,p,angle,color);return}
}
// The eraser: every item the pointer passes over while pressed goes (one undo for the whole stroke).
function eraseDrag(e,i0){
 let pushed=false;
 const hit=ev=>{
  const el=document.elementsFromPoint(ev.clientX,ev.clientY).find(x=>x.closest?.('.kpdf-item'))?.closest('.kpdf-item');
  if(!el)return;const i=Number(el.dataset.page),k=Number(el.dataset.item);if(!S.pages[i]?.items[k])return;
  if(!pushed){pushUndo();pushed=true}
  S.pages[i].items.splice(k,1);S.sel=null;drawItems(i);changed();
 };
 hit(e);
 const move=ev=>hit(ev),up=()=>{removeEventListener('pointermove',move);removeEventListener('pointerup',up);removeEventListener('pointercancel',up)};
 addEventListener('pointermove',move);addEventListener('pointerup',up);addEventListener('pointercancel',up);
}
// A polyline: each press adds a corner; a double press, Enter, or a press on the first corner ends it (closed).
function polyPoint(e,i,p,color){
 const P=S.poly;
 if(P&&P.page!==i){finishPoly();return}
 if(!P){
  S.poly={page:i,points:[[p.x,p.y]],color,width:S.opts.width,fill:S.opts.fill,dash:S.opts.dash,polygon:S.tool==='polygon'};
  const layer=document.querySelector('.kpdf-layer[data-index="'+i+'"]');
  const draft=h('div',{class:'kpdf-draft kpdf-poly-draft'});setMarkup(draft,'<svg style="position:absolute;overflow:visible;left:0;top:0"><polyline fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  layer.append(draft);S.poly.draft=draft;
  S.poly.move=ev=>{if(S.poly)drawPoly(pointOf(ev,i))};layer.addEventListener('pointermove',S.poly.move);S.poly.layer=layer;
  toast(t('pdfPolylineHint'));drawPoly(p);return;
 }
 const first=P.points[0],last=P.points[P.points.length-1],s=scaleOf();
 if(P.points.length>2&&Math.hypot(p.x-first[0],p.y-first[1])*s<8){P.closed=true;finishPoly();return}
 if(e.detail>=2||Math.hypot(p.x-last[0],p.y-last[1])*s<3){finishPoly();return}
 P.points.push([p.x,p.y]);drawPoly(p);
}
function drawPoly(cursor){
 const P=S.poly;if(!P?.draft)return;const s=scaleOf();
 const pts=[...P.points,...(cursor?[[cursor.x,cursor.y]]:[])].map(q=>(q[0]*s).toFixed(1)+','+(q[1]*s).toFixed(1)).join(' ');
 const line=P.draft.querySelector('polyline');line.setAttribute('points',pts);line.setAttribute('stroke',cssColour(P.color));line.setAttribute('stroke-width',String(Math.max(1,(P.width||2)*s)));
}
function finishPoly(){
 const P=S.poly;if(!P)return;cancelPoly();
 const pts=P.points.filter((q,k,a)=>!k||Math.hypot(q[0]-a[k-1][0],q[1]-a[k-1][1])>.5);
 if(pts.length<2)return;
 if(P.polygon){if(pts.length<3)return;P.closed=true} // a polygon is always closed
 const fill=P.closed&&P.fill?(P.fill==='same'?P.color.slice():P.fill):undefined;
 addItem(P.page,{type:'polyline',x:Math.min(...pts.map(q=>q[0])),y:Math.min(...pts.map(q=>q[1])),points:pts,closed:!!P.closed,color:P.color,width:P.width||2,...(fill?{fill}:{}),...(P.dash?{dash:P.dash}:{}),...(S.opts.opacity<1?{opacity:S.opts.opacity}:{}),angle:0});
 showFormatBar();
}
// The picture tool (PDF24's «image»): a press on the page asks for a picture and puts it there, centred on the press,
// at any zoom or scroll (pointOf gives the page point); then back to selecting, the picture selected.
async function placeImageTool(i,p){
 const r=await api.pickFiles('images',false).catch(()=>null);failedToast(r);
 const f=r?.files?.[0];if(!f)return;
 await insertPicture(i,p,fileBlobs([f])[0]);
 if(S.tool==='image'){S.tool='select';const main=$('#kpdfMain');if(main)main.className='kpdf-main tool-select';refreshToolbar();showFormatBar()}
}
function cancelPoly(){const P=S.poly;if(!P)return;S.poly=null;P.draft?.remove();P.layer?.removeEventListener('pointermove',P.move)}
function dragCreate(e,i,start,angle,color){
 const layer=e.currentTarget,s=scaleOf();
 layer.setPointerCapture(e.pointerId);
 const draft=h('div',{class:'kpdf-draft'});
 let ink=null;
 const tool0=S.tool,marker=tool0==='marker';
 if(tool0==='ink'||marker){
  const width=marker?Math.max(8,S.opts.width*4):S.opts.width;
  ink={type:'ink',strokes:[[[start.x,start.y]]],color:marker?toolColour('highlight'):color,width,x:start.x,y:start.y,angle:0,...(marker?{blend:'multiply',opacity:.45}:S.opts.opacity<1?{opacity:S.opts.opacity}:{})};
  draft.style.border='0';if(marker){draft.style.opacity='.45';draft.style.mixBlendMode='multiply'}
  setMarkup(draft,'<svg style="position:absolute;overflow:visible;left:0;top:0"><path fill="none" stroke="'+cssColour(ink.color)+'" stroke-width="'+width*s+'" stroke-linecap="round" stroke-linejoin="round"/></svg>')}
 layer.append(draft);
 // Modifier keys (owner 2026-12-12, shared with the picture editor: ui/editor-tools.js): Shift squares a box and
 // turns a line to 45° steps, Alt draws from the centre, Ctrl snaps to the page's and the other items' guides and to
 // the grid. They apply live: a key pressed or let go mid-drag repaints at once.
 const KT=window.KinanEditorTools;let mods=KT.modsOf(e);const guides=pageGuides(i);
 let last=start;
 // The item as letting go here would place it. A click without a drag places it at its usual size (final).
 const itemAt=(end,final)=>{
  const tool=tool0,look=S.opts.opacity<1?{opacity:S.opts.opacity}:{};
  if(!ink&&mods.ctrl)end=snapPt(end,guides);
  if(LINE_TOOLS.includes(tool)&&mods.shift){const [ex,ey]=KT.snapLine(start.x,start.y,end.x,end.y,45);end={x:ex,y:ey}}
  if(LINE_TOOLS.includes(tool)){if(Math.hypot(end.x-start.x,end.y-start.y)<4){if(!final)return null;end={x:start.x+80,y:start.y}}return{type:tool,x:start.x,y:start.y,x2:end.x,y2:end.y,color,width:S.opts.width,angle:0,...look,...(S.opts.dash?{dash:S.opts.dash}:{})}}
  const textLine=tool==='strike'||tool==='underline';
  const bx=KT.dragBox(start.x,start.y,end.x,end.y,{square:mods.shift&&!textLine&&tool!=='highlight',center:mods.alt&&!textLine});
  let {x,y,w,h:hh}=bx;
  if(w<4||(hh<4&&!textLine)){if(!final)return null;w=tool==='highlight'||textLine?120:80;hh=tool==='highlight'||textLine?16:50;x=start.x;y=start.y-(textLine?8:0)}
  if(textLine&&hh<6){hh=14;y=start.y-7}
  const item={type:tool,x,y,w,h:hh,color:tool==='highlight'?toolColour('highlight'):tool==='whiteout'?[1,1,1]:color,angle:0};
  if(SHAPE_TOOLS.includes(tool)){item.width=S.opts.width;if(S.opts.dash)item.dash=S.opts.dash;if(S.opts.fill)item.fill=S.opts.fill==='same'?color.slice():S.opts.fill.slice()}
  if(textLine&&S.opts.width!==2)item.width=S.opts.width;
  if(!['highlight','whiteout'].includes(tool))Object.assign(item,look);
  return item;
 };
 // While dragging, the page shows the item itself as it will be placed (owner 2026-12-12: «the tool keeps its shape»):
 // an ellipse is an ellipse, an arrow has its head, a highlight its colour, drawn by the same code as placed items.
 // Pointer moves only record the point; the page is redrawn once per display frame. A pen line grows by its new
 // points only (a long stroke is not rebuilt on every move) and takes every point the pointer passed through.
 if(!ink){draft.className='kpdf-draft kpdf-draft-live';Object.assign(draft.style,{border:'0',background:'none',left:'0',top:'0',width:'0',height:'0',pointerEvents:'none'})}
 let frame=0,inkD=ink?'M'+(start.x*s).toFixed(1)+' '+(start.y*s).toFixed(1):'';
 const paint=()=>{
  frame=0;
  if(ink){draft.querySelector('path').setAttribute('d',inkD);return}
  const item=itemAt(last,false);draft.replaceChildren();
  if(item){const el=itemEl(item,i,-1,s);el.style.pointerEvents='none';el.classList.remove('is-selected');draft.append(el)}
 };
 const move=ev=>{
  const list=ink&&typeof ev.getCoalescedEvents==='function'?ev.getCoalescedEvents():[];
  for(const e of list.length?list:[ev]){
   const p=pointOf(e,i);last=p;
   if(ink){const q=[Math.round(p.x*10)/10,Math.round(p.y*10)/10],prev=ink.strokes[0].at(-1);if(prev[0]!==q[0]||prev[1]!==q[1]){ink.strokes[0].push(q);inkD+='L'+(q[0]*s).toFixed(1)+' '+(q[1]*s).toFixed(1)}}
  }
  if(!list.length)last=pointOf(ev,i);
  mods=KT.modsOf(ev);
  if(!frame)frame=requestAnimationFrame(paint);
 };
 const keys=ev=>{if(!['Shift','Alt','Control','Meta'].includes(ev.key))return;if(ev.key==='Alt')ev.preventDefault();const m=KT.modsOf(ev);if(m.shift===mods.shift&&m.alt===mods.alt&&m.ctrl===mods.ctrl)return;mods=m;if(!frame)frame=requestAnimationFrame(paint)};
 addEventListener('keydown',keys,true);addEventListener('keyup',keys,true);
 const up=()=>{
  layer.removeEventListener('pointermove',move);layer.removeEventListener('pointerup',up);if(frame)cancelAnimationFrame(frame);draft.remove();
  removeEventListener('keydown',keys,true);removeEventListener('keyup',keys,true);
  const tool=tool0;
  if(ink){if(ink.strokes[0].length<2)ink.strokes[0].push([start.x+.5,start.y]);addItem(i,ink);return}
  addItem(i,itemAt(last,true));
  if(LINE_TOOLS.includes(tool)||(tool!=='whiteout'&&tool!=='highlight'))showFormatBar();
 };
 layer.addEventListener('pointermove',move);layer.addEventListener('pointerup',up);
}
// Pressing an item: select it, drag to move it (or its corner to resize); a press without moving opens a text box.
function itemDown(e,i,k){
 if(e.button!==0||S.readOnly||S.tool==='hand')return;
 const item=S.pages[i].items[k];if(!item)return;
 if(S.editing&&S.editing.item===item)return;
 if(S.tool==='eraser'){e.preventDefault();e.stopPropagation();eraseDrag(e,i);return}
 if(S.tool==='polyline'&&S.poly){return}
 e.preventDefault();e.stopPropagation();
 if(S.editing)commitText();
 const handle=e.target.closest('[data-handle]'),kind=handle?.dataset.handle||'',resizing=kind==='resize'||kind==='crop',cropEdge=handle?.dataset.edge||'';
 const rotating=kind==='rotate',endN=kind==='end'?Number(handle.dataset.end):0,dir=handle?.dataset.dir||'se';
 const hx=dir.includes('e')?1:dir.includes('w')?-1:0,hy=dir.includes('s')?1:dir.includes('n')?-1:0;
 const pointy=item.type==='ink'||item.type==='polyline',pts0=pointy?(item.type==='ink'?item.strokes.flat():item.points||[]):null;
 const wasSelected=S.sel&&S.sel.page===i&&S.sel.index===k;
 S.sel={page:i,index:k};S.current=i;
 const start=pointOf(e,i),orig=JSON.parse(JSON.stringify(item));
 // Resizing works in the item's own frame (owner 2026-12-08: the handle went the wrong way on a turned page): the
 // pointer's move in page points is turned back by the item's angle (an item written on a turned page carries the
 // opposite angle and turns about its top left, as drawn here and as written by pdf-compose.js), so «outward» from
 // the handle grows the item whatever the page turn. The corner opposite the handle stays where it is.
 const el=e.currentTarget,sc=scaleOf(),rad=(Number(item.angle)||0)*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
 const bb0=pointy&&pts0.length?itemBounds(orig):null;
 const box0=item.type==='text'||item.type==='stamp'?{w:el.offsetWidth/sc,h:el.offsetHeight/sc}:bb0?{w:bb0.x1-bb0.x0,h:bb0.y1-bb0.y0}:{w:orig.w,h:orig.h};
 // the middle the rotate handle turns about, in page points
 const mid0=bb0?{x:(bb0.x0+bb0.x1)/2,y:(bb0.y0+bb0.y1)/2}:{x:orig.x+box0.w/2*cos-box0.h/2*sin,y:orig.y+box0.w/2*sin+box0.h/2*cos};
 const main=$('#kpdfMain'),sheetOf=n=>document.querySelector('.kpdf-sheet[data-index="'+n+'"]');let outOf=false;
 const entry=S.pages[i],sizeOf=o=>Object.fromEntries(['x','y','w','h','size'].filter(n=>o[n]!=null).map(n=>[n,o[n]]));let last=sizeOf(orig);
 let moved=false,pushed=false;
 // Modifier keys (owner 2026-12-12, shared rules in ui/editor-tools.js): moving — Shift keeps to one axis, Ctrl snaps
 // to the guides, and Ctrl held when the drag starts leaves a copy behind (one undo step with the move); resizing —
 // Shift keeps a shape's ratio while a picture keeps its ratio unless Shift is held, Alt grows it about its centre,
 // Ctrl snaps the moving edge. A key pressed or let go mid-drag applies at once (the last pointer position again).
 const KT=window.KinanEditorTools,dup=!!(e.ctrlKey||e.metaKey)&&!handle,guides=pageGuides(i,item);let lastEv=e;
 const dragMarks=(out,target)=>{sheetOf(i)?.classList.toggle('is-dragging-out',out);for(const x of document.querySelectorAll('.kpdf-sheet.is-drop-target'))if(x!==target)x.classList.remove('is-drop-target');if(target)target.classList.add('is-drop-target')};
 // The item is redrawn while it moves (drawItems makes new elements), so the move is followed on the window, not on
 // the element that was pressed: that one leaves the page at the first redraw and would lose the pointer.
 const move=ev=>{
  lastEv=ev;const mods=KT.modsOf(ev);
  const p=pointOf(ev,i);let dx=p.x-start.x,dy=p.y-start.y;
  if(!moved&&Math.hypot(dx,dy)*scaleOf()<3)return;
  if(!pushed){S.undo.push({state:JSON.stringify({pages:withItem(i,k,orig),values:S.values}),changed:[...S.changed]});S.redo=[];pushed=true;
   if(dup){entry.items.splice(k,0,JSON.parse(JSON.stringify(orig)));k++;S.sel={page:i,index:k}}}
  if(!resizing&&!cropEdge&&!rotating&&!endN){if(mods.shift)[dx,dy]=KT.lockAxis(dx,dy);
   if(mods.ctrl&&box0.w&&box0.h){const nx=orig.x+dx,ny=orig.y+dy,cand=(v,size,g)=>{let best=null;for(const off of [0,size/2,size]){const s2=KT.snapTo(v+off,g,{grid:1e9,tol:6});if(Math.abs(s2-(v+off))<=6&&(best==null||Math.abs(s2-(v+off))<Math.abs(best)))best=s2-(v+off)}return best??(Math.round(v/10)*10-v)};
    dx+=cand(nx,box0.w,guides.xs);dy+=cand(ny,box0.h,guides.ys)}}
  moved=true;
  // The rotate handle: the angle from the middle to the pointer, against where it was pressed (Shift: 15° steps).
  if(rotating){
   let d=(Math.atan2(p.y-mid0.y,p.x-mid0.x)-Math.atan2(start.y-mid0.y,start.x-mid0.x))*180/Math.PI;
   if(pointy){if(mods.shift)d=Math.round(d/15)*15;const r=d*Math.PI/180,c2=Math.cos(r),s2=Math.sin(r),turn=q=>[mid0.x+(q[0]-mid0.x)*c2-(q[1]-mid0.y)*s2,mid0.y+(q[0]-mid0.x)*s2+(q[1]-mid0.y)*c2];
    if(item.type==='ink')item.strokes=orig.strokes.map(st=>st.map(turn));else item.points=orig.points.map(turn);[item.x,item.y]=turn([orig.x,orig.y])}
   else{let ang=(Number(orig.angle)||0)+d;if(mods.shift)ang=Math.round(ang/15)*15;ang=((ang%360)+360)%360;if(ang>180)ang-=360;ang=Math.round(ang*100)/100;
    const r=ang*Math.PI/180,c2=Math.cos(r),s2=Math.sin(r);item.angle=ang;item.x=mid0.x-(box0.w/2*c2-box0.h/2*s2);item.y=mid0.y-(box0.w/2*s2+box0.h/2*c2)}
   drawItems(i);return;
  }
  // A line's end: that end follows the pointer (Shift: 45° steps from the other end, Ctrl: snaps).
  if(endN){let nx=(endN===1?orig.x:orig.x2)+dx,ny=(endN===1?orig.y:orig.y2)+dy;
   if(mods.ctrl){const q=snapPt({x:nx,y:ny},guides);nx=q.x;ny=q.y}
   if(mods.shift)[nx,ny]=endN===1?KT.snapLine(orig.x2,orig.y2,nx,ny):KT.snapLine(orig.x,orig.y,nx,ny);
   if(endN===1){item.x=nx;item.y=ny}else{item.x2=nx;item.y2=ny}
   drawItems(i);return;
  }
  // Cropping a picture: the dragged edge moves in the picture's own frame and stops at the picture's edge; the whole
  // picture keeps its size and place (batch 2 item 3c).
  if(cropEdge){
   const du=dx*cos+dy*sin,dv=-dx*sin+dy*cos,c0=cropOf(orig)||{l:0,t:0,r:0,b:0},FW=orig.w/(1-c0.l-c0.r),FH=orig.h/(1-c0.t-c0.b);
   const keep=Math.max(.05,8/FW),keepV=Math.max(.05,8/FH),c={...c0},clamp=(v,hi)=>Math.max(0,Math.min(hi,v));
   if(cropEdge==='r')c.r=clamp(c0.r-du/FW,1-c0.l-keep);
   if(cropEdge==='l')c.l=clamp(c0.l+du/FW,1-c0.r-keep);
   if(cropEdge==='b')c.b=clamp(c0.b-dv/FH,1-c0.t-keepV);
   if(cropEdge==='t')c.t=clamp(c0.t+dv/FH,1-c0.b-keepV);
   const sx=(c.l-c0.l)*FW,sy=(c.t-c0.t)*FH;
   item.x=orig.x+sx*cos-sy*sin;item.y=orig.y+sx*sin+sy*cos;item.w=FW*(1-c.l-c.r);item.h=FH*(1-c.t-c.b);
   if(c.l||c.t||c.r||c.b)item.crop=c;else delete item.crop;
   drawItems(i);return;
  }
  if(resizing){
   // Any of the 8 handles (hx,hy: which edges it moves): the pointer's move in the item's frame grows the moved edges.
   let du=dx*cos+dy*sin,dv=-dx*sin+dy*cos;
   if(mods.ctrl&&Math.abs(sin)<1e-6){if(hx){const edge=(hx>0?orig.x+box0.w:orig.x)+du;du+=KT.snapTo(edge,guides.xs)-edge}if(hy){const be=(hy>0?(bb0?bb0.y0:orig.y)+box0.h:(bb0?bb0.y0:orig.y))+dv;dv+=KT.snapTo(be,guides.ys)-be}}
   let gu=hx*du,gv=hy*dv;
   const k2=mods.alt?2:1;gu*=k2;gv*=k2;
   let W=box0.w,H=box0.h;const corner=!!(hx&&hy);
   if(item.type==='text'||item.type==='stamp'){const base=Math.max(8,box0.w);item.size=Math.max(4,Math.min(200,orig.size*(base+gu)/base));const r=item.size/orig.size;W=box0.w*r;H=box0.h*r;if(orig.w)item.w=orig.w*r}
   else if(item.type==='image'){if(corner&&!mods.shift){W=Math.max(8,orig.w+gu);H=W*orig.h/Math.max(1,orig.w)}else{W=hx?Math.max(8,orig.w+gu):orig.w;H=hy?Math.max(8,orig.h+gv):orig.h}item.w=W;item.h=H}
   else if(corner&&mods.shift&&box0.w&&box0.h&&!MARK_TOOLS.includes(item.type)){const r=box0.w/box0.h,g=Math.abs(gu/box0.w)>=Math.abs(gv/box0.h);W=Math.max(4,g?box0.w+gu:(box0.h+gv)*r);H=Math.max(4,W/r)}
   else{W=hx?Math.max(4,box0.w+gu):box0.w;H=hy?Math.max(4,box0.h+gv):box0.h;if(MARK_TOOLS.includes(item.type)){const m=Math.max(W,H);W=H=m;S.markSize=Math.round(m)}}
   if(!['text','stamp','image'].includes(item.type)&&!pointy){item.w=W;item.h=H}
   // the corner (or edge) away from the handle stays put: (x,y) + R(angle)·(A0−A1)
   const ax=(hx<0?box0.w-W:0),ay=(hy<0?box0.h-H:0);
   const ox=bb0?bb0.x0:orig.x,oy=bb0?bb0.y0:orig.y;
   let nx=ox+ax*cos-ay*sin,ny=oy+ax*sin+ay*cos;
   // Alt: about the middle — the middle stays where it was, the box grows to both sides.
   if(mods.alt){const mx=box0.w/2,my=box0.h/2,cx=W/2,cy=H/2;nx=ox+(mx-cx)*cos-(my-cy)*sin;ny=oy+(mx-cx)*sin+(my-cy)*cos}
   if(pointy){const fx=box0.w?W/box0.w:1,fy=box0.h?H/box0.h:1,map=q=>[nx+(q[0]-ox)*fx,ny+(q[1]-oy)*fy];
    if(item.type==='ink')item.strokes=orig.strokes.map(st=>st.map(map));else item.points=orig.points.map(map);[item.x,item.y]=map([orig.x,orig.y])}
   else{item.x=nx;item.y=ny}
   // it stops growing at the page's edge (no further past it than it already was)
   if(overflow(entry,itemBounds(item,W,H))>overflow(entry,itemBounds(orig,box0.w,box0.h))+.5){Object.assign(item,last);return}
   last=sizeOf(item);
  }else{
   item.x=orig.x+dx;item.y=orig.y+dy;
   if(LINE_TOOLS.includes(item.type)){item.x2=orig.x2+dx;item.y2=orig.y2+dy}
   if(item.type==='ink')item.strokes=orig.strokes.map(st=>st.map(q=>[q[0]+dx,q[1]+dy]));
   if(item.type==='polyline')item.points=orig.points.map(q=>[q[0]+dx,q[1]+dy]);
   // Over another page (or past its own edge towards one) the item follows the pointer there, drawn over that page;
   // let go, it moves to that page (below). Inside its page a move cannot take it off the page.
   const src=sheetOf(i)?.getBoundingClientRect(),inside=src&&ev.clientX>=src.left&&ev.clientX<=src.right&&ev.clientY>=src.top&&ev.clientY<=src.bottom;
   const over=inside?null:sheetAt(ev.clientX,ev.clientY);outOf=!inside;
   if(inside)keepOnPage(entry,item,box0.w,box0.h);
   dragMarks(!inside,over&&over!==sheetOf(i)?over:null);
   // off its page near the top or bottom of the view, the pages scroll so another page can be reached
   if(main&&!inside){const m=main.getBoundingClientRect();if(ev.clientY>m.bottom-28)main.scrollTop+=14;else if(ev.clientY<m.top+28)main.scrollTop-=14}
  }
  drawItems(i);
 };
 const keys=ev=>{if(!['Shift','Alt','Control','Meta'].includes(ev.key)||!moved)return;if(ev.key==='Alt')ev.preventDefault();
  move({clientX:lastEv.clientX,clientY:lastEv.clientY,shiftKey:ev.shiftKey,altKey:ev.altKey,ctrlKey:ev.ctrlKey,metaKey:ev.metaKey})};
 addEventListener('keydown',keys,true);addEventListener('keyup',keys,true);
 const up=ev=>{
  removeEventListener('pointermove',move);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);
  removeEventListener('keydown',keys,true);removeEventListener('keyup',keys,true);
  dragMarks(false,null);
  if(rotating||endN){if(moved)changed();drawItems(i);showFormatBar();return}
  // Let go over another page: the item moves to that page, under the pointer (batch 2 item 4), looking on the screen
  // as it did (owner 2026-12-12, item 3: the pages may be turned differently). Page points turn with the page as
  // shown (shown = R(rot)·page), so between a page turned by r1 and one turned by r2 a vector turns by Δ=r1−r2: the
  // grab offset turns by Δ about the drop point and a box's angle grows by Δ; a line's ends, ink and a polyline's
  // points turn with it about the same point (their angle stays, as their points already carry the turn).
  if(moved&&!resizing&&ev?.type==='pointerup'){
   const sheet=sheetAt(ev.clientX,ev.clientY),j=sheet?Number(sheet.dataset.index):i,to=S.pages[j];
   if(j!==i&&to){
    const p=pointOf(ev,j),delta=(((entry.rot-to.rot)%360)+360)%360,a=delta*Math.PI/180,c=Math.round(Math.cos(a)),sn=Math.round(Math.sin(a));
    const at=q=>{const ox=q[0]-start.x,oy=q[1]-start.y;return [p.x+ox*c-oy*sn,p.y+ox*sn+oy*c]};
    const pointy=LINE_TOOLS.includes(item.type)||item.type==='ink'||item.type==='polyline';
    [item.x,item.y]=at([orig.x,orig.y]);
    if(LINE_TOOLS.includes(item.type))[item.x2,item.y2]=at([orig.x2,orig.y2]);
    if(item.type==='ink')item.strokes=orig.strokes.map(st=>st.map(at));
    if(item.type==='polyline')item.points=orig.points.map(at);
    if(delta&&!pointy){let ang=(Number(orig.angle)||0)+delta;ang=((ang%360)+360)%360;if(ang>180)ang-=360;item.angle=ang}
    keepOnPage(to,item,box0.w,box0.h);
    entry.items.splice(entry.items.indexOf(item),1);to.items.push(item);S.sel={page:j,index:to.items.length-1};S.current=j;
    changed();drawItems(i);drawItems(j);showFormatBar();return;
   }
  }
  if(moved&&outOf&&!resizing)keepOnPage(entry,item,box0.w,box0.h);
  if(moved){changed();drawItems(i);showFormatBar();return}
  if(item.type==='text'&&(wasSelected||S.tool==='text')){editText(i,k);return}
  drawItems(i);showFormatBar();
 };
 addEventListener('pointermove',move);addEventListener('pointerup',up);addEventListener('pointercancel',up);
 drawItems(i);
}
function withItem(i,k,orig){const pages=JSON.parse(JSON.stringify(S.pages));pages[i].items[k]=orig;return pages}
// A text box being typed into: plain text, each line in its own direction (unicode-bidi: plaintext).
function editText(i,k,fresh=false){
 const item=S.pages[i].items[k];if(!item)return;
 S.sel={page:i,index:k};
 const layer=document.querySelector('.kpdf-layer[data-index="'+i+'"]');
 const s=scaleOf();
 const before=fresh?null:JSON.stringify(S.pages);
 S.editing={page:i,index:k,item,before,fresh};
 drawItems(i);
 const el=itemEl(item,i,k,s);el.classList.add('is-selected');
 for(const x of el.querySelectorAll('.kpdf-handle'))x.remove();
 el.setAttribute('contenteditable','plaintext-only');el.setAttribute('role','textbox');el.setAttribute('aria-multiline','true');el.setAttribute('aria-label',t('pdfToolText'));el.dir='auto';
 S.editing.el=el;layer.append(el);
 el.addEventListener('input',()=>{item.text=el.innerText.replace(/\n$/,'');item.w=el.offsetWidth/scaleOf();placeFormatBar()});
 el.addEventListener('keydown',ev=>{if(ev.key==='Escape'){ev.preventDefault();commitText();if(S.tool==='text')setTool('select')}
  // The zoom keys pass through to the document handler even while typing (it handles them before its typing check).
  if((ev.ctrlKey||ev.metaKey)&&['=','+','-','0'].includes(ev.key))return;
  ev.stopPropagation()});
 el.addEventListener('blur',()=>setTimeout(()=>{if(S.editing&&S.editing.el===el&&document.activeElement!==el&&!document.activeElement?.closest('.kpdf-props,.kpdf-menu,.kpdf-color,.kpdf-ctxbar,.kpdf-dialog'))commitText()},0));
 el.focus();
 const range=document.createRange();range.selectNodeContents(el);range.collapse(false);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
 showFormatBar();
}
function commitText(){
 const ed=S.editing;if(!ed)return;
 S.editing=null;
 const item=ed.item,i=ed.page,list=S.pages[i].items,k=list.indexOf(item);
 item.text=String(item.text||'').replace(/\u00a0/g,' ');
 if(ed.el){item.w=Math.max(item.w||0,ed.el.offsetWidth/scaleOf()-0)}
 if(!item.text.trim()){if(k>=0)list.splice(k,1);S.sel=null;
  // Emptying an existing box deletes it: one undo step brings the text back. A fresh box that was
  // never filled leaves nothing to undo, so its creation step is dropped instead.
  if(ed.fresh)S.undo.pop();
  else if(ed.before){S.undo.push({state:JSON.stringify({pages:JSON.parse(ed.before),values:S.values}),changed:[...S.changed]});if(S.undo.length>200)S.undo.shift();S.redo=[]}}
 else if(!ed.fresh&&ed.before&&ed.before!==JSON.stringify(S.pages)){S.undo.push({state:JSON.stringify({pages:JSON.parse(ed.before),values:S.values}),changed:[...S.changed]});S.redo=[]}
 ed.el?.remove();
 drawItems(i);changed();
 if(!S.sel)hideFormatBar();
}
function deleteSelected(){
 if(!S.sel)return;const {page,index}=S.sel;if(S.editing){S.editing.el?.remove();S.editing=null}
 pushUndo();S.pages[page].items.splice(index,1);S.sel=null;drawItems(page);hideFormatBar();changed();
}
function deselect(){if(S.editing)commitText();if(!S.sel)return;const page=S.sel.page;S.sel=null;hideFormatBar();drawItems(page)}
function selectedItem(){return S.sel?S.pages[S.sel.page]?.items[S.sel.index]||null:null}

// ---------------------------------------------------------------------------------------------- format bar
// ---------------------------------------------------------------------------------------------- properties panel
// The floating format bar is gone (owner 2026-12-10, hark/pdf-editor): the current tool's options and the
// selected item's properties live in a docked panel beside the paper, always in view. showFormatBar and
// hideFormatBar stay as names, so every old call site now refreshes the panel instead of a floating bar.
function showFormatBar(){refreshProps()}
function hideFormatBar(){refreshProps()}
// The options bar (Sami 2026-12-13, his final decision, overriding PDF24's bar above the selection): a floating pill
// that never follows the selection. Selecting, moving, resizing or typing in an item never moves it; only its own grip
// does, and where it was put is kept (kpdf.propsPos). Until then it sits in the top corner of the page area at the
// reading end (left in Arabic, right in English), off the page's start.
function placeFormatBar(){
 const box=$('#kpdfProps'),body=document.querySelector('.kpdf-body'),main=$('#kpdfMain');
 if(!box||!body||!main||body.classList.contains('no-props'))return;
 const saved=floatSaved('propsPos');
 if(saved){floatPut(box,floatAt(box,saved),false);return}
 const b=body.getBoundingClientRect(),m=main.getBoundingClientRect(),rtl=document.documentElement.dir==='rtl';
 const x=rtl?m.left-b.left+12:m.right-b.left-12-box.offsetWidth;
 floatPut(box,{x,y:m.top-b.top+12},false);
}
// Duplicate (PDF24's bar): a copy a little down and to the side, selected, one undo step.
function duplicateSelected(){
 const item=selectedItem();if(!item||S.readOnly)return;
 const {page}=S.sel,copy=JSON.parse(JSON.stringify(item));shiftItem(copy,12,12);
 addItem(page,copy);drawItems(page);changed();showFormatBar();
}
// × on the bar: nothing selected any more.
function closeFormatBar(){if(S.editing)commitText();S.sel=null;drawItems(S.current||0);for(let i=0;i<S.pages.length;i++)drawItems(i);refreshProps()}
// The properties panel (review 2026-12-12, Sami: «the order of the tool properties»; design reference part B§2, the
// same panel component as the picture editor, KinanEditorTools.propsKit in ui/editor-tools.js). It shows only when
// there is something to set: the selected item, or a placing tool with options (Acrobat/Edge, Excalidraw: the panel
// follows the selection). With the pointer or the hand and nothing selected it folds away (no «this tool puts no
// colour» line). One section, named for the item or the tool, in a fixed order: colour (the stroke for shapes and
// lines) with the width and the line style, then the fill, then the opacity, then text, picture and date settings,
// and «delete» last, set apart as the destructive action. Every row says its current value and has its control beside
// it (chips for widths and sizes, icon choices for the line style and the fill, a slider with % for the opacity).
function propsContext(){
 if(S.readOnly)return null;
 const item=selectedItem();if(item)return {item,kind:item.type};
 if(['select','hand'].includes(S.tool))return null;
 return optionSpecs().length||!COLOURLESS.includes(S.tool)?{item:null,kind:S.tool}:null;
}
const WIDTHS=[1,2,4,8,16],MARK_SIZES=[10,12,14,16,20,24,32,48];
// The widths as line samples (each chip a line of its own width; its number stays its name).
function widthSamples(chips){for(const c of chips.querySelectorAll('.kx-props-chip')){const v=Number(c.textContent)||1;c.textContent='';c.classList.add('kpdf-wchip');c.dataset.kTip=c.title;
 c.append(h('span',{class:'kpdf-wline','aria-hidden':'true',style:{'--w':Math.min(10,Math.max(1,v*0.7))+'px'}}))}return chips}
const withTip=(el,label)=>{el.title=label;el.dataset.kTip=label;return el};
// The pill (Sami 2026-12-13: «too wide and inconsistent»; PDF24's bar): one row about 40px high. A shape shows its
// eight colours (the last any colour), five width samples and the opacity slider; a text box its font, size, bold,
// italic and colour. What is used less (line style, fill, the opacity as a number, mark size, alignment, picture and
// date settings, duplicate, delete) sits behind «⋯» in a small popover that opens inside the pill and stays open while
// its choices are made; Escape, a press outside it or another selection closes it.
function refreshProps(){
 const body=$('#kpdfPropsBody');if(!body)return;
 body.replaceChildren();applyPropsOpen();
 const ctx=propsContext(),item=ctx?.item||null;if(S.cropping&&S.cropping!==item)S.cropping=null;
 if(!ctx){S.propsMore=false;body.append(h('p',{class:'kpdf-muted','data-field':'tool-none',text:t('pdfPropsEmpty')}));refreshCtxBar();return}
 const kit=window.KinanEditorTools.propsKit(h,t,icon),kind=ctx.kind;
 const moreFor=item||kind;if(S.propsMoreFor!==moreFor){S.propsMore=false;S.propsMoreFor=moreFor}
 const apply=fn=>{if(!item)return;pushUndo();fn(item);if(S.editing&&S.editing.item===item){const el=S.editing.el,s=scaleOf();el.style.fontFamily=fontFamilyCss(item);el.style.fontSize=item.size*s+'px';el.style.color=cssColour(item.color);el.style.fontWeight=item.bold?'700':'';el.style.fontStyle=item.italic?'italic':'';el.style.textAlign=item.align==='start'?'start':item.align}drawItems(S.sel.page);changed();if(S.editing&&S.editing.item===item)S.editing.el.focus();refreshProps()};
 const name=TOOLS[kind]?t(TOOLS[kind][1]):t('pdfPropsItem');
 body.append(h('h3',{class:'kpdf-prop-sec kx-props-title',text:name}));
 const main=[],more=[],grp=(...els)=>h('div',{class:'kpdf-pill-grp'},...els.filter(Boolean));
 const isText=kind==='text'||kind==='stamp';let opacityRow=null;
 const swatchRow=(withPicker)=>{
  const cur=item?item.color:toolColour(),sw=h('div',{class:'kpdf-prop-swatches'});
  for(const n of SWATCHES){const rgb=rgbOf(n),on=!!cur&&rgb.every((v,j)=>Math.abs(v-cur[j])<.01);
   sw.append(h('button',{type:'button',class:'kpdf-swatch','data-swatch':n,style:{'--sw':'var('+swatchVar[n]+')'},'aria-pressed':String(on),'aria-label':t(SWATCH_LABEL[n]),title:t(SWATCH_LABEL[n]),
    onclick:()=>{S.rgb=rgbOf(n);if(item)apply(x=>{x.color=rgbOf(n)});else{syncToolColour();refreshProps()}}}))}
  if(withPicker)sw.append(pickerBtn());
  return sw;
 };
 const pickerBtn=(onPick=rgb=>{S.rgb=rgb;apply(x=>{x.color=rgb})})=>item?colourButton(item.color,t('pdfPropCustomColour'),'colour',btn=>colours.open(btn,{value:item.color,onPick}))
  :colourButton(toolColour(),t('pdfPropCustomColour'),'tool-colour',openToolColour);
 // --- colour
 if(item?(!['whiteout','highlight','image'].includes(kind)):!COLOURLESS.includes(kind)&&kind!=='highlight'){
  if(isText){main.push(grp(pickerBtn()));more.push(kit.row(t('pdfPropColour'),null,swatchRow(false)))}
  else main.push(grp(swatchRow(true)));
 }else if(kind==='highlight')main.push(grp(pickerBtn(rgb=>{S.hl=rgb;apply(x=>{x.color=rgb})})));
 // --- text: font, size, bold, italic (in the pill); the font search and alignment behind «⋯»
 if(item&&isText){
  const fontSel=h('select',{class:'kpdf-font','aria-label':t('pdfFmtFont'),title:t('pdfFmtFont'),'data-act':'font',dir:'ltr',
   onchange:e=>{const fam=S.fonts.families.find(f=>f.family===e.target.value);if(!fam)return;S.font=fam.family;apply(x=>{x.font=fam.regular;x.fontBold=fam.bold||''});noteFontScript(fam,item)}});
  fillFontOptions(fontSel,item);
  const fontSearch=h('input',{type:'search',class:'kpdf-font-search','aria-label':t('pdfFontSearch'),placeholder:t('pdfFontSearch'),value:S.fontQuery||''});
  fontSearch.addEventListener('input',()=>{S.fontQuery=fontSearch.value;fillFontOptions(fontSel,item)});
  // The size is a number the mouse wheel changes (its title says so); Alt + wheel on the text does the same.
  const sizeInput=h('input',{type:'number',class:'kpdf-size','aria-label':t('pdfFmtSize'),title:t('pdfSizeWheel')+' — '+t('pdfAltWheelSize'),min:'4',max:'400',step:'1',value:String(Math.round(item.size)),'data-act':'size'});
  sizeInput.addEventListener('change',()=>{const v=Math.max(4,Math.min(400,Number(sizeInput.value)||S.size));S.size=v;apply(x=>{x.size=v})});
  sizeInput.addEventListener('wheel',e=>{e.preventDefault();const v=Math.max(4,Math.min(400,Math.round(item.size)+(e.deltaY<0?1:-1)));S.size=v;apply(x=>{x.size=v})},{passive:false});
  const styleBtns=[ib('bold',t('pdfFmtBold'),()=>{S.bold=!item.bold;apply(x=>{x.bold=!x.bold})},{pressed:String(!!item.bold),act:'bold'})];
  if(kind==='text')styleBtns.push(ib('italic',t('pdfFmtItalic'),()=>{S.italic=!item.italic;apply(x=>{if(x.italic)delete x.italic;else x.italic=true})},{pressed:String(!!item.italic),act:'italic'}));
  main.unshift(grp(fontSel,sizeInput),grp(...styleBtns));
  more.push(kit.row(t('pdfFontSearch'),null,fontSearch));
  if(kind==='text')more.push(kit.row(t('pdfPropText'),null,h('div',{class:'kpdf-prop-btns'},
   ib('align-right',t('pdfFmtAlignRight'),()=>{S.align='right';apply(x=>{x.align='right'})},{pressed:String(item.align==='right'),act:'align-right'}),
   ib('align-center',t('pdfFmtAlignCenter'),()=>{S.align='center';apply(x=>{x.align='center'})},{pressed:String(item.align==='center'),act:'align-center'}),
   ib('align-left',t('pdfFmtAlignLeft'),()=>{S.align='left';apply(x=>{x.align='left'})},{pressed:String(item.align==='left'),act:'align-left'}))));
  if(kind==='text'&&item.date)more.push(kit.row(t('pdfDateForm'),null,optBtn('date-stamp',t('pdfDateForm'),'fmt-date',b=>dateMenu(b,true))));
  if(S.docFonts===null&&!S.docFontsLoading)void docFonts().then(()=>{if(selectedItem()===item)refreshProps()});
 }else if(!item&&kind==='date')main.push(grp(optBtn('date-stamp',t('pdfDateForm'),'opt-date',dateMenu)));
 // --- width samples
 if(STROKE_TOOLS.includes(kind)){
  const w=item?.width??S.opts.width,unit=v=>t('pdfUnitPt',{'العدد':v,n:v});
  main.push(grp(widthSamples(kit.chips(WIDTHS,w,unit,v=>setOpt('width',v),'width'))));
 }
 // --- opacity: the slider in the pill (not for text), the number behind «⋯»
 if(item?!['whiteout','highlight'].includes(kind):!['select','hand','eraser','whiteout','highlight','marker','text','date','signature'].includes(kind)){
  const o=Math.round((item?.opacity??S.opts.opacity??1)*100);
  if(!isText){const sl=kit.slider({min:10,max:100,step:5,value:o,fmt:v=>v+'%',act:'opacity',label:t('pdfOptOpacity')+' '+o+'%',change:v=>setOpt('opacity',v/100)});
   sl.el.title=t('pdfOptOpacity')+' '+o+'%';main.push(grp(sl.el))}
  const num=h('input',{type:'number',class:'kpdf-size kpdf-opacity-num','data-act':'opacity-num','aria-label':t('pdfOptOpacity')+' %',min:'10',max:'100',step:'5',value:String(o)});
  num.addEventListener('change',()=>setOpt('opacity',Math.max(10,Math.min(100,Number(num.value)||100))/100));
  opacityRow=kit.row(t('pdfOptOpacity')+' %',null,num);
 }
 // --- picture: a quarter turn and the crop, in the pill
 if(item&&kind==='image'){const b=ib('rotate-page',t('pdfImageRotate'),()=>apply(x=>turnQuarter(x,S.pages[S.sel.page])),{act:'rotate'});b.dataset.kTip=t('pdfImageRotate');
  const c=ib('crop',t('pdfImageCrop'),()=>{S.cropping=S.cropping===item?null:item;drawItems(S.sel.page);refreshProps()},{act:'crop',pressed:String(S.cropping===item)});c.dataset.kTip=t('pdfImageCrop');
  main.push(grp(b,c))}
 // --- behind «⋯»: line style, fill, mark size
 if(DASH_TYPES.includes(kind)){
  const d=(item?item.dash:S.opts.dash)||null,list=[[null,'mark-dash','pdfOptDashSolid','solid'],['dashed','line-dashed','pdfOptDashDashed','dashed'],['dotted','line-dotted','pdfOptDashDotted','dotted']];
  more.push(kit.row(t('pdfOptDash'),t(list.find(x=>x[0]===d)?.[2]||'pdfOptDashSolid'),kit.segmented(list.map(([value,ic,label,act])=>({value,icon:ic,label:t(label),act:'dash-'+act})),d,v=>setOpt('dash',v))));
 }
 if(FILL_TOOLS.includes(kind)){
  const f=item?item.fill:S.opts.fill,stroke=item?item.color:toolColour();
  const same=f==='same'||(Array.isArray(f)&&!!stroke&&f.every((v,j)=>Math.abs(v-stroke[j])<.01)),state=!f?'none':same?'same':'pick';
  // the fill's colour picker opens from the colour picker icon (owner 2026-12-13 15:04: it showed the sliders)
  const pick=btn=>colours.open(btn,{value:Array.isArray(f)?f:toolColour(),title:t('pdfOptFill'),onPick:rgb=>setOpt('fill',rgb)});
  const seg=kit.segmented([{value:'none',icon:'close',label:t('pdfOptFillNone'),act:'fill-none'},{value:'same',icon:'fill',label:t('pdfOptFillSame'),act:'fill-same'},{value:'pick',icon:'color-picker',label:t('pdfOptFillColour'),act:'fill-pick'}],state,
   v=>{if(v==='pick')pick(seg.querySelector('[data-act="fill-pick"]'));else setOpt('fill',v==='none'?null:'same')});
  if(Array.isArray(f))seg.append(h('span',{class:'kpdf-prop-fill',style:{'--sw':cssColour(f)},'aria-hidden':'true'}));
  more.push(kit.row(t('pdfOptFill'),t(state==='none'?'pdfOptFillNone':state==='same'?'pdfOptFillSame':'pdfOptFillColour'),seg));
 }
 if(MARK_TOOLS.includes(kind)){const m=item?.w??S.markSize,unit=v=>t('pdfUnitPt',{'العدد':v,n:v});
  more.push(kit.row(t('pdfOptSize'),unit(m),kit.chips(MARK_SIZES,m,unit,v=>setOpt('markSize',v),'size')))}
 if(opacityRow)more.push(opacityRow);
 // --- duplicate, delete (set apart, last) and ×
 if(item)more.push(h('div',{class:'kpdf-prop-btns kpdf-prop-actions'},
  ib('duplicate',t('pdfDuplicate'),duplicateSelected,{act:'duplicate'}),withTip(kit.danger(t('pdfFmtDelete'),deleteSelected),t('pdfFmtDelete')),ib('close',t('close'),closeFormatBar,{act:'bar-close'})));
 for(const g of main)body.append(g);
 if(more.length){
  const open=!!S.propsMore,label=t('pdfPropsMore');
  const btn=h('button',{type:'button',class:'k-ib kpdf-props-more','data-act':'props-more','aria-label':label,title:label,'data-k-tip':label,'aria-haspopup':'dialog','aria-expanded':String(open),'aria-pressed':String(open),
   html:icon('more',18),onclick:()=>{S.propsMore=!S.propsMore;refreshProps()}});
  const pop=h('div',{class:'kpdf-props-pop',role:'dialog','aria-label':label},...more);pop.hidden=!open;
  body.append(grp(btn),pop);
 }
 placeFormatBar();
 placePropsPop();
 refreshCtxBar();
 syncObjects();
}
// The «⋯» popover opens under the pill, or above it when the pill sits low in the page area.
function placePropsPop(){
 const pop=document.querySelector('#kpdfProps .kpdf-props-pop'),box=$('#kpdfProps'),body=document.querySelector('.kpdf-body');
 if(!pop||pop.hidden||!box||!body)return;
 pop.classList.remove('is-up');const b=body.getBoundingClientRect(),r=pop.getBoundingClientRect();
 if(r.bottom>b.bottom-6)pop.classList.add('is-up');
}
function closePropsMore(){if(!S.propsMore)return false;S.propsMore=false;refreshProps();return true}
document.addEventListener('pointerdown',e=>{if(S.propsMore&&!e.target.closest?.('#kpdfProps,.kpdf-menu,.kpdf-color,.kpdf-colour-pop'))closePropsMore()},true);


// ---------------------------------------------------------------------------------------------- contextual bar
// PDF24's bar on the item (owner 2026-12-13, demo video 13:38, sheets 1-3): attached just above the selected item
// (below it, past the turn handle, when there is no room above) and following it while it is moved, resized or
// turned. A picture, stamp, signature, QR code or shape: opacity, comment, duplicate, delete, close. A text box while
// it is typed in: bold, italic, underline, strikethrough and colour swatches. A selected text box: swatches, opacity,
// size, font, bold, italic, underline, strikethrough, comment, duplicate, delete. The floating options pill
// (kpdf.propsPos) stays as it is; this bar is drawn by the selection, never moved by hand.
const CTX_SWATCHES=['ink','red','orange','yellow','green','blue'];
const textDeco=item=>[item.underline&&'underline',item.strike&&'line-through'].filter(Boolean).join(' ')||'none';
function ctxApply(item,fn){
 const ed=S.editing;
 if(ed&&ed.item===item){fn(item);const el=ed.el,s=scaleOf();el.style.fontFamily=fontFamilyCss(item);el.style.fontSize=item.size*s+'px';el.style.color=cssColour(item.color||[0,0,0]);
  el.style.fontWeight=item.bold?'700':'';el.style.fontStyle=item.italic?'italic':'';el.style.textDecorationLine=textDeco(item);el.style.opacity=item.opacity!=null&&item.opacity<1?String(item.opacity):'';
  refreshProps();el.focus();return}
 if(!S.sel)return;pushUndo();fn(item);drawItems(S.sel.page);changed();refreshProps();
}
function ctxBtn(name,label,act,run,pressed){const b=ib(name,label,run,{act,pressed:pressed==null?undefined:String(!!pressed)});b.dataset.kTip=label;return b}
function ctxStyleBtns(item){
 return [ctxBtn('bold',t('pdfFmtBold'),'ctx-bold',()=>ctxApply(item,x=>{x.bold=!x.bold}),item.bold),
  ctxBtn('italic',t('pdfFmtItalic'),'ctx-italic',()=>ctxApply(item,x=>{if(x.italic)delete x.italic;else x.italic=true}),item.italic),
  ctxBtn('mark-underline',t('pdfFmtUnderline'),'ctx-underline',()=>ctxApply(item,x=>{if(x.underline)delete x.underline;else x.underline=true}),item.underline),
  ctxBtn('mark-strike',t('pdfFmtStrike'),'ctx-strike',()=>ctxApply(item,x=>{if(x.strike)delete x.strike;else x.strike=true}),item.strike)];
}
function ctxSwatches(item){
 const row=h('div',{class:'kpdf-ctx-swatches',role:'radiogroup','aria-label':t('pdfPropColour')});
 for(const n of CTX_SWATCHES){const rgb=rgbOf(n),on=!!item.color&&rgb.every((v,j)=>Math.abs(v-item.color[j])<.01);
  row.append(h('button',{type:'button',class:'kpdf-swatch','data-swatch':n,role:'radio','aria-checked':String(on),'aria-pressed':String(on),style:{'--sw':'var('+swatchVar[n]+')'},'aria-label':t(SWATCH_LABEL[n]),title:t(SWATCH_LABEL[n]),'data-k-tip':t(SWATCH_LABEL[n]),
   onclick:()=>{S.rgb=rgb;ctxApply(item,x=>{x.color=rgbOf(n)})}}))}
 return row;
}
function ctxOpacity(item){
 const o=Math.round((item.opacity??1)*100),label=t('pdfOptOpacity');
 const r=h('input',{type:'range',class:'kx-props-range kpdf-ctx-range',min:'10',max:'100',step:'5',value:String(o),'data-act':'ctx-opacity','aria-label':label+' '+o+'%',title:label+' '+o+'%','data-k-tip':label});
 r.addEventListener('input',()=>{const el=S.editing?.item===item?S.editing.el:document.querySelector('.kpdf-item.is-selected');if(el)el.style.opacity=String(Number(r.value)/100)});
 r.addEventListener('change',()=>{const v=Math.max(10,Math.min(100,Number(r.value)||100))/100;ctxApply(item,x=>{if(v>=1)delete x.opacity;else x.opacity=v})});
 return h('div',{class:'kpdf-ctx-slider'},r);
}
function ctxComment(item){
 return ctxBtn('sticky-note',item.comment?t('pdfCtxCommentEdit'):t('pdfCtxComment'),'ctx-comment',()=>void commentDialog(item),!!item.comment);
}
async function commentDialog(item){
 if(dialogs.isOpen())return;
 const text=h('textarea',{class:'kpdf-save-name','data-field':'comment-text',rows:'4',maxlength:'2000',dir:'auto',placeholder:t('pdfCtxCommentHint'),'aria-label':t('pdfCtxComment')});text.value=item.comment||'';
 const buttons=[{id:'cancel',label:t('cancel')}];if(item.comment)buttons.push({id:'remove',label:t('pdfCtxCommentRemove'),danger:true});buttons.push({id:'save',label:t('pdfCtxCommentSave'),primary:true});
 setTimeout(()=>text.focus(),0);
 const answer=await dialogs.ask({name:'comment',title:t('pdfCtxCommentTitle'),body:h('div',{class:'kpdf-dialog-body'},text),cancel:'cancel',buttons});
 if(answer==='save'){const v=text.value.trim().slice(0,2000);ctxApply(item,x=>{if(v)x.comment=v;else delete x.comment})}
 else if(answer==='remove')ctxApply(item,x=>{delete x.comment});
}
function refreshCtxBar(){
 const body=document.querySelector('.kpdf-body');let bar=document.querySelector('.kpdf-ctxbar');
 const item=S.readOnly?null:selectedItem();
 if(!body||!item||S.cropping===item){bar?.remove();return}
 if(!bar){bar=h('div',{class:'kpdf-ctxbar',role:'toolbar','aria-label':t('pdfCtxBar'),'data-follow':''});
  // a press on the bar keeps the text being typed focused and never reaches the page under it
  bar.addEventListener('mousedown',e=>{if(!e.target.closest('input,select,textarea'))e.preventDefault()});
  bar.addEventListener('pointerdown',e=>e.stopPropagation());body.append(bar)}
 const typing=!!(S.editing&&S.editing.item===item),kind=item.type,grp=(...els)=>h('div',{class:'kpdf-ctx-grp'},...els.filter(Boolean));
 bar.dataset.kind=typing?'typing':kind;bar.replaceChildren();
 const actions=()=>grp(ctxComment(item),ctxBtn('duplicate',t('pdfDuplicate'),'ctx-duplicate',duplicateSelected),ctxBtn('trash',t('pdfFmtDelete'),'ctx-delete',deleteSelected));
 if(typing){bar.append(grp(...ctxStyleBtns(item)),grp(ctxSwatches(item)))}
 else if(kind==='text'){
  const size=h('input',{type:'number',class:'kpdf-size','data-act':'ctx-size','aria-label':t('pdfFmtSize'),title:t('pdfFmtSize'),'data-k-tip':t('pdfFmtSize'),min:'4',max:'400',step:'1',value:String(Math.round(item.size))});
  size.addEventListener('change',()=>{const v=Math.max(4,Math.min(400,Number(size.value)||item.size));S.size=v;ctxApply(item,x=>{x.size=v})});
  const font=h('select',{class:'kpdf-font','data-act':'ctx-font','aria-label':t('pdfFmtFont'),title:t('pdfFmtFont'),dir:'ltr',
   onchange:e=>{const fam=S.fonts.families.find(f=>f.family===e.target.value);if(!fam)return;S.font=fam.family;ctxApply(item,x=>{x.font=fam.regular;x.fontBold=fam.bold||''});noteFontScript(fam,item)}});
  fillFontOptions(font,item);
  bar.append(grp(ctxSwatches(item)),grp(ctxOpacity(item)),grp(size,font),grp(...ctxStyleBtns(item)),actions());
 }else{
  bar.append(...(['whiteout','highlight'].includes(kind)?[]:[grp(ctxOpacity(item))]),actions(),grp(ctxBtn('close',t('close'),'ctx-close',closeFormatBar)));
 }
 placeCtxBar();followCtx();
}
// Follows the item every frame while it is selected (moved, resized, turned, scrolled or zoomed).
let ctxRaf=0;
function followCtx(){cancelAnimationFrame(ctxRaf);const step=()=>{if(!document.querySelector('.kpdf-ctxbar'))return;placeCtxBar();ctxRaf=requestAnimationFrame(step)};ctxRaf=requestAnimationFrame(step)}
function placeCtxBar(){
 const bar=document.querySelector('.kpdf-ctxbar'),body=document.querySelector('.kpdf-body'),main=$('#kpdfMain');if(!bar||!body||!main)return;
 const el=(S.editing&&S.editing.el)||document.querySelector('.kpdf-item.is-selected');
 const b=body.getBoundingClientRect(),m=main.getBoundingClientRect();
 if(!el){bar.style.visibility='hidden';return}
 const r=el.getBoundingClientRect(),bw=bar.offsetWidth,bh=bar.offsetHeight,gap=10,below=26;
 if(r.bottom<m.top||r.top>m.bottom||r.right<m.left||r.left>m.right){bar.style.visibility='hidden';return}
 // above the item; below it (past the turn handle) when there is no room above or the floating pill is there: the
 // pill is never covered (it is drawn over this bar anyway, so its grip always answers)
 const pill=$('#kpdfProps'),pr=pill&&!document.querySelector('.kpdf-body.no-props')?pill.getBoundingClientRect():null;
 const hits=(x,y)=>!!pr&&pr.width>0&&x<pr.right&&x+bw>pr.left&&y<pr.bottom&&y+bh>pr.top;
 let x=Math.max(m.left+6,Math.min(m.right-bw-6,r.left+r.width/2-bw/2)),y=r.top-gap-bh;
 const below_=y<m.top+4||hits(x,y);bar.classList.toggle('is-below',below_);if(below_)y=r.bottom+below;
 y=Math.max(m.top+4,Math.min(m.bottom-bh-4,y));
 const tx=Math.round(x-b.left),ty=Math.round(y-b.top),v=tx+','+ty;
 if(bar.dataset.at!==v){bar.dataset.at=v;bar.style.transform='translate('+tx+'px,'+ty+'px)'}
 bar.style.visibility='';
}

// ---------------------------------------------------------------------------------------------- form fields
async function readFields(pdf=S.pdf){
 // Read into a list of its own and put in place at the end: it may run after the first page is drawn (afterOpen),
 // and a document opened meanwhile keeps its own fields.
 const fields=[];
 for(let i=0;i<S.pages.length;i++){
  const entry=S.pages[i];if(entry.src==null)continue;
  if(S.pdf!==pdf)return;
  const page=await pdf.getPage(entry.src+1);
  const vp=page.getViewport({scale:1});
  let annots=[];try{annots=await page.getAnnotations({intent:'display'})}catch{}
  for(const a of annots){
   if(a.subtype!=='Widget'||!a.fieldName||a.hidden)continue;
   let type=null;
   if(a.fieldType==='Tx')type='text';else if(a.fieldType==='Btn'&&a.checkBox)type='checkbox';else if(a.fieldType==='Btn'&&a.radioButton)type='radio';else if(a.fieldType==='Ch')type='choice';
   if(!type)continue;
   const [x1,y1]=vp.convertToViewportPoint(a.rect[0],a.rect[1]),[x2,y2]=vp.convertToViewportPoint(a.rect[2],a.rect[3]);
   const f={name:a.fieldName,label:a.alternativeText||a.fieldName,type,src:entry.src,x:Math.min(x1,x2),y:Math.min(y1,y2),w:Math.abs(x2-x1),h:Math.abs(y2-y1),
    multiline:!!a.multiLine,align:a.textAlignment===1?'center':a.textAlignment===2?'right':'start',daSize:Number(a.defaultAppearanceData?.fontSize)||0,
    required:!!(a.fieldFlags&2),readOnly:!!a.readOnly||!!(a.fieldFlags&1),exportValue:a.exportValue||a.buttonValue||'On',options:(a.options||[]).map(o=>({value:o.exportValue,label:o.displayValue})),maxLen:a.maxLen||0,combo:!!a.combo};
   fields.push(f);
   if(!(f.name in S.values)){
    if(type==='checkbox')S.values[f.name]=!!a.fieldValue&&a.fieldValue!=='Off';
    else if(type==='radio')S.values[f.name]=a.fieldValue&&a.fieldValue!=='Off'?String(a.fieldValue):'';
    else if(type==='choice'){const v=Array.isArray(a.fieldValue)?a.fieldValue[0]:a.fieldValue;const o=f.options.find(x=>x.value===v||x.label===v);S.values[f.name]=o?o.label:String(v||'')}
    else S.values[f.name]=String(a.fieldValue||'');
   }
  }
 }
 if(S.pdf===pdf)S.fields=fields;
}
function fieldSize(f){
 if(f.multiline)return f.daSize>0&&f.daSize<=16?f.daSize:11;
 return f.daSize>0&&f.daSize<=f.h*0.8?f.daSize:Math.max(6,Math.min(14,f.h*0.62));
}
function drawFields(i){
 const layer=document.querySelector('.kpdf-layer[data-index="'+i+'"]');const entry=S.pages[i];
 if(!layer||entry.src==null)return;
 for(const el of layer.querySelectorAll('.kpdf-field'))el.remove();
 const s=scaleOf();const famCss=fontFamilyCss({font:currentFont().font});
 for(const f of S.fields.filter(x=>x.src===entry.src)){
  const v=S.values[f.name];let el;
  const pos={left:f.x*s+'px',top:f.y*s+'px',width:f.w*s+'px',height:f.h*s+'px'};
  const set=value=>{if(S.values[f.name]===value)return;pushUndo();S.values[f.name]=value;S.changed.add(f.name);changed();
   for(const twin of document.querySelectorAll('.kpdf-field[data-field="'+CSS.escape(f.name)+'"]'))if(twin!==el)syncField(twin,value);
   if(S.panel==='fields')updateFieldsPanel()};
  if(f.type==='text'){
   el=f.multiline?h('textarea',{}):h('input',{type:'text'});
   el.value=String(v??'');el.dir='auto';
   if(f.maxLen)el.maxLength=f.maxLen;
   if(f.date)el.placeholder=t('pdfFieldDateHint');
   el.style.fontSize=fieldSize(f)*s+'px';el.style.textAlign=f.align==='start'?'start':f.align;
   el.addEventListener('change',()=>set(el.value));
   el.addEventListener('input',()=>{el.classList.toggle('is-filled',!!el.value.trim())});
  }else if(f.type==='checkbox'||f.type==='radio'){
   el=h('button',{type:'button',role:f.type==='checkbox'?'checkbox':'radio'});
   el.classList.add('is-check');if(f.type==='radio')el.classList.add('is-radio');
   syncField(el,v,f);
   el.addEventListener('click',()=>{if(f.readOnly||S.readOnly)return;const nv=f.type==='checkbox'?!S.values[f.name]:(S.values[f.name]===f.exportValue?'':f.exportValue);set(nv);syncField(el,nv,f)});
  }else{
   el=h('select',{});el.append(h('option',{value:'',text:''}));
   for(const o of f.options)el.append(h('option',{value:o.label,text:o.label}));
   el.value=String(v??'');el.style.fontSize=fieldSize(f)*s+'px';
   el.addEventListener('change',()=>set(el.value));
  }
  el.classList.add('kpdf-field');el.dataset.field=f.name;if(f.type==='radio')el.dataset.export=f.exportValue;
  if(f.type==='text'||f.type==='choice')el.classList.toggle('is-filled',!!String(v??'').trim());
  el.setAttribute('aria-label',f.label||f.name);if(f.required)el.setAttribute('aria-required','true');
  el.style.fontFamily=famCss;
  for(const [k,val] of Object.entries(pos))el.style[k]=val;
  if(f.readOnly||S.readOnly)el.disabled=true;
  el.addEventListener('focus',()=>{S.current=i;for(const row of document.querySelectorAll('.kpdf-frow'))row.classList.toggle('is-current',row.dataset.field===f.name)});
  layer.append(el);
 }
}
function syncField(el,value,f){
 f=f||S.fields.find(x=>x.name===el.dataset.field);
 if(el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.tagName==='SELECT'){el.value=String(value??'');return}
 const on=f?.type==='checkbox'?!!value:value===el.dataset.export||value===f?.exportValue&&!el.dataset.export;
 el.setAttribute('aria-checked',String(!!on));el.classList.toggle('is-filled',!!on);
 setMarkup(el,on?(f?.type==='radio'?'<span class="kpdf-dot"></span>':'<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>'):'');
}
function updateFieldsPanel(){const list=$('#kpdfPanelBody');if(!list)return;const focused=document.activeElement;fillPanel();if(focused&&document.contains(focused))focused.focus()}
function focusField(name){
 const f=S.fields.find(x=>x.name===name);if(!f)return;
 const i=S.pages.findIndex(e=>e.src===f.src);if(i<0)return;
 scrollToPage(i);
 setTimeout(()=>{const el=document.querySelector('.kpdf-field[data-field="'+CSS.escape(name)+'"]');el?.scrollIntoView({block:'center'});el?.focus()},30);
}

// ---------------------------------------------------------------------------------------------- page operations
function targetPages(){return S.selPages.size?[...S.selPages].sort((a,b)=>a-b):[S.current]}
function rotatePages(){pushUndo();for(const i of targetPages()){const e=S.pages[i];e.rot=(e.rot+90)%360}afterPages()}
// one page from its card (PDF24): by 90 (right) or 270 (left), without selecting it first
function rotatePage(i,by){const e=S.pages[i];if(!e||S.readOnly)return;pushUndo();e.rot=(e.rot+by)%360;afterPages()}
function deletePage(i){
 if(S.readOnly||S.pages.length<2||!S.pages[i])return;
 pushUndo();S.pages.splice(i,1);S.selPages.clear();S.current=Math.min(S.current>i?S.current-1:S.current,S.pages.length-1);afterPages();toast(t('pdfPagesDeleted',{'العدد':1,n:1}));
}
function insertBlankAt(at){
 if(S.readOnly)return;const ref=S.pages[Math.max(0,Math.min(S.pages.length-1,at-1))];
 placePages([{src:null,w:ref?.w||595.28,h:ref?.h||841.89,rot:0,items:[]}],at);
}
// «+»: a PDF (its pages chosen when it is one file alone) or pictures, inserted at this place
async function insertFilesAt(at){
 if(S.readOnly)return;
 const r=await api.pickFiles('pages',true).catch(()=>null);failedToast(r);if(!r?.files?.length)return;
 const pdfs=r.files.filter(f=>f.mime==='application/pdf'),images=r.files.filter(f=>f.mime!=='application/pdf');
 if(pdfs.length===1&&!images.length){const f=pdfs[0];const pick=await choosePages(f.bytes,f.name);if(pick)await insertPdfPages(f.bytes,at,pick);return}
 let where=at;for(const f of pdfs)where+=await insertPdfPages(f.bytes,where);
 if(images.length)await insertImagePages(fileBlobs(images),where);
}
function deletePages(){
 const del=new Set(targetPages());if(del.size>=S.pages.length)return;
 pushUndo();S.pages=S.pages.filter((_,i)=>!del.has(i));S.selPages.clear();S.current=Math.min(S.current,S.pages.length-1);afterPages();toast(t('pdfPagesDeleted',{'العدد':del.size,n:del.size}));
}
function insertBlank(){
 const at=S.current,ref=S.pages[at];pushUndo();
 S.pages.splice(at+1,0,{src:null,w:ref?.w||595.28,h:ref?.h||841.89,rot:0,items:[]});S.selPages=new Set([at+1]);S.current=at+1;afterPages();
}
// ---- The pages panel's insert list (item 9): a blank page, pages of another PDF (chosen), pictures as pages, other
// files of the same folder, a scan, and copies of the selected pages.
function pageInsertButton(){
 const b=h('button',{type:'button',class:'kpdf-btn kpdf-insert-btn','data-act':'insert-menu','aria-haspopup':'menu',title:t('pdfInsertPages'),disabled:S.readOnly,onclick:e=>insertMenu(e.currentTarget)},
  h('span',{html:icon('page-add',18)}).firstChild,h('span',{text:t('pdfInsert')}),h('span',{html:icon('chevron-down',14)}).firstChild);
 return b;
}
function insertMenu(anchor){
 const box=menu(anchor,[
  {icon:'page-add',label:t('pdfPageInsertBlank'),act:'insert',run:insertBlank},
  {icon:'pdf-editor',label:t('pdfInsertFromPdf'),act:'insert-pdf',run:()=>void insertFromPdf()},
  {icon:'image',label:t('pdfInsertImages'),act:'insert-images',run:()=>void insertImagesAsPages()},
  ...(S.hasFile?[{icon:'folder',label:t('pdfInsertFolder'),act:'insert-folder',run:()=>void insertFromFolder()}]:[]),
  {icon:'scanner',label:t('pdfScan'),act:'insert-scan',run:()=>void openScan()},
  '-',
  {icon:'duplicate',label:t('pdfPageDuplicate'),act:'duplicate',run:duplicatePages}]);
 box.dataset.menu='insert';
}
function failedToast(r){const f=r?.failed?.[0];if(f)toast(pictureMessage({key:f.messageKey,format:f.format}))}
const fileBlobs=files=>files.map(f=>Object.assign(new Blob([f.bytes],{type:f.mime}),{name:f.name}));
async function insertImagesAsPages(){
 const r=await api.pickFiles('images',true).catch(()=>null);failedToast(r);if(!r?.files?.length)return;
 await insertImagePages(fileBlobs(r.files),S.current+1);
}
async function insertFromPdf(){
 const r=await api.pickFiles('pdf',false).catch(()=>null);const f=r?.files?.[0];if(!f)return;
 const pick=await choosePages(f.bytes,f.name);if(pick)await insertPdfPages(f.bytes,S.current+1,pick);
}
// Which pages of another PDF: each a small picture to press (all chosen at first), «All» and «None».
async function choosePages(bytes,name){
 let doc;try{doc=await pdfjs.getDocument({...scanDecoders,data:bytes.slice(),isEvalSupported:false,enableXfa:false,stopAtErrors:false,password:''}).promise}catch(error){toast(t(/password/i.test(String(error?.name||error?.message))?'pdfInsertLocked':'pdfErrOpen'));return null}
 const n=doc.numPages,chosen=new Set([...Array(n).keys()]);
 const grid=h('div',{class:'kpdf-pick-grid','data-field':'pick-pages'});
 const count=h('span',{class:'kpdf-muted'});
 const sync=()=>{count.textContent=t('pdfPagesSelected',{'العدد':chosen.size,'الكل':n,n:chosen.size,total:n});for(const b of grid.children)b.setAttribute('aria-pressed',String(chosen.has(Number(b.dataset.page))));const ok=document.querySelector('.kpdf-dialog[data-dialog="pick-pages"] [data-answer="insert"]');if(ok)ok.disabled=!chosen.size};
 for(let i=0;i<n;i++)grid.append(h('button',{type:'button',class:'kpdf-pick-page','data-page':i,'aria-pressed':'true',onclick:()=>{chosen.has(i)?chosen.delete(i):chosen.add(i);sync()}},
  h('canvas',{width:1,height:1}),h('span',{text:String(i+1)})));
 const body=h('div',{class:'kpdf-dialog-body'},h('div',{class:'kpdf-pick-head'},count,
  h('button',{type:'button',class:'kpdf-btn','data-act':'pick-all',text:t('pdfPickAll'),onclick:()=>{for(let i=0;i<n;i++)chosen.add(i);sync()}}),
  h('button',{type:'button',class:'kpdf-btn','data-act':'pick-none',text:t('pdfPickNone'),onclick:()=>{chosen.clear();sync()}})),grid);
 sync();
 void (async()=>{for(let i=0;i<Math.min(n,80);i++){const c=grid.children[i]?.querySelector('canvas');if(!c||!document.contains(grid)&&i>0)break;
  try{const page=await doc.getPage(i+1);const base=page.getViewport({scale:1});const vp=page.getViewport({scale:Math.min(96/base.width,128/base.height)});c.width=Math.round(vp.width);c.height=Math.round(vp.height);await page.render({canvasContext:c.getContext('2d'),viewport:vp}).promise}catch{}}})();
 const answer=await dialogs.ask({name:'pick-pages',title:t('pdfPickPagesTitle',{'الاسم':name,name}),body,wide:true,cancel:'cancel',buttons:[{id:'cancel',label:t('cancel')},{id:'insert',label:t('pdfDropInsert'),primary:true}]});
 doc.destroy?.();
 return answer==='insert'&&chosen.size?[...chosen].sort((a,b)=>a-b):null;
}
// Other PDFs and pictures of the open file's folder: chosen with ticks, inserted in the list's order.
async function insertFromFolder(){
 const r=await api.folderFiles().catch(()=>null);
 if(!r?.ok){toast(t('pdfFolderNone'));return}
 if(!r.files.length){toast(t('pdfFolderEmpty'));return}
 const size=b=>b>=1048576?(b/1048576).toFixed(1)+' MB':Math.max(1,Math.round(b/1024))+' KB';
 const list=h('ul',{class:'kpdf-folder-list','data-field':'folder-files'});
 for(const f of r.files)list.append(h('li',{},h('label',{},h('input',{type:'checkbox',value:f.name}),h('span',{html:icon(f.kind==='pdf'?'pdf-editor':'image',18)}).firstChild,
  h('span',{class:'kpdf-recent-name',dir:'auto',text:f.name}),h('small',{class:'kpdf-muted',dir:'ltr',text:size(f.size)}))));
 const body=h('div',{class:'kpdf-dialog-body'},h('bdi',{class:'kpdf-save-path',dir:'ltr',text:r.folder}),list);
 const answer=await dialogs.ask({name:'folder',title:t('pdfInsertFolder'),body,wide:true,cancel:'cancel',buttons:[{id:'cancel',label:t('cancel')},{id:'insert',label:t('pdfDropInsert'),primary:true}]});
 if(answer!=='insert')return;
 const names=[...list.querySelectorAll('input:checked')].map(x=>x.value);if(!names.length)return;
 let at=S.current+1;
 for(const name of names){
  const got=await api.folderRead(name).catch(()=>null);failedToast(got);if(!got?.ok)continue;
  for(const f of got.files){
   if(f.mime==='application/pdf')at+=await insertPdfPages(f.bytes,at);
   else at+=await insertImagePages(fileBlobs([f]),at);
  }
 }
}
function duplicatePages(){
 const pick=targetPages();if(!pick.length)return;
 const copies=pick.map(i=>{const c=JSON.parse(JSON.stringify(S.pages[i]));for(const it of c.items)delete it.id;return c});
 const at=pick[pick.length-1]+1;pushUndo();S.pages.splice(at,0,...copies);
 S.selPages=new Set(copies.map((_,k)=>at+k));S.current=at;afterPages();scrollToPage(at);
}
// ---- Scanning (item 9): the scanners Windows knows (WIA), a session of pages (scan again, the document feeder when
// chosen, pictures from the computer), arranged in a strip, then one PDF (a new file, through KINAN's save dialog),
// pages of the open file, or one picture saved or inserted.
const rtl=()=>document.documentElement.dir==='rtl';
const SCAN_ERR={unsupported:'pdfScanNeedsWindows','no-wia':'pdfScanNoWia','no-device':'pdfScanNoDevice',busy:'pdfScanBusy','no-paper':'pdfScanNoPaper',timeout:'pdfScanFailed',failed:'pdfScanFailed','too-big':'pdfImageTooBig'};
async function openScan({images=[],at=null}={}){
 if(dialogs.isOpen())return;
 const pages=[];let selected=-1,devices=[],pending=false;
 const status=h('p',{class:'kpdf-muted kpdf-scan-status',role:'status','aria-live':'polite'});
 const device=h('select',{class:'kpdf-select','data-field':'scan-device','aria-label':t('pdfScanDevice')});
 const sel=(field,label,opts,value)=>h('label',{class:'kpdf-scan-opt'},h('span',{text:t(label)}),h('select',{class:'kpdf-select','data-field':field},...opts.map(([v,l])=>h('option',{value:v,selected:v===value,text:l}))));
 const dpi=sel('scan-dpi','pdfScanDpi',['150','200','300','600'].map(v=>[v,v]),'200');
 const colour=sel('scan-color','pdfScanColour',[['color',t('pdfScanColor')],['gray',t('pdfScanGray')],['bw',t('pdfScanBw')]],'color');
 const source=sel('scan-source','pdfScanSource',[['flatbed',t('pdfScanFlatbed')],['feeder',t('pdfScanFeeder')]],'flatbed');
 const strip=h('ol',{class:'kpdf-scan-list','data-field':'scan-pages'});
 const run=h('button',{type:'button',class:'kpdf-btn primary','data-act':'scan-run',disabled:true,onclick:()=>void doScan()},h('span',{html:icon('scanner',18)}).firstChild,h('span',{text:t('pdfScanRun')}));
 const attach=h('button',{type:'button',class:'kpdf-btn','data-act':'scan-attach',onclick:()=>void attachMore()},h('span',{html:icon('image',18)}).firstChild,h('span',{text:t('pdfScanAttach')}));
 const btn=id=>document.querySelector('.kpdf-dialog[data-dialog="scan"] [data-answer="'+id+'"]');
 const draw=()=>{
  strip.replaceChildren(...pages.map((p,i)=>h('li',{class:'kpdf-scan-page'+(i===selected?' is-selected':''),'data-index':i},
   h('button',{type:'button',class:'kpdf-scan-thumb','aria-pressed':String(i===selected),'aria-label':t('pdfPageOf',{'الرقم':i+1,'العدد':pages.length,n:i+1,total:pages.length}),onclick:()=>{selected=i===selected?-1:i;draw()}},h('img',{src:p.url,alt:'',draggable:'false'}),h('span',{class:'kpdf-thumb-n',text:String(i+1)})),
   h('span',{class:'kpdf-scan-tools'},
    ib(rtl()?'arrow-right':'arrow-left',t('pdfScanEarlier'),()=>{if(i>0){pages.splice(i-1,0,pages.splice(i,1)[0]);selected=i-1;draw()}},{act:'scan-earlier',disabled:i===0}),
    ib(rtl()?'arrow-left':'arrow-right',t('pdfScanLater'),()=>{if(i<pages.length-1){pages.splice(i+1,0,pages.splice(i,1)[0]);selected=i+1;draw()}},{act:'scan-later',disabled:i===pages.length-1}),
    ib('trash',t('pdfScanRemove'),()=>{URL.revokeObjectURL(p.url);pages.splice(i,1);if(selected>=pages.length)selected=pages.length-1;draw()},{act:'scan-remove',cls:'is-danger'})))));
  if(!pages.length)strip.append(h('li',{class:'kpdf-scan-empty kpdf-muted',text:t('pdfScanEmpty')}));
  run.querySelector('span:last-child').textContent=t(pages.length?'pdfScanAgain':'pdfScanRun');
  if(strip.isConnected)protectScan(pending||pages.length>0);
  const any=!pending&&pages.length>0,one=!pending&&selected>=0;
  run.disabled=pending||!device.value;attach.disabled=pending;
  for(const b of document.querySelectorAll('.kpdf-dialog[data-dialog="scan"] [data-answer="cancel"]'))b.disabled=pending;
  for(const [id,on] of [['pdf',any],['pages',any&&!!S.pdf&&!S.readOnly],['one',one&&!!S.pdf&&!S.readOnly],['image',one]]){const b=btn(id);if(b)b.disabled=!on}
 };
 // Count only images accepted and decoded, not the scanner's reported file count.
 const add=async(blobs)=>{
  const result={added:0,errors:[]};
  for(const b of blobs){
   let list;try{list=await pictures(b,b.name||'')}catch(error){result.errors.push(pictureMessage(error));continue}
   for(const one of list){
    if(!one){result.errors.push(t('pdfScanFailed'));continue}
    const url=URL.createObjectURL(one),preview=new Image();
    try{
     preview.src=url;await preview.decode();
     if(!fitsPicture({width:preview.naturalWidth,height:preview.naturalHeight}))throw new PictureError('pdfImageTooBig','');
     pages.push({blob:one,url});result.added++;
    }catch(error){URL.revokeObjectURL(url);result.errors.push(pictureMessage(error))}
   }
  }
  selected=-1;draw();return result;
 };
 const showResult=({added,errors})=>{
  const success=added?t('pdfScanGot',{'العدد':added,n:added}):'';
  status.textContent=[success,...new Set(errors.length?errors:added?[]:[t('pdfScanFailed')])].filter(Boolean).join(' — ');
 };
 async function attachMore(){
  if(pending)return;
  pending=true;draw();
  try{const r=await api.pickFiles('images',true).catch(()=>null);failedToast(r);if(r?.files?.length)showResult(await add(fileBlobs(r.files)))}
  catch(error){status.textContent=pictureMessage(error)}
  finally{pending=false;if(strip.isConnected)draw()}
 }
 async function doScan(){
  if(!device.value||pending)return;pending=true;run.disabled=attach.disabled=true;draw();
  status.textContent=t('pdfScanning');
  try{
   const r=await api.scan({deviceId:device.value,dpi:Number(dpi.querySelector('select').value),color:colour.querySelector('select').value,source:source.querySelector('select').value}).catch(()=>null);
   if(!r?.ok){status.textContent=t(SCAN_ERR[r?.error]||'pdfScanFailed');return}
   const result=await add(fileBlobs(Array.isArray(r.images)?r.images:[]));
   if(r.error)result.errors.push(t(SCAN_ERR[r.error]||'pdfScanFailed'));
   showResult(result);
  }catch(error){status.textContent=pictureMessage(error)}
  finally{pending=false;if(strip.isConnected)draw();else for(const p of pages)URL.revokeObjectURL(p.url)}
 }
 const body=h('div',{class:'kpdf-dialog-body kpdf-scan'},
  h('div',{class:'kpdf-scan-bar'},h('label',{class:'kpdf-scan-opt kpdf-scan-device'},h('span',{text:t('pdfScanDevice')}),device),dpi,colour,source),
  h('div',{class:'kpdf-scan-actions'},run,attach),status,strip);
 void api.scanners().then(r=>{
  devices=r?.ok?r.devices:[];
  device.replaceChildren(...devices.map(d=>h('option',{value:d.id,text:d.name,dir:'auto'})));
  if(!r?.ok){status.textContent=t(SCAN_ERR[r?.error]||'pdfScanFailed');device.disabled=true}
  else if(!devices.length){status.textContent=t('pdfScanNone');device.disabled=true}
  else{run.disabled=pending;if(!pending&&!pages.length)status.textContent=''}
 }).catch(()=>{status.textContent=t('pdfScanFailed')});
 const shown=dialogs.ask({name:'scan',canDismiss:()=>!pending&&!pages.length,title:t('pdfScanTitle'),body,wide:true,cancel:'cancel',buttons:[
  {id:'cancel',label:t('cancel')},{id:'image',label:t('pdfScanSaveImage'),disabled:true},{id:'one',label:t('pdfScanInsertOne'),disabled:true},
  {id:'pages',label:t('pdfScanInsertPages'),disabled:true},{id:'pdf',label:t('pdfScanSavePdf'),primary:true,disabled:true}]});
 draw();if(images.length){pending=true;draw();try{showResult(await add(images))}catch(error){status.textContent=pictureMessage(error)}finally{pending=false;draw()}}
 const answer=await shown;
 const blobs=pages.map(p=>p.blob),one=pages[selected]?.blob;
 const done=()=>{for(const p of pages)URL.revokeObjectURL(p.url)};
 try{
  if(answer==='pdf')await scansToPdf(blobs);
  else if(answer==='pages')await insertImagePages(blobs,Number.isInteger(at)?at:S.current+1);
  else if(answer==='one'&&one)await insertImagePages([one],Number.isInteger(at)?at:S.current+1);
  else if(answer==='image'&&one)await saveImageDialog(one);
 }finally{done();protectScan(false)}
}
// The pages as one new PDF: opened as a new document (here when nothing is open, else in a new tab), unsaved; KINAN's
// save dialog is asked for only on Save or on closing it (owner 2026-12-09, batch 2 item 8).
async function scansToPdf(blobs,name=t('pdfScanFileName'),{fit=''}={}){
 await loadComposer();const {PDFDocument}=window.PDFLib;const doc=await PDFDocument.create();
 for(const b of blobs){const bytes=new Uint8Array(await b.arrayBuffer());const img=b.type==='image/png'?await doc.embedPng(bytes):await doc.embedJpg(bytes);
  const w=595.28,hh=Math.min(14400,Math.max(72,w*img.height/img.width));doc.addPage([w,hh]).drawImage(img,{x:0,y:0,width:w,height:hh})}
 const out=await doc.save({useObjectStreams:true});
 const r=await api.openBytes(out,name+'.pdf',{newTab:!!S.pdf,fit});
 if(!r?.ok)toast(t('pdfSaveFailed'));
}
// One picture as PNG or JPEG in a folder: KINAN's own dialog (name, folder, format).
async function saveImageDialog(blob){
 const target=await api.saveTarget().catch(()=>null)||{folder:''};let folder=target.folder;
 const name=h('input',{type:'text','data-field':'name',dir:'auto',value:t('pdfScanFileName')+'.png','aria-label':t('pdfSaveName')});
 const where=h('bdi',{class:'kpdf-save-path',dir:'ltr',text:folder||'—'});
 const change=h('button',{type:'button',class:'kpdf-btn','data-act':'save-folder',text:t('pdfSaveChange'),onclick:async()=>{const r=await api.pickFolder(folder);if(r?.ok){folder=r.folder;where.textContent=folder}}});
 const fmt=(v,l)=>h('label',{class:'kpdf-save-same'},h('input',{type:'radio',name:'kpdf-img-fmt',value:v,checked:v==='png','data-fmt':v,onchange:()=>{name.value=name.value.replace(/\.(png|jpe?g)$/i,'')+(v==='png'?'.png':'.jpg')}}),h('span',{text:l}));
 const body=h('div',{class:'kpdf-dialog-body'},h('label',{class:'kpdf-save-field'},h('span',{text:t('pdfSaveName')}),name),
  h('div',{class:'kpdf-save-field'},h('span',{text:t('pdfSaveFolder')}),h('div',{class:'kpdf-save-folder'},where,change)),
  h('div',{class:'kpdf-save-field'},h('span',{text:t('pdfScanFormat')}),h('div',{class:'kpdf-fmt-row'},fmt('png','PNG'),fmt('jpeg','JPEG'))));
 if(await dialogs.ask({name:'save-image',title:t('pdfScanSaveImage'),body,cancel:'cancel',buttons:[{id:'cancel',label:t('cancel')},{id:'save',label:t('pdfSave'),primary:true}]})!=='save')return;
 const png=body.querySelector('input[data-fmt="png"]').checked;
 const bm=await createImageBitmap(blob);const c=document.createElement('canvas');c.width=bm.width;c.height=bm.height;const g=c.getContext('2d');if(!png){g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height)}g.drawImage(bm,0,0);bm.close?.();
 const bytes=new Uint8Array(await (await new Promise(r=>c.toBlob(r,png?'image/png':'image/jpeg',.92))).arrayBuffer());
 let r=await api.saveImage(bytes,{folder,name:name.value});
 if(r?.error==='exists'){if(await dialogs.ask({name:'exists',kind:'warning',title:t('pdfExistsTitle',{'الاسم':r.name,name:r.name}),cancel:'other',buttons:[{id:'other',label:t('cancel')},{id:'replace',label:t('pdfReplace'),primary:true,danger:true}]})!=='replace')return;
  r=await api.saveImage(bytes,{folder,name:name.value,overwrite:true})}
 toast(r?.ok?t('pdfSavedAs',{'الاسم':r.name,name:r.name}):t('pdfSaveFailed'));
}
function movePage(from,to){
 if(from===to||from<0||from>=S.pages.length)return;pushUndo();
 const [entry]=S.pages.splice(from,1);S.pages.splice(to>from?to-1:to,0,entry);S.selPages=new Set([to>from?to-1:to]);afterPages();
}
function afterPages(){S.sel=null;hideFormatBar();layoutPages();fillPanel();changed();const of=$('#kpdfPageOf');if(of)of.textContent=t('pdfPageOf',{'الرقم':S.current+1,'العدد':S.pages.length,n:S.current+1,total:S.pages.length})}

// ---------------------------------------------------------------------------------------------- saving
// A text item carries its family's name too, so a file saved here reopens with the same family on another device
// (font ids are this device's).
const familyOf=id=>S.fonts.families.find(f=>f.regular===id||f.bold===id)?.family||'';
function edits(){
 const assets={};for(const e of S.pages)for(const i of e.items)if(i.type==='image'&&S.assets.has(i.asset)){const a=S.assets.get(i.asset);assets[i.asset]={mime:a.mime,data:a.data}}
 // fields made here go with their page and their value; the file's own fields by name
 const made=new Set(),own=e=>(Array.isArray(e.fields)&&e.src!=null?e.fields:[]).filter(f=>!made.has(f.name)&&made.add(f.name)).map(f=>({...f,value:S.values[f.name]}));
 // a scanned page read with «Extract text» keeps its lines as invisible text (owner 2026-12-12), in page points
 const ocr=e=>{const got=e.src!=null&&S.ocr.get(e.src);if(!got||!got.width||!got.height)return [];
  return got.lines.map(l=>({text:l.text,x:l.x/got.width*e.w,y:l.y/got.height*e.h,w:l.w/got.width*e.w,h:l.h/got.height*e.h}))};
 const pages=S.pages.map(e=>({src:e.src,w:e.w,h:e.h,rot:e.rot,items:e.items.map(i=>i.font?{...i,fontFamily:familyOf(i.font)||i.fontFamily||''}:i),fields:own(e),ocr:ocr(e)}));
 return {pages,fields:Object.fromEntries([...S.changed].filter(n=>!made.has(n)).map(n=>[n,S.values[n]])),assets};
}
async function build(options={}){
 const c=await loadComposer();
 const f=currentFont();
 return c.build(S.bytes.slice(),{...edits(),flatten:!!options.flatten},{loadFont:async id=>{const r=await api.fontBytes(id);if(r&&r.ok)return {bytes:r.bytes,postscriptName:r.postscriptName};
   // a chosen font that cannot be read is written in the fallback font, and the person is told (owner 2026-12-13)
   const fam=familyOf(id);if(fam&&!S.fontWarned?.has(fam)){(S.fontWarned||=new Set()).add(fam);toast(t('pdfFontNotEmbedded',{name:fam}))}return null},
  fallbacks:S.fonts.fallbacks,fieldFont:f.font,flatten:!!options.flatten,pick:options.pick,editable:!!options.editable});
}
// ---- KINAN's own save dialog (owner 2026-12-08 19:48). The original is never written over unless «Save with the
// same name» is chosen and then confirmed; the name offered is a new one («<name> - edited.pdf»). «Save» writes a
// final copy (items fixed into the page), «Save as draft» an editable one (/KinanEditor) that becomes the open file.
// Ctrl+S: the dialog the first time, then the same target and kind again without asking.
const stemOf=n=>String(n||'document.pdf').replace(/\.pdf$/i,'');
async function saveDialog({extract=false,after=null,preset=null}={}){
 if(S.locked||!S.pdf)return {ok:false};
 if(S.editing)commitText();
 const target=await api.saveTarget().catch(()=>null)||{name:S.name,folder:'',hasFile:false};
 const last=S.lastSave;
 let folder=preset?.folder||(!extract&&last?.folder)||target.folder;
 // A new name by default, PDF24's «name_edited.pdf» (handoff Target layout 6); Cancel and a primary Save.
 const name=h('input',{type:'text',class:'kpdf-save-name','data-field':'name',dir:'auto',spellcheck:'false','aria-label':t('pdfSaveName'),
  value:preset?.name||(!extract&&last&&!last.original?last.name:stemOf(target.name)+(extract?' - '+t('pdfExtractSuffix'):'_'+t('pdfSaveEditedSuffix'))+'.pdf')});
 const where=h('bdi',{class:'kpdf-save-path',dir:'ltr',text:folder||'—'});
 const change=h('button',{type:'button',class:'kpdf-btn','data-act':'save-folder',text:t('pdfSaveChange'),onclick:async()=>{const r=await api.pickFolder(folder);if(r?.ok){folder=r.folder;where.textContent=folder}}});
 const same=h('input',{type:'checkbox','data-field':'same'});
 const kind=preset?.kind||last?.kind||'final';
 const radio=(id,label,hint)=>h('label',{class:'kpdf-save-kind'},h('input',{type:'radio',name:'kpdf-kind',value:id,checked:kind===id,'data-kind':id}),
  h('span',{class:'kpdf-save-kind-text'},h('b',{text:t(label)}),h('small',{text:t(hint)})));
 const kinds=extract?null:h('fieldset',{class:'kpdf-save-kinds'},h('legend',{text:t('pdfSaveKind')}),radio('final','pdfSaveKindFinal','pdfSaveKindFinalHint'),radio('draft','pdfSaveKindDraft','pdfSaveKindDraftHint'));
 const sameRow=!extract&&target.hasFile?h('label',{class:'kpdf-save-same'},same,h('span',{text:t('pdfSaveSame')})):null;
 // A final copy fixes the form into the page too, unless its fields are kept fillable (owner 2026-12-12): on by
 // default when fields were made here, else as last time.
 const keep=h('input',{type:'checkbox','data-field':'keep-fields',checked:preset?.keepFields??last?.keepFields??S.fields.some(f=>f.created)});
 const keepRow=!extract&&uniqueFields().length?h('label',{class:'kpdf-save-same kpdf-save-keep',hidden:kind==='draft'},keep,
  h('span',{class:'kpdf-save-kind-text'},h('b',{text:t('pdfSaveKeepFields')}),h('small',{text:t('pdfSaveKeepFieldsHint')}))):null;
 const fields=h('div',{class:'kpdf-dialog-body'},
  h('label',{class:'kpdf-save-field'},h('span',{text:t('pdfSaveName')}),name),
  h('div',{class:'kpdf-save-field'},h('span',{text:t('pdfSaveFolder')}),h('div',{class:'kpdf-save-folder'},where,change)),sameRow,kinds,keepRow);
 kinds?.addEventListener('change',()=>{if(keepRow)keepRow.hidden=fields.querySelector('input[data-kind]:checked')?.value==='draft'});
 same.addEventListener('change',()=>{name.disabled=change.disabled=same.checked;fields.classList.toggle('is-same',same.checked)});
 if(preset?.original){same.checked=true;same.dispatchEvent(new Event('change'))}
 const answer=await dialogs.ask({name:'save',title:t(extract?'pdfExtractTitle':'pdfSaveTitle'),body:fields,cancel:'cancel',wide:false,
  buttons:[{id:'cancel',label:t('cancel')},{id:'save',label:t('pdfSave'),primary:true}]});
 if(answer!=='save')return {ok:false,error:'cancelled'};
 const choice={folder,name:String(name.value||'').trim(),original:!!(same.checked&&sameRow),kind:extract?'extract':(fields.querySelector('input[data-kind]:checked')?.value||'final'),keepFields:!!(keepRow&&keep.checked)};
 if(!choice.original&&!choice.name.replace(/\.pdf$/i,'').trim()){toast(t('pdfSaveBadName'));return saveDialog({extract,after,preset:choice})}
 if(!/\.pdf$/i.test(choice.name)&&!choice.original)choice.name+='.pdf';
 if(choice.original){
  const ok=await dialogs.ask({name:'replace',kind:'warning',title:t('pdfReplaceTitle',{'الاسم':target.name,name:target.name}),detail:t('pdfReplaceDetail'),cancel:'cancel',
   buttons:[{id:'cancel',label:t('cancel')},{id:'replace',label:t('pdfReplace'),primary:true,danger:true}]});
  if(ok!=='replace')return saveDialog({extract,after,preset:choice});
 }else if(await api.fileExists(choice.folder,choice.name)){
  const ok=await dialogs.ask({name:'exists',kind:'warning',title:t('pdfExistsTitle',{'الاسم':choice.name,name:choice.name}),cancel:'other',
   buttons:[{id:'other',label:t('pdfExistsOther')},{id:'replace',label:t('pdfReplace'),primary:true,danger:true}]});
  if(ok!=='replace')return saveDialog({extract,after,preset:choice});
  choice.overwrite=true;
 }
 return writeSave(choice);
}
// Writes what the dialog chose (or the last choice again, for Ctrl+S); a draft becomes the open file.
async function writeSave(choice){
 if(S.busy){S.pendingSave=choice;return {ok:false,error:'busy'}}
 if(S.editing)commitText();
 S.busy=true;S.saving=true;setBusy(true);
 try{
  const extract=choice.kind==='extract',draft=choice.kind==='draft';
  const bytes=extract?await build({pick:targetPages()}):await build({flatten:!draft&&!choice.keepFields,editable:draft});
  const result=await api.saveTo(bytes,{folder:choice.folder,name:choice.name,original:choice.original,overwrite:true&&(choice.overwrite||choice.again||choice.original),becomes:draft,clean:!extract});
  if(!result?.ok){if(result?.error==='exists'&&!choice.again)return saveDialog({preset:choice});toast(t('pdfSaveFailed'));return result}
  toast(t('pdfSavedAs',{'الاسم':result.name,name:result.name}));
  if(!extract){
   S.lastSave={folder:result.folder,name:result.name,kind:choice.kind,original:false,keepFields:!!choice.keepFields};
   if(draft)await reopen(bytes,result.name);
   else{S.savedKey=snapshot();lastDirty=null;changed()}
  }
  return result;
 }catch(error){logFailure('save',error);toast(t(String(error?.message)==='no-font'?'pdfNoFont':'pdfSaveFailed'));return {ok:false}}
 finally{S.busy=false;S.saving=false;setBusy(false);const next=S.pendingSave;S.pendingSave=null;if(next)setTimeout(()=>void writeSave(next),0)}
}
// Ctrl+S: the same file and kind again once this session saved, else the dialog.
function quickSave(){
 if(S.lastSave&&!S.locked)return writeSave({...S.lastSave,again:true});
 return saveDialog();
}
function setBusy(on){const b=$('#kpdfSave');if(b)b.disabled=on||S.locked;document.body.style.cursor=on?'progress':''}
function extractPages(){if(S.busy||S.locked)return;return saveDialog({extract:true})}
// ---- Unified editor file tools (47): merge, split, compress, pages to pictures. They work on a flattened build of
// the open document and write new copies through the same save channels; the open file and its draft are untouched.
const fmtBytes=n=>window.KinanEditorTools?window.KinanEditorTools.formatBytes(n):String(n);
function fileToolsMenu(anchor){
 const box=menu(anchor,[
  {icon:'pdf-merge',label:t('pdfMerge'),tip:t('pdfMergeHint'),act:'pdf-merge',run:()=>void mergePdf()},
  {icon:'pdf-split',label:t('pdfSplitEach'),act:'pdf-split-each',run:()=>void splitPdf()},
  {icon:'page-extract',label:t('pdfSplitSelected'),act:'pdf-split-selected',run:extractPages},
  {icon:'pdf-compress',label:t('pdfCompress'),tip:t('pdfCompressHint'),act:'pdf-compress',run:()=>void compressPdf()},
  {icon:'image-convert',label:t('pdfToImages'),act:'pdf-to-images',run:()=>void pagesToImages()},
  {icon:'watermark',label:t('pdfWatermark'),tip:t('pdfWatermarkHint'),act:'pdf-watermark',run:()=>void watermarkDialog()},
  {icon:'page-number',label:t('pdfPageNumbers'),tip:t('pdfPageNumbersHint'),act:'pdf-page-numbers',run:()=>void pageNumbersDialog()},
  {icon:'redact',label:t('pdfRedactCopy'),tip:t('pdfRedactCopyHint'),act:'pdf-redact-copy',run:()=>void redactedCopy()}]);
 box.dataset.menu='file-tools';
}
// One name-and-folder dialog for a tool's copy, in the save dialog's own shape; resolves {folder,name} or null.
async function copyDialog(title,suggested){
 const target=await api.saveTarget().catch(()=>null)||{folder:''};let folder=target.folder;
 const name=h('input',{type:'text',class:'kpdf-save-name','data-field':'name',dir:'auto',spellcheck:'false','aria-label':t('pdfSaveName'),value:suggested});
 const where=h('bdi',{class:'kpdf-save-path',dir:'ltr',text:folder||'—'});
 const change=h('button',{type:'button',class:'kpdf-btn','data-act':'save-folder',text:t('pdfSaveChange'),onclick:async()=>{const r=await api.pickFolder(folder);if(r?.ok){folder=r.folder;where.textContent=folder}}});
 const body=h('div',{class:'kpdf-dialog-body'},h('label',{class:'kpdf-save-field'},h('span',{text:t('pdfSaveName')}),name),
  h('div',{class:'kpdf-save-field'},h('span',{text:t('pdfSaveFolder')}),h('div',{class:'kpdf-save-folder'},where,change)));
 if(await dialogs.ask({name:'file-tool',title,body,cancel:'cancel',buttons:[{id:'cancel',label:t('cancel')},{id:'save',label:t('pdfSave'),primary:true}]})!=='save')return null;
 const clean=String(name.value||'').trim();if(!clean.replace(/\.pdf$/i,''))return null;
 return {folder,name:/\.pdf$/i.test(clean)?clean:clean+'.pdf'};
}
async function savePdfCopy(bytes,title,suggested){
 const choice=await copyDialog(title,suggested);if(!choice)return null;
 let r=await api.saveTo(bytes,{folder:choice.folder,name:choice.name});
 if(r?.error==='exists'){
  if(await dialogs.ask({name:'exists',kind:'warning',title:t('pdfExistsTitle',{'الاسم':choice.name,name:choice.name}),cancel:'other',
   buttons:[{id:'other',label:t('cancel')},{id:'replace',label:t('pdfReplace'),primary:true,danger:true}]})!=='replace')return null;
  r=await api.saveTo(bytes,{folder:choice.folder,name:choice.name,overwrite:true});
 }
 return r;
}
async function mergePdf(){
 if(S.busy||S.locked||!S.pdf)return;
 const picked=await api.pickFiles('pdf',true).catch(()=>null);
 if(!picked?.ok||!picked.files?.length){if(picked?.error!=='cancelled')toast(t('pdfToolsFailed'));return}
 S.busy=true;setBusy(true);toast(t('pdfToolsWorking'));
 try{
  await loadComposer();const {PDFDocument}=window.PDFLib;
  const doc=await PDFDocument.load(await build({flatten:true}));
  for(const file of picked.files){
   const other=await PDFDocument.load(file.bytes);
   for(const page of await doc.copyPages(other,other.getPageIndices()))doc.addPage(page);
  }
  const bytes=await doc.save({useObjectStreams:true});
  const r=await savePdfCopy(bytes,t('pdfMerge'),stemOf(S.name)+' - merged.pdf');
  if(r)toast(r.ok?t('pdfMerged'):t('pdfToolsFailed'));
 }catch(error){logFailure('merge',error);toast(t('pdfToolsFailed'))}
 finally{S.busy=false;setBusy(false)}
}
async function splitPdf(){
 if(S.busy||S.locked||!S.pdf)return;
 if(S.pages.length<2){toast(t('pdfToolsNeedPages'));return}
 const choice=await copyDialog(t('pdfSplit'),stemOf(S.name)+'.pdf');if(!choice)return;
 S.busy=true;setBusy(true);toast(t('pdfToolsWorking'));
 try{
  let saved=0;
  for(let i=0;i<S.pages.length;i++){
   const bytes=await build({pick:[i]});
   const base=stemOf(choice.name)+'-'+(i+1);
   let name=base+'.pdf',r=await api.saveTo(bytes,{folder:choice.folder,name});
   for(let n=2;r?.error==='exists'&&n<100;n++){name=base+'-'+n+'.pdf';r=await api.saveTo(bytes,{folder:choice.folder,name})}
   if(!r?.ok)throw Error(r?.error||'save');
   saved++;
  }
  toast(t('pdfSplitDone',{'العدد':saved,n:saved}));
 }catch(error){logFailure('split',error);toast(t('pdfToolsFailed'))}
 finally{S.busy=false;setBusy(false)}
}
// Honest compression: pdf-lib rebuilds the structure and drops what nothing references, and object streams pack
// the rest; pictures inside the file are not recompressed (that would need a new library). If the rebuild is not
// smaller, nothing is saved and the person is told so.
async function compressPdf(){
 if(S.busy||S.locked||!S.pdf)return;
 S.busy=true;setBusy(true);toast(t('pdfToolsWorking'));
 try{
  await loadComposer();const {PDFDocument}=window.PDFLib;
  const source=await PDFDocument.load(await build({flatten:true}));
  const doc=await PDFDocument.create();
  for(const page of await doc.copyPages(source,source.getPageIndices()))doc.addPage(page);
  const bytes=await doc.save({useObjectStreams:true});
  const before=S.bytes.length,after=bytes.length;
  if(after>=before){toast(t('pdfCompressNoGain'));return}
  const r=await savePdfCopy(bytes,t('pdfCompress'),stemOf(S.name)+' - compressed.pdf');
  if(r)toast(r.ok?t('pdfCompressed',{'قبل':fmtBytes(before),before:fmtBytes(before),'بعد':fmtBytes(after),after:fmtBytes(after)}):t('pdfToolsFailed'));
 }catch(error){logFailure('compress',error);toast(t('pdfToolsFailed'))}
 finally{S.busy=false;setBusy(false)}
}
async function pagesToImages(){
 if(S.busy||S.locked||!S.pdf)return;
 const target=await api.saveTarget().catch(()=>null)||{folder:''};
 if(!target.folder){toast(t('pdfToolsFailed'));return}
 S.busy=true;setBusy(true);toast(t('pdfToolsWorking'));
 try{
  let saved=0;
  for(let i=0;i<S.pages.length;i++){
   const page=await S.pdf.getPage(S.pages[i].src+1);
   const base=page.getViewport({scale:1});
   const scale=Math.max(.5,Math.min(2,Math.sqrt(24000000/(base.width*base.height))));
   const view=page.getViewport({scale,rotation:((page.rotate||0)+(S.pages[i].rot||0))%360});
   const canvas=document.createElement('canvas');canvas.width=Math.round(view.width);canvas.height=Math.round(view.height);
   const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   await page.render({canvasContext:ctx,viewport:view}).promise;
   const bytes=new Uint8Array(await (await new Promise(r=>canvas.toBlob(r,'image/png'))).arrayBuffer());
   const stem=stemOf(S.name)+'-'+(i+1);
   let name=stem+'.png',r=await api.saveImage(bytes,{folder:target.folder,name});
   for(let n=2;r?.error==='exists'&&n<100;n++){name=stem+'-'+n+'.png';r=await api.saveImage(bytes,{folder:target.folder,name})}
   if(!r?.ok)throw Error(r?.error||'save');
   saved++;
  }
  toast(t('pdfToImagesDone',{'العدد':saved,n:saved}));
 }catch(error){console.error(error);toast(t('pdfToolsFailed'))}
 finally{S.busy=false;setBusy(false)}
}
// ---- Watermark and page numbers (owner 2026-12-12: «add every useful tool»). Both are ordinary text items on every
// page, in the person's font, so they show at once, can be moved, recoloured or deleted one by one, are real text in
// the saved file, and one undo takes the whole set back. Running the tool again replaces its earlier set (the items
// carry kind:'watermark' / kind:'page-number'), it never stacks a second one.
// A point in the page as it is shown (turned by entry.rot) to the page's own coordinates (pointOf's mapping).
function shownToPage(entry,dx,dy){
 const d=displaySize(entry),rot=entry.rot%360;
 if(rot===90)return {x:dy,y:d.w-dx};
 if(rot===180)return {x:entry.w-dx,y:entry.h-dy};
 if(rot===270)return {x:d.h-dy,y:dx};
 return {x:dx,y:dy};
}
// The top-left corner of a box of w×h whose middle is at (cx,cy) on the page as shown, turned by `turn` degrees on
// screen (the item's own angle adds the page's turn, as every tool does, so the box reads upright).
function boxAround(entry,cx,cy,w,h,turn){
 const angle=((-entry.rot%360)||0)+turn,c=shownToPage(entry,cx,cy),a=angle*Math.PI/180;
 const ox=(w/2)*Math.cos(a)-(h/2)*Math.sin(a),oy=(w/2)*Math.sin(a)+(h/2)*Math.cos(a);
 return {x:c.x-ox,y:c.y-oy,angle};
}
function replaceKind(kind,make){
 pushUndo();
 let n=0;
 S.pages.forEach((entry,i)=>{entry.items=entry.items.filter(it=>it.kind!==kind);const add=make(entry,i);if(add){entry.items.push(add);n++}});
 S.sel=null;S.pages.forEach((_,i)=>drawItems(i));changed();return n;
}
const segOf=(name,options,value)=>h('div',{class:'kpdf-seg'+(options.length===2?' two':''),role:'radiogroup','data-seg':name},
 ...options.map(([id,label,dir])=>h('button',{type:'button',role:'radio','data-value':id,'aria-checked':String(id===value),class:id===value?'selected':'',text:dir==='ltr'?'\u2066'+label+'\u2069':label,
  onclick:e=>{for(const b of e.currentTarget.parentNode.children){const on=b===e.currentTarget;b.classList.toggle('selected',on);b.setAttribute('aria-checked',String(on))}}})));
const segValue=(body,name)=>body.querySelector('[data-seg="'+name+'"] [aria-checked="true"]')?.dataset.value;
const WM_KEY='kinan-pdf-watermark',PN_KEY='kinan-pdf-page-numbers';
const prefOf=(key,fallback)=>{try{return {...fallback,...JSON.parse(localStorage.getItem(key)||'{}')}}catch{return {...fallback}}};
const keepPref=(key,v)=>{try{localStorage.setItem(key,JSON.stringify(v))}catch{}};
async function watermarkDialog(){
 if(S.busy||S.locked||S.readOnly||!S.pdf)return;
 if(S.editing)commitText();
 const had=S.pages.some(e=>e.items.some(it=>it.kind==='watermark'));
 const pref=prefOf(WM_KEY,{text:t('pdfWatermarkDefault'),opacity:18,layout:'diagonal'});
 const text=h('input',{type:'text',class:'kpdf-save-name','data-field':'watermark-text',dir:'auto',maxlength:'60',value:pref.text,'aria-label':t('pdfWatermarkText')});
 const out=h('output',{dir:'ltr',text:pref.opacity+'%'});
 const opacity=h('input',{type:'range',class:'kpdf-range','data-field':'watermark-opacity',min:'8',max:'60',step:'1',value:String(pref.opacity),'aria-label':t('pdfWatermarkOpacity'),oninput:e=>{out.textContent=e.target.value+'%'}});
 const body=h('div',{class:'kpdf-dialog-body'},
  h('label',{class:'kpdf-save-field'},h('span',{text:t('pdfWatermarkText')}),text),
  h('div',{class:'kpdf-save-field'},h('span',{text:t('pdfWatermarkLayout')}),segOf('layout',[['diagonal',t('pdfWatermarkDiagonal')],['flat',t('pdfWatermarkFlat')]],pref.layout)),
  h('label',{class:'kpdf-save-field'},h('span',{},t('pdfWatermarkOpacity')+' ',out),opacity));
 const buttons=[{id:'cancel',label:t('cancel')}];
 if(had)buttons.push({id:'remove',label:t('pdfWatermarkRemove'),danger:true});
 buttons.push({id:'apply',label:t('pdfApply'),primary:true});
 const answer=await dialogs.ask({name:'watermark',title:t('pdfWatermark'),detail:t('pdfWatermarkHint'),body,cancel:'cancel',buttons});
 if(answer==='remove'){replaceKind('watermark',()=>null);toast(t('pdfWatermarkRemoved'));return}
 if(answer!=='apply')return;
 const value=String(text.value||'').replace(/\s+/g,' ').trim();if(!value){toast(t('pdfWatermarkEmpty'));return}
 const v={text:value,opacity:Math.max(8,Math.min(60,Number(opacity.value)||18)),layout:segValue(body,'layout')==='flat'?'flat':'diagonal'};keepPref(WM_KEY,v);
 const f=currentFont();
 const n=replaceKind('watermark',entry=>{
  const d=displaySize(entry),turn=v.layout==='flat'?0:-Math.round(Math.atan2(d.h,d.w)*180/Math.PI*0.8);
  // As large as the page allows along the line it lies on: about 11 letters fill the diagonal at this size.
  const span=v.layout==='flat'?d.w*.78:Math.hypot(d.w,d.h)*.62,size=Math.max(18,Math.min(96,span/Math.max(4,Array.from(value).length*0.62)));
  const w=span,hh=size*1.3,o=boxAround(entry,d.w/2,d.h/2,w,hh,turn);
  return {type:'text',kind:'watermark',text:value,x:o.x,y:o.y,w,size,color:[0.45,0.45,0.48],bold:true,align:'center',angle:o.angle,opacity:v.opacity/100,...f};
 });
 toast(t('pdfWatermarkDone',{'العدد':n,n}));
}
async function pageNumbersDialog(){
 if(S.busy||S.locked||S.readOnly||!S.pdf)return;
 if(S.editing)commitText();
 const had=S.pages.some(e=>e.items.some(it=>it.kind==='page-number'));
 const pref=prefOf(PN_KEY,{where:'bottom',form:'of',digits:lang==='en'?'latn':'latn',start:1,skipFirst:false});
 const start=h('input',{type:'number',class:'kpdf-save-name','data-field':'page-number-start',dir:'ltr',min:'1',max:'9999',step:'1',value:String(pref.start),'aria-label':t('pdfPageNumbersStart')});
 const skip=h('input',{type:'checkbox','data-field':'page-number-skip-first',checked:!!pref.skipFirst});
 const body=h('div',{class:'kpdf-dialog-body'},
  h('div',{class:'kpdf-save-field'},h('span',{text:t('pdfPageNumbersWhere')}),segOf('where',[['bottom',t('pdfPageNumbersBottom')],['bottom-side',t('pdfPageNumbersCorner')],['top',t('pdfPageNumbersTop')]],pref.where)),
  h('div',{class:'kpdf-save-field'},h('span',{text:t('pdfPageNumbersForm')}),segOf('form',[['n','3','ltr'],['of','3 / 10','ltr'],['page',t('pdfPageNumbersPageOf',{'الرقم':'3',n:'3','الكل':'10',total:'10'})]],pref.form)),
  h('div',{class:'kpdf-save-field'},h('span',{text:t('pdfDigits')}),segOf('digits',[['latn','1 2 3','ltr'],['arab','١ ٢ ٣','ltr']],pref.digits)),
  h('label',{class:'kpdf-save-field'},h('span',{text:t('pdfPageNumbersStart')}),start),
  h('label',{class:'kpdf-save-same'},skip,h('span',{text:t('pdfPageNumbersSkipFirst')})));
 const buttons=[{id:'cancel',label:t('cancel')}];
 if(had)buttons.push({id:'remove',label:t('pdfPageNumbersRemove'),danger:true});
 buttons.push({id:'apply',label:t('pdfApply'),primary:true});
 const answer=await dialogs.ask({name:'page-numbers',title:t('pdfPageNumbers'),detail:t('pdfPageNumbersHint'),body,cancel:'cancel',buttons});
 if(answer==='remove'){replaceKind('page-number',()=>null);toast(t('pdfPageNumbersRemoved'));return}
 if(answer!=='apply')return;
 const v={where:segValue(body,'where')||'bottom',form:segValue(body,'form')||'of',digits:segValue(body,'digits')==='arab'?'arab':'latn',
  start:Math.max(1,Math.min(9999,Math.round(Number(start.value)||1))),skipFirst:!!skip.checked};keepPref(PN_KEY,v);
 const total=S.pages.length,fmt=new Intl.NumberFormat(v.digits==='arab'?'ar-SA-u-nu-arab':'en-US-u-nu-latn',{useGrouping:false});
 const f=currentFont();
 const n=replaceKind('page-number',(entry,i)=>{
  if(v.skipFirst&&i===0)return null;
  const no=v.start+i-(v.skipFirst?1:0),last=v.start+total-1-(v.skipFirst?1:0);
  const label=v.form==='n'?fmt.format(no):v.form==='page'?t('pdfPageNumbersPageOf',{'الرقم':fmt.format(no),n:fmt.format(no),'الكل':fmt.format(last),total:fmt.format(last)}):fmt.format(no)+' / '+fmt.format(last);
  const d=displaySize(entry),size=Math.max(8,Math.min(14,Math.round(Math.min(d.w,d.h)/55))),w=Math.min(220,d.w*.4),hh=size*1.35,margin=Math.max(18,Math.min(d.w,d.h)*.045);
  // The outer corner is the reading start's opposite side: left in an Arabic document, right in an English one.
  const rtl=lang!=='en',cx=v.where==='bottom-side'?(rtl?margin+w/2:d.w-margin-w/2):d.w/2,cy=v.where==='top'?margin+hh/2:d.h-margin-hh/2;
  const o=boxAround(entry,cx,cy,w,hh,0);
  return {type:'text',kind:'page-number',text:label,x:o.x,y:o.y,w,size,color:[0.3,0.3,0.33],bold:false,align:v.where==='bottom-side'?(rtl?'start':'end'):'center',angle:o.angle,...f};
 });
 toast(t('pdfPageNumbersDone',{'العدد':n,n}));
}
// Redacted copy: a whiteout box only paints over text; the words are still in the file and can be copied out of it.
// Every page that has a whiteout box is written as a picture of the page with the boxes on it (at 200 dpi), so the
// covered words are gone from the copy; the other pages stay real text. The open file is not changed.
async function redactedCopy(){
 if(S.busy||S.locked||!S.pdf)return;
 if(S.editing)commitText();
 const covered=S.pages.map((e,i)=>e.items.some(it=>it.type==='whiteout')?i:-1).filter(i=>i>=0);
 if(!covered.length){toast(t('pdfRedactNone'));return}
 S.busy=true;setBusy(true);toast(t('pdfToolsWorking'));
 try{
  await loadComposer();const {PDFDocument}=window.PDFLib;
  const flat=await build({flatten:true});
  const view=await pdfjs.getDocument({...scanDecoders,data:flat.slice(),isEvalSupported:false,enableXfa:false,cMapUrl:'../vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'../vendor/pdfjs/standard_fonts/',stopAtErrors:false}).promise;
  const source=await PDFDocument.load(flat),out=await PDFDocument.create();
  const copied=await out.copyPages(source,source.getPageIndices());
  for(let i=0;i<copied.length;i++){
   if(!covered.includes(i)){out.addPage(copied[i]);continue}
   const page=await view.getPage(i+1),base=page.getViewport({scale:1});
   const scale=Math.min(200/72,Math.sqrt(30000000/(base.width*base.height)));
   const vp=page.getViewport({scale});
   const canvas=document.createElement('canvas');canvas.width=Math.round(vp.width);canvas.height=Math.round(vp.height);
   const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   await page.render({canvasContext:ctx,viewport:vp}).promise;
   const jpg=new Uint8Array(await (await new Promise(r=>canvas.toBlob(r,'image/jpeg',.9))).arrayBuffer());
   const img=await out.embedJpg(jpg),np=out.addPage([base.width,base.height]);
   np.drawImage(img,{x:0,y:0,width:base.width,height:base.height});
  }
  await view.destroy?.();
  const bytes=await out.save({useObjectStreams:true});
  const r=await savePdfCopy(bytes,t('pdfRedactCopy'),stemOf(S.name)+' - redacted.pdf');
  if(r)toast(r.ok?t('pdfRedactDone',{'العدد':covered.length,n:covered.length}):t('pdfToolsFailed'));
 }catch(error){logFailure('redact',error);toast(t('pdfToolsFailed'))}
 finally{S.busy=false;setBusy(false)}
}
// The picture half of the unified editor: main picks a picture and opens the shell's picture editor with it.
async function pictureToPdf(picture){
 await loadComposer();const doc=await window.PDFLib.PDFDocument.create();
 const data=new Uint8Array(picture.bytes),img=picture.mime==='image/png'?await doc.embedPng(data):await doc.embedJpg(data);
 const w=595.28,hh=Math.min(14400,Math.max(72,w*img.height/img.width));doc.addPage([w,hh]).drawImage(img,{x:0,y:0,width:w,height:hh});
 return doc.save({useObjectStreams:true});
}
// PDF ↔ picture (Sami 2026-12-13, item 5 step 4): with a file open, «صورة» takes the current page as it looks now
// (its items drawn in) to the picture editor; with nothing open it asks for a picture, as before.
async function currentPagePicture(){
 if(S.editing)commitText();
 const flat=S.locked?S.bytes.slice():await build({flatten:true});
 const view=await pdfjs.getDocument({...scanDecoders,data:flat.slice(),isEvalSupported:false,enableXfa:false,cMapUrl:'../vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'../vendor/pdfjs/standard_fonts/',stopAtErrors:false}).promise;
 try{
  const page=await view.getPage(Math.min(view.numPages,S.current+1)),base=page.getViewport({scale:1});
  const vp=page.getViewport({scale:Math.max(.5,Math.min(150/72,Math.sqrt(24000000/(base.width*base.height))))});
  const canvas=document.createElement('canvas');canvas.width=Math.round(vp.width);canvas.height=Math.round(vp.height);
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext:ctx,viewport:vp}).promise;
  return {dataUrl:canvas.toDataURL('image/png'),name:stemOf(S.name)+'-'+(S.current+1)+'.png'};
 }finally{await view.destroy?.()}
}
async function switchToPicture(){
 let picture=null;
 if(S.pdf){try{picture=await currentPagePicture()}catch(error){logFailure('page-to-picture',error);toast(t('pdfToolsFailed'));return}}
 const r=await api.imageEditor(picture?{picture}:undefined).catch(()=>null);
 if(r&&!r.ok&&r.error!=='cancelled')toast(t('pdfToolsFailed'));
}
async function printDoc(){
 if(S.busy)return;S.busy=true;
 try{const bytes=S.locked?S.bytes.slice():await build();const r=await api.print(bytes);if(!r?.ok)toast(t('pdfPrintFailed'))}
 catch(error){console.error(error);toast(t('pdfPrintFailed'))}
 finally{S.busy=false}
}

// ---------------------------------------------------------------------------------------------- find
// Find floats (owner 2026-12-09 «وشوف طريقة للبحث بحيث انها ماتضايق الادوات… يطلع بنافذة عائمة»): the bar keeps only
// its find button; the button or Ctrl+F opens a small panel under the bar by that button (by «More» when find is
// folded into it) over the page, so nothing moves: the field, «N of M», previous, next and close. Enter / Shift+Enter
// step as before; Escape or × close it and give the focus back to the button.
function findPanel(){
 let box=$('#kpdfFind');if(box)return box;
 const btn=(ic,label,act,run)=>{const b=ib(ic,label,run,{act});b.dataset.kTip=label;return b};
 box=h('div',{class:'kpdf-findpop',id:'kpdfFind',role:'search','aria-label':t('kxFind'),hidden:true},
  h('input',{type:'search',id:'kpdfFindInput',dir:'auto',placeholder:t('kxFind'),'aria-label':t('kxFind'),oninput:e=>find(e.target.value),
   onkeydown:e=>{if(e.key==='Enter'){e.preventDefault();findStep(e.shiftKey?-1:1)}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeFind(true)}}}),
  h('output',{id:'kpdfFindCount','aria-live':'polite'}),
  btn('arrow-up',t('findPrevious')+' (Shift+Enter)','find-prev',()=>findStep(-1)),
  btn('arrow-down',t('findNext')+' (Enter)','find-next',()=>findStep(1)),
  btn('close',t('close')+' (Esc)','find-close',()=>closeFind(true)));
 document.body.append(box);return box;
}
const isShown=el=>!!el&&el.getClientRects().length>0;
function findAnchor(){const a=document.querySelector('.kpdf-toolbar [data-act="find"]'),m=document.querySelector('.kpdf-toolbar [data-act="bar-more"]');return isShown(a)?a:isShown(m)?m:null}
function placeFind(){
 const box=$('#kpdfFind'),bars=document.querySelector('.kpdf-bars');if(!box||box.hidden||!bars)return;
 const b=bars.getBoundingClientRect(),a=findAnchor(),r=a?a.getBoundingClientRect():b,w=box.offsetWidth,rtl=document.documentElement.dir==='rtl';
 box.style.top=Math.round(b.bottom+6)+'px';
 box.style.left=Math.round(Math.max(8,Math.min(innerWidth-w-8,rtl?r.left:r.right-w)))+'px';
}
function openFind(){if(!S.pdf)return;const box=findPanel();box.hidden=false;placeFind();const input=$('#kpdfFindInput');input.focus();input.select()}
function closeFind(back){const box=$('#kpdfFind'),was=!!box&&!box.hidden;if(box)box.hidden=true;S.find={q:'',hits:[],at:-1};for(const el of document.querySelectorAll('.kpdf-hit'))el.classList.remove('kpdf-hit','is-current');const c=$('#kpdfFindCount');if(c)c.textContent='';
 if(back&&was)(findAnchor()||$('#kpdfMain'))?.focus()}
let findTimer=0;
function find(q){clearTimeout(findTimer);findTimer=setTimeout(()=>runFind(q),160)}
const fold=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f\u0670\u0640]/g,'');
async function runFind(q){
 S.find={q:fold(q).trim(),hits:[],at:-1};
 for(const el of document.querySelectorAll('.kpdf-hit'))el.classList.remove('kpdf-hit','is-current');
 if(!S.find.q){const c=$('#kpdfFindCount');if(c)c.textContent='';return}
 for(let i=0;i<S.pages.length;i++){const r=await pageText(i);let at=fold(r.text).indexOf(S.find.q);while(at>=0){S.find.hits.push({page:i,at});at=fold(r.text).indexOf(S.find.q,at+1)}}
 for(let i=0;i<S.pages.length;i++)markFind(i);
 findStep(1);
}
function markFind(i){
 if(!S.find.q)return;
 for(const span of document.querySelectorAll('.kpdf-sheet[data-index="'+i+'"] .textLayer span'))if(fold(span.textContent).includes(S.find.q))span.classList.add('kpdf-hit');
}
function findStep(dir){
 const c=$('#kpdfFindCount');const n=S.find.hits.length;
 if(!n){if(c)c.textContent=S.find.q?t('pdfFindNone'):'';return}
 S.find.at=(S.find.at+dir+n)%n;const hit=S.find.hits[S.find.at];
 if(c)c.textContent=t('pdfFindCount',{'الرقم':S.find.at+1,'العدد':n,n:S.find.at+1,total:n});
 scrollToPage(hit.page);
 setTimeout(()=>{const spans=[...document.querySelectorAll('.kpdf-sheet[data-index="'+hit.page+'"] .kpdf-hit')];for(const s of document.querySelectorAll('.kpdf-hit.is-current'))s.classList.remove('is-current');
  const target=spans[0];if(target){target.classList.add('is-current');target.scrollIntoView({block:'center'})}},120);
}

// ---------------------------------------------------------------------------------------------- translation
async function translate(scope){
 let source='';
 if(scope==='selection'){
  source=String(getSelection()?.toString()||'').trim();
  if(!source){toast(t('pdfTranslateSelectFirst'));return}
 }else source=(await panelText()).replace(/^.*\n/,S.textScope==='all'?'':'$&');
 source=source.trim();
 if(!source){toast(t('pdfTranslateNothing'));return}
 const pending=S.translation={title:t('pdfTranslating'),text:'',message:'',source};showSide('translate');
 const parts=[];let r;
 for(let pos=0;pos<source.length;){
  let end=Math.min(pos+20000,source.length);
  if(end<source.length){
   const cut=Math.max(source.lastIndexOf('\n',end-1),source.lastIndexOf(' ',end-1));
   if(cut>pos+10000)end=cut+1;
   else if(/[\uD800-\uDBFF]/.test(source[end-1]))end--;
  }
  const chunk=source.slice(pos,end);
  if(chunk.trim()){
   try{r=await api.translate(chunk)}catch{r={status:'failed'}}
   if(S.translation!==pending)return;
   if(r?.status!=='translated')break;
   parts.push(chunk.replace(chunk.trim(),()=>r.text));
  }else parts.push(chunk);
  pos=end;
  pending.title=t('pdfTranslating')+' '+Math.floor(pos/source.length*100)+'%';
  if(pos<source.length)refreshPanel();
 }
 if(r?.status==='translated')r={...r,text:parts.join('')};
 if(r?.status==='translated')S.translation={title:t('pdfTranslation'),text:r.text,to:r.to,source};
 else S.translation={title:t('pdfTranslation'),text:'',message:t(r?.status==='unsupported'?'translateNoModel':'translateLocalFailed'),google:!!r?.google&&source.length<=5000,source};
 refreshPanel();
}

// ---------------------------------------------------------------------------------------------- open / start
// The start page (Sami's design 2026-12-12, docs/project/pdf-editor.md «صفحة البداية»): a strip with the editor's name
// and its Settings gear; one card with the drop zone (choose, scan, paste a picture) beside eight tool tiles, each the
// editor's own feature (none invented: a tile whose feature this computer lacks is shown disabled and says so); the
// recent files (what this window's editor opened this session, then the PDFs and pictures in Downloads) as cards with
// their first page or picture, filtered by kind; and a status bar with the privacy note. File names are dir=auto but
// always aligned to the page's start, whatever their script.
const NUM_LOCALE=()=>lang==='ar'?'ar-u-nu-latn':'en-GB';
function fileSize(b){const mb=b>=1048576;return new Intl.NumberFormat(NUM_LOCALE(),{style:'unit',unit:mb?'megabyte':'kilobyte',unitDisplay:lang==='ar'?'long':'short',maximumFractionDigits:mb?1:0}).format(mb?b/1048576:Math.max(1,Math.round(b/1024)))}
function fileDate(ms){if(!ms)return '';const d=new Date(ms);return new Intl.DateTimeFormat(NUM_LOCALE(),{day:'numeric',month:'short',year:d.getFullYear()===new Date().getFullYear()?undefined:'numeric'}).format(d)}
// «قبل 10 دقائق», «قبل ساعتين», «أمس», then the date («8 ديسمبر»).
function fileWhen(ms){
 if(!ms)return '';const now=Date.now(),diff=now-ms,rtf=new Intl.RelativeTimeFormat(NUM_LOCALE(),{numeric:'auto'});
 if(diff<0)return fileDate(ms);
 if(diff<60000)return t('pdfHomeJustNow');
 // one minute and one hour read as people say them («قبل ساعة», not «قبل ساعة واحدة»)
 if(diff<3600000){const m=Math.floor(diff/60000);return m===1?t('pdfHomeMinuteAgo'):rtf.format(-m,'minute')}
 const day=d=>{const x=new Date(d);x.setHours(0,0,0,0);return x.getTime()},days=Math.round((day(now)-day(ms))/86400000);
 if(days===0){const hrs=Math.floor(diff/3600000);return hrs===1?t('pdfHomeHourAgo'):rtf.format(-hrs,'hour')}
 if(days===1)return rtf.format(-1,'day');
 return fileDate(ms);
}
// A count in words with the language's plural forms: key_zero/_one/_two/_few/_many/_other (the same six keys in both
// languages; English uses one and other, and zero for 0). keyOf names the key, so i18n-dead-qa sees its prefix.
function plural(n,keyOf){
 const cat=n===0?'zero':new Intl.PluralRules(lang==='ar'?'ar':'en').select(n);
 const num=new Intl.NumberFormat(NUM_LOCALE()).format(n);
 return t(keyOf(cat),{'العدد':num,n:num});
}
// A recent file's first page (a PDF) or picture as its card's picture (owner 2026-12-09, batch 2 item 7 follow-up;
// Sami 2026-12-12): drawn when the card comes into view, one file at a time, at the box's size; main keeps the picture
// (or that the file has none) and the card's line (pages, size, empty fields, draft) for the session, in memory, so
// another start page shows it at once. A file that cannot be read, is locked or is not a PDF or picture keeps its icon.
// The box has the same size with the icon or the picture, so nothing moves when one arrives.
const RECENT_THUMB={w:168,h:150};let recentQueue=Promise.resolve();
// A form with a text field still empty (read as the fields panel reads them, the first 30 pages at most).
async function emptyFields(doc){
 for(let i=1;i<=Math.min(doc.numPages,30);i++){
  let annots=[];try{annots=await (await doc.getPage(i)).getAnnotations({intent:'display'})}catch{}
  if(annots.some(a=>a.fieldType==='Tx'&&!a.readOnly&&!a.hidden&&!String(a.fieldValue??'').trim()))return true;
 }
 return false;
}
async function drawRecentThumb(id){
 const r=await api.downloadThumb(id);
 if(r?.png instanceof Uint8Array)return {blob:new Blob([r.png],{type:'image/png'}),meta:r.meta||null};
 if(!r?.ok||!(r.bytes instanceof Uint8Array))return {blob:null,meta:r?.meta||null};
 const keep=(png,meta)=>void api.downloadThumb(id,{stamp:r.stamp,png,meta}).catch(()=>{});
 const k=Math.min(2,Math.max(1,Math.ceil(window.devicePixelRatio||1)));
 const toPng=async canvas=>{const blob=await new Promise(done=>canvas.toBlob(done,'image/png'));return blob};
 if(r.kind==='image'){
  let bm;try{bm=await createImageBitmap(new Blob([r.bytes],{type:r.mime||'image/png'}))}catch{keep(null,null);return {blob:null,meta:null}}
  const meta={pages:0,w:bm.width,h:bm.height,empty:false,draft:false};
  try{
   // A header hint may be unavailable. Check decoded dimensions before allocating the preview.
   if(!fitsPicture(bm)){keep(null,null);return {blob:null,meta:null}}
   // the picture fills its box (object-fit: cover), so it is drawn at the size that covers the box
   const s=Math.min(1,Math.max(RECENT_THUMB.w*k/bm.width,RECENT_THUMB.h*k/bm.height)),canvas=h('canvas',{width:Math.max(1,Math.round(bm.width*s)),height:Math.max(1,Math.round(bm.height*s))});
   canvas.getContext('2d').drawImage(bm,0,0,canvas.width,canvas.height);
   const blob=await toPng(canvas);
   if(blob)void blob.arrayBuffer().then(b=>keep(new Uint8Array(b),meta)).catch(()=>{});else keep(null,meta);
   return {blob:blob||null,meta};
  }catch{keep(null,meta);return {blob:null,meta}}finally{bm.close?.()}
 }
 const lib=await loadPdfjs();
 const draft=scan(r.bytes,'KinanEditorData');
 // no onPassword: a locked file rejects at once and keeps its icon
 const task=lib.getDocument({...scanDecoders,data:r.bytes,isEvalSupported:false,enableXfa:false,cMapUrl:'../vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'../vendor/pdfjs/standard_fonts/',stopAtErrors:false});
 let doc;try{doc=await task.promise}catch{try{void task.destroy()?.catch?.(()=>{})}catch{}keep(null,null);return {blob:null,meta:null}}
 const meta={pages:doc.numPages,w:0,h:0,empty:await emptyFields(doc),draft};
 try{
  const page=await doc.getPage(1),one=page.getViewport({scale:1});
  const view=page.getViewport({scale:Math.min(RECENT_THUMB.w*k/one.width,RECENT_THUMB.h*k/one.height)});
  const canvas=h('canvas',{width:Math.max(1,Math.round(view.width)),height:Math.max(1,Math.round(view.height))});
  await page.render({canvasContext:canvas.getContext('2d'),canvas,viewport:view}).promise;
  const blob=await toPng(canvas);
  if(blob)void blob.arrayBuffer().then(b=>keep(new Uint8Array(b),meta)).catch(()=>{});else keep(null,meta);
  return {blob:blob||null,meta};
 }catch{keep(null,meta);return {blob:null,meta}}finally{try{void doc.destroy()?.catch?.(()=>{})}catch{}}
}
// The card's line: when · pages (a PDF), the picture's size, or «فيه حقول فارغة»; until those are read, when · size.
function recentMeta(d,meta){
 const when=fileWhen(d.at),parts=[when];
 if(meta?.empty)parts.push(t('pdfHomeEmptyFields'));
 else if(d.kind==='image'&&meta?.w&&meta?.h)parts.push('\u2066'+meta.w+' × '+meta.h+'\u2069'); // width × height, left to right in Arabic too
 else if(d.kind!=='image'&&meta?.pages)parts.push(plural(meta.pages,cat=>'pdfHomePages_'+cat));
 else if(d.size)parts.push(fileSize(d.size));
 return parts.filter(Boolean);
}
function paintMeta(li,d,meta){
 const line=li.querySelector('.kpdf-card-meta');if(!line)return;
 line.replaceChildren(...recentMeta(d,meta).flatMap((m,k)=>{const one=h('span',{text:m});return k?[h('span',{'aria-hidden':'true',text:'·'}),one]:[one]}));
 const badge=li.querySelector('.kpdf-card-badge');
 if(badge&&meta?.draft&&d.kind!=='image'){badge.textContent=t('pdfHomeBadgeDraft');badge.dataset.badge='draft'}
}
function recentThumb(li,d){
 const box=li.querySelector('.kpdf-card-thumb');
 recentQueue=recentQueue.then(()=>drawRecentThumb(d.id)).catch(()=>({blob:null,meta:null})).then(({blob,meta})=>{
  paintMeta(li,d,meta);
  if(!blob){li.dataset.thumb='none';return}
  const url=URL.createObjectURL(blob),img=h('img',{alt:'',draggable:'false'});
  img.onload=()=>{box.querySelector('.kpdf-card-icon')?.remove();box.prepend(img);box.classList.add('has-thumb');li.dataset.thumb='ok'};img.onerror=()=>{URL.revokeObjectURL(url);li.dataset.thumb='none'};img.src=url});
}
// Open a file, then run one of the editor's own tools on it (compress, recognise text, sign…): the start page's tiles
// for tools that work on an open file. The file opens in this tab (main's kinan:pdf-load); load() runs the tool.
async function openThen(act){
 S.pendingStart=act;
 const r=await openResult(api.openDialog());
 if(!r?.ok)S.pendingStart=null;
 return r;
}
async function runPending(){
 const act=S.pendingStart;S.pendingStart=null;if(!act||!S.pdf)return;
 if(act==='compress')return compressPdf();
 if(act==='signature')return setTool('signature');
 if(act==='split')return splitPdf();
 if(act==='to-images')return pagesToImages();
 if(act==='watermark')return watermarkDialog();
 if(act==='page-numbers')return pageNumbersDialog();
 if(act==='ocr'){
  S.textScope='all';showSide('text');
  await panelText();
  if(!S.scanned.length){toast(t('pdfHomeOcrNone'));return}
  return readScanned($('#kpdfScanNote [data-act="ocr-page"]'));
 }
}
// Merge from the start page: the PDFs chosen in the file picker, in the order chosen, as one new document (unsaved,
// saved on Save) - the same merge as the file tools' «Merge», which adds them to the open file.
async function mergeFromStart(){
 const picked=await api.pickFiles('pdf',true).catch(()=>null);
 if(!picked?.ok||!picked.files?.length){if(picked&&picked.error!=='cancelled')toast(t('pdfToolsFailed'));return}
 try{
  await loadComposer();const {PDFDocument}=window.PDFLib;const doc=await PDFDocument.create();
  for(const file of picked.files){const other=await PDFDocument.load(file.bytes);for(const page of await doc.copyPages(other,other.getPageIndices()))doc.addPage(page)}
  const name=picked.files.length===1?picked.files[0].name:t('pdfHomeMergedName')+'.pdf';
  const r=await api.openBytes(await doc.save({useObjectStreams:true}),name,{newTab:!!S.pdf});
  if(!r?.ok)toast(t('pdfToolsFailed'));
 }catch(error){console.error(error);toast(t('pdfToolsFailed'))}
}
// «Paste a picture» and Ctrl+V on the start page: the picture on the clipboard as a new one-page PDF.
async function pasteToPdf(blob){
 if(!blob){const r=await api.pasteImage().catch(()=>null);if(!r?.ok||!(r.png instanceof Uint8Array)){toast(t(r?.error==='too-big'?'pdfImageTooBig':'pdfHomePasteEmpty'));return}blob=new Blob([r.png],{type:'image/png'})}
 let list;try{list=await pictures(blob,'')}catch(error){toast(pictureMessage(error));return}
 if(list.length)await scansToPdf(list,t('pdfHomePastedName'));
}
document.addEventListener('paste',e=>{
 if(dialogs.isOpen()||S.editing||e.target.closest?.('input,textarea,[contenteditable]'))return;
 const item=[...(e.clipboardData?.items||[])].find(i=>i.kind==='file'&&/^image\//.test(i.type));
 // a file open: a picture on the clipboard is placed in the middle of what is seen, as the picture editor does
 if(S.pdf){if(!item)return;e.preventDefault();if(S.readOnly){toast(t('pdfLockedNote'));return}
  const at=viewPoint();if(at)void insertPicture(at.page,at.point,item.getAsFile());return}
 e.preventDefault();void pasteToPdf(item?.getAsFile()||null);
});
// The tiles and the list behind «All tools»: [act, icon, title, subtitle, run, state]. A state of 'off' shows the tile
// disabled with its reason (this computer cannot do it, or a private window may not).
function homeTools(info){
 const ocrOff=!S.ocrOk,priv=S.private;
 return {
  tiles:[
   ['tile-merge','pdf-merge','pdfHomeMerge','pdfHomeMergeHint',()=>void mergeFromStart()],
   ['tile-compress','pdf-compress','pdfHomeCompress','pdfHomeCompressHint',()=>void openThen('compress')],
   ['tile-images','image','pdfStartQuickImages','pdfHomeImagesHint',()=>void pickImagesToPdf()],
   ['tile-ocr','read-text','pdfHomeOcr',ocrOff?'pdfHomeUnavailable':'pdfHomeOcrHint',()=>void openThen('ocr'),ocrOff],
   ['tile-bg','bg-remove','imageBgRemove',priv?'pdfHomePrivateOff':'pdfHomeBgHint',()=>void api.imageEditor({focus:'bg'}).then(r=>{if(r&&!r.ok&&r.error!=='cancelled')toast(t('pdfToolsFailed'))}),priv],
   ['tile-signatures','signature-image','pdfSignMine',null,()=>void openThen('signature'),false,plural(info.sigs,cat=>'pdfHomeSigs_'+cat)],
   ['tile-screenshot','screenshot','pdfHomeShot',priv?'pdfHomePrivateOff':info.shot?'pdfHomeShotHint':'pdfHomeShotNone',()=>void api.latestScreenshot(true).then(r=>{if(!r?.ok)toast(t('pdfToolsFailed'))}),priv||!info.shot],
  ],
  more:[
   ['quick-open','folder','pdfStartQuickOpen','pdfStartQuickOpenHint',()=>void openDialog()],
   ['quick-scan','scanner','pdfStartQuickScan','pdfStartQuickScanHint',()=>void openScan()],
   ['quick-paste','clipboard','pdfHomePaste','pdfHomePasteHint',()=>void pasteToPdf(null)],
   ['quick-blank','page-add','pdfStartQuickBlank','pdfStartQuickBlankHint',()=>void blankDocument()],
   ['quick-link','link','pdfStartQuickLink','pdfStartQuickLinkHint',()=>showLinkRow()],
   ['quick-picture','edit','pdfHomeEditPicture','pdfHomeEditPictureHint',()=>void switchToPicture(),priv],
   ['quick-split','pdf-split','pdfSplit','pdfSplitEach',()=>void openThen('split')],
   ['quick-to-images','image-convert','pdfToImages','pdfHomeOpenFirst',()=>void openThen('to-images')],
   ['quick-watermark','watermark','pdfWatermark','pdfHomeOpenFirst',()=>void openThen('watermark')],
   ['quick-page-numbers','page-number','pdfPageNumbers','pdfHomeOpenFirst',()=>void openThen('page-numbers')],
  ]};
}
function toolTile([act,ic,label,hint,run,off,line]){
 const sub=line||(hint?t(hint):'');
 return h('button',{type:'button',class:'kpdf-tile','data-act':act,disabled:!!off,onclick:run},
  h('span',{class:'kpdf-tile-icon',html:icon(ic,20)}),
  h('span',{class:'kpdf-tile-text'},h('span',{class:'kpdf-tile-title',text:t(label)}),sub?h('span',{class:'kpdf-tile-sub',text:sub}):null));
}
// «All tools»: every tool the start page can begin with, in KINAN's own dialog; the tile says how many there are.
function allToolsList(info){const all=homeTools(info);return [...all.more.slice(0,3),...all.tiles,...all.more.slice(3)].filter(x=>!x[5])}
async function allToolsDialog(info){
 let chosen=null;
 const grid=h('div',{class:'kpdf-tiles kpdf-tiles-all'},...allToolsList(info).map(x=>{const b=toolTile(x);b.onclick=null;b.addEventListener('click',()=>{chosen=x[4];dialogs.close()});return b}));
 await dialogs.ask({name:'all-tools',title:t('pdfHomeAll'),body:grid,cancel:'cancel',wide:true,buttons:[{id:'cancel',label:t('close')}]});
 if(chosen)chosen();
}
function showLinkRow(){const row=$('#kpdfLinkRow'),input=$('#kpdfUrl');if(!row||!input)return;row.hidden=false;input.focus()}
function startView(error=''){
 const bar=h('header',{class:'kpdf-home-bar'},
  h('div',{class:'kpdf-home-name'},h('span',{class:'kpdf-home-icon',html:icon('pdf-editor',18)}),h('h1',{text:t('pdfEditorTitle')}),h('span',{class:'kpdf-chip kpdf-home-chip',text:t('kxSub_pdfEditorTitle')})),
  ib('settings',t('pdfHomeSettings'),()=>void api.openSettings(),{act:'home-settings'}));
 const card=h('div',{class:'kpdf-start-card kpdf-home-card'});
 const input=h('input',{type:'url',id:'kpdfUrl',placeholder:t('pdfStartLinkPlaceholder'),'aria-label':t('pdfStartLinkPlaceholder'),dir:'ltr',onkeydown:e=>{if(e.key==='Enter')openResult(api.openUrl(input.value));if(e.key==='Escape')$('#kpdfLinkRow').hidden=true}});
 const btn=(act,ic,label,run,primary)=>h('button',{type:'button',class:'kpdf-btn'+(primary?' primary':''),'data-act':act,onclick:run},h('span',{html:icon(ic,18)}).firstChild,h('span',{text:t(label)}));
 const drop=h('div',{class:'kpdf-drop',id:'kpdfDrop'},h('span',{class:'kpdf-drop-icon',html:icon('upload',26)}),
  h('p',{class:'kpdf-drop-title',text:t('pdfHomeDrop')}),
  h('p',{class:'kpdf-drop-formats',text:t('pdfHomeFormats')}),
  h('div',{class:'kpdf-drop-actions'},btn('open-file','folder','pdfHomeChoose',openDialog,true),btn('quick-scan','scanner','pdfStartQuickScan',()=>void openScan()),btn('quick-paste','clipboard','pdfHomePaste',()=>void pasteToPdf(null))),
  // «From a link» (in «All tools») shows the link field here (owner 2026-12-09, batch 2 item 7b: hidden until asked).
  h('div',{class:'kpdf-url kpdf-link',id:'kpdfLinkRow',hidden:true,role:'group','aria-label':t('pdfStartLink')},h('span',{class:'kpdf-url-icon',html:icon('link',16)}),input,
   h('button',{type:'button',class:'kpdf-btn','data-act':'open-url',onclick:()=>openResult(api.openUrl(input.value)),text:t('pdfStartOpen')})),
  error?h('p',{class:'kpdf-error',role:'alert',text:error}):null);
 const tiles=h('div',{class:'kpdf-tiles',role:'group','aria-label':t('pdfHomeAll')});
 const info={sigs:0,shot:false};
 const drawTiles=()=>{const all=homeTools(info);
  tiles.replaceChildren(...all.tiles.map(toolTile),toolTile(['tile-all','grid','pdfHomeAll',null,()=>void allToolsDialog(info),false,plural(allToolsList(info).length,cat=>'pdfHomeToolsCount_'+cat)]))};
 drawTiles();
 // The real counts and states: saved signatures, the newest screenshot, whether this computer reads text in pictures.
 void Promise.all([api.signatures().catch(()=>null),api.latestScreenshot(false).catch(()=>null),S.ocrOk==null?api.ocrAvailable?.().catch(()=>null):Promise.resolve({available:S.ocrOk})]).then(([sig,shot,ocr])=>{
  info.sigs=Array.isArray(sig?.list)?sig.list.length:0;info.shot=!!shot?.ok;S.ocrOk=!!ocr?.available;tiles.dataset.ready='1';drawTiles();
 });
 card.append(h('div',{class:'kpdf-home-top'},drop,tiles));
 const recent=h('section',{id:'kpdfRecent',class:'kpdf-home-recent','aria-label':t('pdfHomeRecent')});
 // One row of cards (pdf-editor.css: as many as the width holds, fewer when narrower; the rest a scroll away).
 const ul=h('ul',{class:'kpdf-cards'}),none=h('p',{class:'kpdf-muted kpdf-recent-none',hidden:true,text:t('pdfHomeFilterNone')});
 let filter='all',rows=[];
 const apply=()=>{let n=0;for(const li of rows){const on=filter==='all'||li.dataset.kind===filter;li.hidden=!on;if(on)n++}none.hidden=n>0||!rows.length;ul.scrollLeft=0;
  for(const b of seg.querySelectorAll('button')){const on=b.dataset.filter===filter;b.setAttribute('aria-selected',String(on));b.classList.toggle('selected',on)}};
 const seg=h('div',{class:'kpdf-seg kpdf-home-filter',role:'tablist','aria-label':t('pdfHomeRecent')},
  ...[['all','pdfHomeFilterAll'],['pdf','pdfHomeFilterPdf'],['image','pdfHomeFilterImages']].map(([id,key])=>h('button',{type:'button',role:'tab','data-filter':id,'aria-selected':String(id==='all'),class:id==='all'?'selected':'',text:t(key),onclick:()=>{filter=id;apply()}})));
 const empty=h('div',{class:'kpdf-home-empty',hidden:true},h('span',{class:'kpdf-home-empty-icon',html:icon('folder',22)}),
  h('div',{class:'kpdf-home-empty-text'},h('p',{class:'kpdf-home-empty-title',text:t('pdfHomeEmptyTitle')}),h('p',{class:'kpdf-muted',text:t('pdfHomeEmptyText')})));
 recent.append(h('div',{class:'kpdf-recent-head'},h('h2',{class:'kpdf-section-title',text:t('pdfHomeRecent')}),seg),ul,none,empty);
 card.append(recent);
 void api.recentDownloads().then(list=>{
  list=Array.isArray(list)?list:[];
  if(!list.length){empty.hidden=false;seg.hidden=true;return}
  rows=list.map(d=>{const kind=d.kind==='image'?'image':'pdf';
   const li=h('li',{'data-kind':kind,'data-name':String(d.name||'').toLowerCase()},h('button',{type:'button',class:'kpdf-card','data-download':d.id,title:d.name,onclick:()=>openResult(api.openDownload(d.id))},
    h('span',{class:'kpdf-card-thumb'},h('span',{class:'kpdf-card-icon',html:icon(kind==='image'?'image':'pdf-editor',26)}),
     h('span',{class:'kpdf-card-badge','data-badge':kind,text:t(kind==='image'?'pdfHomeBadgeImage':'pdfHomeBadgePdf')})),
    h('span',{class:'kpdf-card-name',dir:'auto',text:d.name}),
    h('span',{class:'kpdf-card-meta'})));
   paintMeta(li,d,null);ul.append(li);return li});
  const seen=new IntersectionObserver(es=>{for(const x of es)if(x.isIntersecting){seen.unobserve(x.target);recentThumb(x.target,list[rows.indexOf(x.target)])}},{rootMargin:'120px'});
  for(const li of rows)seen.observe(li);
  apply();
 }).catch(()=>{empty.hidden=false;seg.hidden=true});
 const status=h('footer',{class:'kpdf-status kpdf-home-status'},
  h('span',{class:'kpdf-private'},h('span',{html:icon('lock',14)}).firstChild,h('span',{text:t('pdfHomePrivacy')})),
  h('span',{class:'kpdf-status-end kpdf-home-hint',text:t('pdfHomeDragHint')}));
 return h('section',{class:'kpdf-view kpdf-start-view kpdf-home'},bar,h('div',{class:'kpdf-start'},card),status);
}
// Pictures from the computer (or dropped on the start page) as one new PDF, one picture per page.
async function pickImagesToPdf(){const r=await api.pickFiles('images',true).catch(()=>null);failedToast(r);if(r?.files?.length)await imagesToPdf(fileBlobs(r.files))}
async function imagesToPdf(files,name=''){
 const out=[];for(const f of files){try{out.push(...await pictures(f,f.name||''))}catch(error){toast(pictureMessage(error))}}
 // one picture: the PDF takes its name; shown whole, fitted to the page (owner 2026-12-13 15:04: it opened at 150%)
 if(!name&&files.length===1&&files[0].name)name=String(files[0].name).replace(/\.[^.]+$/,'');
 if(out.length)await scansToPdf(out,name||t('pdfStartImagesName'),{fit:'page'});
}
// A blank A4 page as a new document (here when nothing is open, else in a new tab).
async function blankDocument(){
 await loadComposer();const doc=await window.PDFLib.PDFDocument.create();doc.addPage([595.28,841.89]);
 const r=await api.openBytes(await doc.save({useObjectStreams:true}),t('pdfStartBlankName')+'.pdf',{newTab:!!S.pdf});
 if(!r?.ok)toast(t('pdfErrOpen'));
}
async function openDialog(){return openResult(api.openDialog())}
async function openResult(promise){
 const r=await promise;
 // a picture chosen in «فتح ملف» becomes a one-page PDF (main read it; the editor draws it)
 if(r?.ok&&Array.isArray(r.pictures)){await imagesToPdf(fileBlobs(r.pictures),String(r.name||'').replace(/\.[^.]+$/,''));return r}
 if(r&&!r.ok&&r.error!=='cancelled'){const msg=t({'not-pdf':'pdfErrNotPdf','too-big':'pdfErrTooBig','missing':'pdfErrMissing','network':'pdfErrNetwork','http':'pdfErrNetwork','bad-url':'pdfErrBadUrl'}[r.error]||'pdfErrOpen');
  if(!S.pdf){$('#app').replaceChildren(startView(msg))}else toast(msg)}
 return r;
}
async function load(token){
 S.token=token;
 const r=await api.doc(token);
 if(!r?.ok){render();return}
 await loadPdfjs();
 // a picture from the picture editor (PDF ↔ picture): one page the picture's shape, the picture filling it
 let bytes=new Uint8Array(r.bytes);
 if(r.picture){try{bytes=await pictureToPdf(r.picture)}catch(error){console.error(error);render();toast(t('pdfErrOpen'));return}}
 S.name=r.name;S.hasFile=r.hasFile;S.private=r.private;S.bytes=bytes;S.fitPage=r.fit==='page'||!!r.picture;
 document.title=r.name;
 await openBytes(S.bytes);
 // A document made here (scans, pictures, a blank one) is not on the disk yet: unsaved, and saved when asked.
 if(r.source==='new'&&S.pdf){S.savedKey='';lastDirty=null;changed()}
 // A tile of the start page asked for a tool on the file it opened (openThen).
 if(S.pdf)void runPending();
}
function askPassword(retry){
 return new Promise(resolve=>{
  const input=h('input',{type:'password','aria-label':t('pdfPassword'),autocomplete:'off'});
  const done=v=>{dlg.remove();resolve(v)};
  const dlg=h('div',{class:'kpdf-dialog',role:'dialog','aria-modal':'true'},h('div',{class:'kpdf-dialog-card'},
   h('h2',{text:t('pdfPasswordTitle')}),h('p',{class:'kpdf-muted',text:t(retry?'pdfPasswordWrong':'pdfPasswordNote')}),input,
   h('div',{class:'kpdf-dialog-row'},h('button',{type:'button',class:'kpdf-btn',text:t('cancel'),onclick:()=>done(null)}),h('button',{type:'button',class:'kpdf-btn primary',text:t('pdfStartOpen'),onclick:()=>done(input.value)}))));
  input.addEventListener('keydown',e=>{if(e.key==='Enter')done(input.value);if(e.key==='Escape')done(null)});
  document.body.append(dlg);input.focus();
 });
}
// A file saved here keeps its items as data: they come back as items (moved, edited, deleted like new ones) and the
// file under them is the one without their drawing, so a save writes each of them once. A file changed elsewhere so
// that the data no longer matches opens as it is (its items stay drawn in the page).
async function restoreItems(bytes){
 // Only a file saved here with its items needs the device's fonts before it shows (their faces); any other file opens
 // without waiting for the font list (a scan of every font file on Windows, owner 2026-12-11 item 2).
 if(!scan(bytes,'KinanEditorData'))return {bytes,pages:null,fallback:false};
 if(!S.fonts.families.length){try{S.fonts=await api.fonts()}catch{}}
 let r=null;
 try{const c=await loadComposer();r=await c.restore(bytes)}catch(error){console.error(error);r=null}
 if(!r||!r.bytes)return {bytes,pages:null,fallback:!!r?.fallback};
 for(const [id,a] of Object.entries(r.assets||{}))if(!S.assets.has(id)){try{const bytes_=b64decode(a.data);S.assets.set(id,{mime:a.mime,data:a.data,url:URL.createObjectURL(new Blob([bytes_],{type:a.mime}))})}catch{}}
 const def=S.fonts.families.find(f=>f.family===S.fonts.defaultFamily)||S.fonts.families[0];
 const pages=r.pages.map(list=>list.map(item=>{
  if(!item.font&&!item.fontFamily)return item;
  const fam=S.fonts.families.find(f=>f.family===item.fontFamily)||S.fonts.families.find(f=>f.regular===item.font)||def;
  return {...item,font:fam?.regular||item.font,fontBold:fam?.bold||''};
 }));
 return {bytes:new Uint8Array(r.bytes),pages};
}
function scan(bytes,word){
 const w=[...word].map(c=>c.charCodeAt(0));
 outer:for(let i=bytes.indexOf(w[0]);i>=0&&i<=bytes.length-w.length;i=bytes.indexOf(w[0],i+1)){for(let k=1;k<w.length;k++)if(bytes[i+k]!==w[k])continue outer;return true}
 return false;
}
async function openBytes(bytes){
 const restored=await restoreItems(bytes);
 if(restored.pages){bytes=restored.bytes;S.bytes=restored.bytes}
 const task=pdfjs.getDocument({...scanDecoders,data:bytes.slice(),isEvalSupported:false,enableXfa:false,cMapUrl:'../vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'../vendor/pdfjs/standard_fonts/',stopAtErrors:false});
 let locked=false;
 task.onPassword=async(update,reason)=>{locked=true;const pw=await askPassword(reason===pdfjs.PasswordResponses.INCORRECT_PASSWORD);if(pw==null){task.destroy();render()}else update(pw)};
 let pdf;
 try{pdf=await task.promise}catch{if(!S.pdf)$('#app').replaceChildren(startView(t('pdfErrOpen')));return}
 void S.pdf?.destroy?.()?.catch?.(()=>{});
 S.pdf=pdf;S.locked=locked;S.readOnly=locked;
 S.pages=[];S.values={};S.changed=new Set();S.undo=[];S.redo=[];S.sel=null;S.editing=null;S.textCache.clear();S.ocr.clear();S.spots.clear();S.selPages.clear();S.current=0;S.translation=null;
 // The first page shows first (owner 2026-12-11 item 2): every page's size is asked at once (not one after another),
 // and the form fields and the device's font list follow once it is drawn (afterOpen). check:pdf-open-speed.
 S.pages=await Promise.all(Array.from({length:pdf.numPages},(_,i)=>pdf.getPage(i+1).then(page=>{const vp=page.getViewport({scale:1});return {src:i,w:vp.width,h:vp.height,rot:0,items:restored.pages?.[i]||[]}})));
 S.flattenedElsewhere=restored.fallback;
 S.fields=[];S.panel='pages';
 if(!S.font&&S.fonts.families.length)S.font=S.fonts.defaultFamily;
 S.savedKey=snapshot();lastDirty=null;
 if(S.tool!=='select'&&S.readOnly)S.tool='select';
 render();
 requestAnimationFrame(()=>{if(S.fitPage)fitPage();else fitWidth();setZoom(S.zoom)});
 changed();
 void afterOpen(pdf);
}
// What the first page did not wait for: the form fields (the Fields panel opens when there are some, as before, and the
// values they hold count as the file's saved state) and the font list for the text tools.
async function afterOpen(pdf){
 await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
 if(S.pdf!==pdf)return;
 const clean=snapshot()===S.savedKey;
 await readFields(pdf);
 if(S.pdf!==pdf)return;
 if(clean){S.savedKey=snapshot();lastDirty=null}
 if(uniqueFields().length){
  if(S.panel==='pages')S.panel='fields';
  const main=$('#kpdfMain'),top=main?.scrollTop||0,left=main?.scrollLeft||0;
  render();const again=$('#kpdfMain');if(again){again.scrollTop=top;again.scrollLeft=left}
 }
 changed();
 if(!S.fonts.families.length){try{S.fonts=await api.fonts()}catch{}}
 if(S.pdf!==pdf)return;
 if(!S.font)S.font=S.fonts.defaultFamily;
 refreshProps();
}
async function reopen(bytes,name){
 S.bytes=new Uint8Array(bytes);
 const keep={zoom:S.zoom,panel:S.panel,current:S.current,tool:S.tool};
 await openBytes(S.bytes);
 // the new name only once the saved file is open again (with its items), so nothing reads the old state under it
 S.name=name||S.name;document.title=S.name;
 S.panel=keep.panel;S.tool=keep.tool;render();setZoom(keep.zoom);scrollToPage(Math.min(keep.current,S.pages.length-1));
}

// ---------------------------------------------------------------------------------------------- keys, drop, links
document.addEventListener('keydown',e=>{
 const ctrl=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
 const typing=e.target.closest?.('input,textarea,select,[contenteditable]');
 if(ctrl&&k==='s'){e.preventDefault();void (e.shiftKey?saveDialog():quickSave());return}
 if(ctrl&&(k==='p'||(!e.altKey&&!e.shiftKey&&e.code==='KeyP'))){e.preventDefault();void printDoc();return}
 if(ctrl&&k==='f'&&!e.shiftKey&&S.pdf){e.preventDefault();openFind();return}
 if(ctrl&&k==='o'){e.preventDefault();void openDialog();return}
 if(ctrl&&(k==='='||k==='+')){e.preventDefault();stepZoom(1);return}
 if(ctrl&&k==='-'){e.preventDefault();stepZoom(-1);return}
 if(ctrl&&k==='0'){e.preventDefault();setZoom(1);return}
 if(e.key==='F4'&&!ctrl&&!e.altKey&&S.pdf){e.preventDefault();toggleProps();return}
 if(typing)return;
 if(ctrl&&k==='z'&&!e.shiftKey){e.preventDefault();undo();return}
 if(ctrl&&(k==='y'||(k==='z'&&e.shiftKey))){e.preventDefault();redo();return}
 if(ctrl)return;
 if(e.key==='Delete'||e.key==='Backspace'){if(S.sel){e.preventDefault();deleteSelected()}return}
 if(S.poly&&(e.key==='Enter'||e.key==='Escape')){e.preventDefault();if(e.key==='Enter')finishPoly();else cancelPoly();return}
 if(e.key==='Escape'&&closePropsMore())return;
 if(e.key==='Escape'){closeMenus();if(S.sel){S.sel=null;hideFormatBar();for(let i=0;i<S.pages.length;i++)drawItems(i)}else closeFind(true);return}
 if(S.sel&&/^Arrow/.test(e.key)){e.preventDefault();const item=selectedItem();const d=e.shiftKey?10:1;pushUndo();
  const dx=e.key==='ArrowLeft'?-d:e.key==='ArrowRight'?d:0,dy=e.key==='ArrowUp'?-d:e.key==='ArrowDown'?d:0;
  item.x+=dx;item.y+=dy;if(LINE_TOOLS.includes(item.type)){item.x2+=dx;item.y2+=dy}if(item.type==='ink')item.strokes=item.strokes.map(st=>st.map(q=>[q[0]+dx,q[1]+dy]));if(item.type==='polyline')item.points=item.points.map(q=>[q[0]+dx,q[1]+dy]);drawItems(S.sel.page);changed();return}
 if(!S.pdf||S.readOnly&&!['v','h'].includes(k))return;
 // One key per tool (shown in its tooltip); M and U pick the last mark and the last shape.
 const map={v:'select',h:'hand',t:'text',x:'cross',r:'rect',o:'ellipse',a:'arrow',p:'ink',l:'marker',e:'eraser',w:'whiteout',d:'date',g:'signature',m:S.last.marks,u:S.last.shapes};
 if(map[k]&&!e.altKey){e.preventDefault();setTool(map[k])}
});
// ---------------------------------------------------------------------------------------------- pictures
// A picture (dropped, pasted, chosen, scanned) is kept once under an id as PNG or JPEG bytes (base64, so it travels in
// the saved file's editor data); items name it. Other formats (WebP, GIF, BMP, SVG…) are redrawn as PNG.
const b64encode=u8=>{let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s)};
function b64decode(s){const bin=atob(String(s||''));const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out}
const newKey=()=>Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-4);
// Every picture format (owner 2026-12-08 20:24): PNG and JPEG go in as they are; what Chromium decodes (WebP, GIF's
// first frame, BMP, ICO, AVIF) is redrawn on a canvas as PNG, or JPEG when it has no transparency (smaller for
// photos); SVG is drawn at 300 dpi; TIFF (each frame) and HEIC/HEIF are converted by Windows in main.
const PICTURE_EXT=/\.(png|jpe?g|jpe|jfif|webp|gif|bmp|dib|ico|avif|svg|tiff?|heic|heif)$/i;
class PictureError extends Error{constructor(key,format){super(key);this.key=key;this.format=format}}
function pictureMessage(error){const f=error?.format||'';return t(error?.key||'pdfImageFormatFailed',{'الصيغة':f,format:f})}
const PICTURE_LIMITS=window.KinanPdfPictureGate?window.KinanPdfPictureGate.limits():{edge:16384,maxPixels:64000000,maxBytes:40*1024*1024,remoteMaxBytes:25*1024*1024};
const PICTURE_DIM=window.KinanImageDimensions||{imageDimensions:()=>null,pictureFits:()=>true,svgDimensions:()=>null};
const PICTURE_GATE=window.KinanPdfPictureGate||{checkBytes:()=>null,checkHeader:()=>null,maxDataUrlLength:()=>Infinity,formatOf:(k,l)=>l||String(k||'').toUpperCase()};
const fitsPicture=size=>PICTURE_DIM.pictureFits(size,PICTURE_LIMITS);
async function pictureKind(blob,name='',rawHead=null){
 const b=rawHead||new Uint8Array(await blob.slice(0,1024).arrayBuffer()),a=(i,n)=>String.fromCharCode(...b.subarray(i,i+n));
 if(b[0]===0x89&&a(1,3)==='PNG')return 'png';
 if(b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return 'jpeg';
 if(a(0,4)==='RIFF'&&a(8,4)==='WEBP')return 'webp';
 if(/^GIF8[79]a$/.test(a(0,6)))return 'gif';
 if(a(0,2)==='BM')return 'bmp';
 if(a(0,4)==='II*\u0000'||a(0,4)==='MM\u0000*')return 'tiff';
 if(a(4,4)==='ftyp'){const brand=a(8,4);if(/^(avif|avis)$/.test(brand))return 'avif';if(/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand))return 'heic'}
 if(b[0]===0&&b[1]===0&&b[2]===1&&b[3]===0)return 'ico';
 const head=new TextDecoder().decode(b).replace(/^\ufeff/,'').trimStart();
 if(/<svg[\s>]/i.test(head)&&(/^</.test(head)))return 'svg';
 return /^image\//.test(blob.type||'')?blob.type.slice(6):(String(name).split('.').pop()||'').toLowerCase();
}
const FORMAT_LABEL={tiff:'TIFF',heic:'HEIC',webp:'WebP',gif:'GIF',bmp:'BMP',ico:'ICO',avif:'AVIF',svg:'SVG'};
// A drawn picture as PNG (some transparency) or JPEG (none), at most 4000 px on its longer side.
async function canvasPicture(source,W,H,label=''){
 if(!fitsPicture({width:W,height:H}))throw new PictureError('pdfImageTooBig',label);
 const k=Math.min(1,4000/Math.max(W,H)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(W*k));c.height=Math.max(1,Math.round(H*k));
 const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(source,0,0,c.width,c.height);
 const d=g.getImageData(0,0,c.width,c.height).data;let alpha=false;for(let i=3;i<d.length;i+=4)if(d[i]<255){alpha=true;break}
 return new Promise(r=>c.toBlob(r,alpha?'image/png':'image/jpeg',.92));
}
async function svgPicture(blob){
 const text=await blob.text();
 const url=URL.createObjectURL(new Blob([text],{type:'image/svg+xml'}));
 try{
  const img=new Image();img.src=url;await img.decode();
  let w=img.naturalWidth,hh=img.naturalHeight;
  if(w>0&&hh>0&&!fitsPicture({width:w,height:hh}))throw new PictureError('pdfImageTooBig','SVG');
  const svg=new DOMParser().parseFromString(text,'image/svg+xml').documentElement;
  const vb=(svg.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
  // When the SVG has a relative or missing dimension, use the viewBox as a pair.
  const absoluteLength=value=>/^\s*[+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:px|cm|mm|q|in|pc|pt)?\s*$/i.test(value||'');
  if((!absoluteLength(svg.getAttribute('width'))||!absoluteLength(svg.getAttribute('height')))&&
     vb.length===4&&vb.every(Number.isFinite)&&vb[2]>0&&vb[3]>0){w=vb[2];hh=vb[3]}
  if(!(w>0&&hh>0)){w=300;hh=150}
  const k=Math.min(300/96,4000/Math.max(w,hh));return await canvasPicture(img,w*k,hh*k)
 }finally{URL.revokeObjectURL(url)}
}
// Any picture -> PNG/JPEG blobs (more than one for a multi-page TIFF). Throws PictureError with the message to show.
async function pictures(blob,name=''){
 if(!blob||!blob.size)throw new PictureError('pdfImageFormatFailed','');
 const head=new Uint8Array(await blob.slice(0,8192).arrayBuffer());
 const kind=await pictureKind(blob,name,head);
 const label=FORMAT_LABEL[kind]||String(kind||'').toUpperCase();
 const tooBig=PICTURE_GATE.checkBlob(blob,kind,PICTURE_LIMITS,label);
 if(tooBig)throw new PictureError(tooBig.key,tooBig.format);
 const headerError=PICTURE_GATE.checkHeader(head,kind,PICTURE_LIMITS);
 if(headerError)throw new PictureError(headerError,label);
 // Direct drops skip the picker. The AVIF hint needs the complete bounded file.
 if(kind==='avif'){
  const bytes=head.length===blob.size?head:new Uint8Array(await blob.arrayBuffer());
  const size=PICTURE_DIM.avifStillDimensions(bytes);
  if(size&&!fitsPicture(size))throw new PictureError('pdfImageTooBig',label);
 }
 if(kind==='svg'||kind==='svg+xml'){
  const svgSize=PICTURE_DIM.svgDimensions(head,true);
  if(svgSize&&!fitsPicture(svgSize))throw new PictureError('pdfImageTooBig','SVG');
 }
 if(kind==='png'||kind==='jpeg')return [blob.type==='image/'+kind?blob:new Blob([blob],{type:'image/'+kind})];
 if(kind==='tiff'||kind==='tif'||kind==='heic'||kind==='heif'){
  const r=await api.convertImage(new Uint8Array(await blob.arrayBuffer()),name).catch(()=>null);
  if(r?.ok&&r.images?.length){
   const out=[];
   for(const x of r.images){
    const bytes=x?.bytes instanceof Uint8Array?x.bytes:new Uint8Array(),size=PICTURE_DIM.imageDimensions(bytes);
    if(!bytes.byteLength||bytes.byteLength>PICTURE_LIMITS.maxBytes||!size||size.kind!=='png'||!fitsPicture(size))throw new PictureError('pdfImageTooBig',r?.format||label);
    out.push(new Blob([bytes],{type:'image/png'}));
   }
   return out;
  }
  throw new PictureError(r?.messageKey||'pdfImageFormatFailed',r?.format||label);
 }
 try{
  if(kind==='svg'||kind==='svg+xml')return [await svgPicture(blob)];
  const bm=await createImageBitmap(blob);try{
   if(!fitsPicture({width:bm.width,height:bm.height}))throw new PictureError('pdfImageTooBig',label);
   return [await canvasPicture(bm,bm.width,bm.height,label)];
  }finally{bm.close?.()}
 }catch(error){if(error instanceof PictureError)throw error;throw new PictureError('pdfImageFormatFailed',label)}
}
async function addPicture(blob,{whiteToClear=0}={}){
 const head=new Uint8Array(await blob.slice(0,1024).arrayBuffer());
 const header=PICTURE_DIM.imageDimensions(head);
 if(header&&!fitsPicture(header))throw new PictureError('pdfImageTooBig','PNG');
 const bitmap=await createImageBitmap(blob);
 const W=bitmap.width,H=bitmap.height;
 let mime=blob.type,bytes=null;
 try{
  if(!W||!H)throw Error('empty');
  if(!fitsPicture({width:W,height:H}))throw new PictureError('pdfImageTooBig','PNG');
  const max=3000,scale=Math.min(1,max/Math.max(W,H));
  if((mime==='image/png'||mime==='image/jpeg')&&!whiteToClear&&scale===1)bytes=new Uint8Array(await blob.arrayBuffer());
  else{
   const c=document.createElement('canvas');
   c.width=Math.max(1,Math.round(W*scale));c.height=Math.max(1,Math.round(H*scale));
   const g=c.getContext('2d',{willReadFrequently:!!whiteToClear});g.drawImage(bitmap,0,0,c.width,c.height);
   if(whiteToClear)clearWhite(g,c.width,c.height,whiteToClear);
   const encoded=await new Promise(r=>c.toBlob(r,'image/png'));
   if(!encoded)throw Error('image encoding failed');
   mime='image/png';bytes=new Uint8Array(await encoded.arrayBuffer());
  }
 }finally{bitmap.close?.()}
 const id=newKey(),data=b64encode(bytes);
 S.assets.set(id,{mime,data,url:URL.createObjectURL(new Blob([bytes],{type:mime})),w:W,h:H});
 return {id,w:W,h:H};
}
// White (and near-white, up to the threshold 1..100) becomes transparent, with a soft edge so ink keeps its outline.
// The cut is ui/editor-tools.js clearBackdrop, shared with the picture editor's «إزالة الخلفية» (owner 2026-12-14); with
// white it is this function's own loop, byte for byte (scripts/unified-editor-qa.js).
function clearWhite(g,w,h,threshold){
 const img=g.getImageData(0,0,w,h);
 window.KinanEditorTools.clearBackdrop(img.data,w,h,threshold);
 g.putImageData(img,0,0);
}
// Placed with its middle at the point, at most 40% of the page wide (and never bigger than its own pixels).
async function insertPicture(i,p,blob,options={}){
 let list;try{list=await pictures(blob,blob?.name||'')}catch(error){toast(pictureMessage(error));return null}
 let id=null;try{for(const [n,one] of list.entries())id=await insertOnePicture(i,{x:p.x+n*16,y:p.y+n*16},one,options)}catch(error){toast(pictureMessage(error));return null}
 return id;
}
async function insertOnePicture(i,p,blob,options={}){
 const pic=await addPicture(blob,options);const entry=S.pages[i],d=displaySize(entry);
 // sized against the page as it is seen (a turned page swaps its width and height), then kept wholly on it
 const k=Math.min(1,(d.w*0.4)/(pic.w*0.75),(d.h*0.4)/(pic.h*0.75));
 const w=Math.max(8,pic.w*0.75*k),hh=Math.max(8,pic.h*0.75*k);
 addItem(i,{type:'image',asset:pic.id,...placeBox(entry,p,w,hh),...(options.kind?{kind:options.kind}:{})});showFormatBar();
 return pic.id;
}
function addTextAt(i,p,text){
 const f=currentFont();const clean=String(text||'').replace(/\r\n?/g,'\n').trim().slice(0,5000);if(!clean)return;
 addItem(i,{type:'text',text:clean,x:p.x,y:p.y,w:0,size:S.size,color:toolColour(),bold:false,align:'start',angle:-S.pages[i].rot%360||0,...f});
}
// ---------------------------------------------------------------------------------------------- signature (item 8)
// «Attach a picture as a signature»: a PNG/JPG from the OS file picker, its white background optionally cleared (a
// threshold slider), trimmed to the ink, then placed where the page is pressed as an image item (move, resize). The
// pictures can be kept in «My signatures», a list stored in this profile's folder on this device only.
function b64ofBlob(blob){return blob.arrayBuffer().then(b=>b64encode(new Uint8Array(b)))}
// The picture as the signature: white cleared up to the threshold (0 = kept), trimmed to what is left, at most 1600 px.
async function signaturePng(blob,threshold){
 const bm=await createImageBitmap(blob);const k=Math.min(1,1600/Math.max(bm.width,bm.height));
 const c=document.createElement('canvas');c.width=Math.max(1,Math.round(bm.width*k));c.height=Math.max(1,Math.round(bm.height*k));
 const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(bm,0,0,c.width,c.height);bm.close?.();
 if(threshold>0)clearWhite(g,c.width,c.height,threshold);
 // trim to the pixels that still show
 const d=g.getImageData(0,0,c.width,c.height).data;let x0=c.width,y0=c.height,x1=-1,y1=-1;
 for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(d[(y*c.width+x)*4+3]>16){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
 let out=c;
 if(x1>=x0&&y1>=y0&&(x1-x0+1<c.width||y1-y0+1<c.height)){const pad=4;x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1=Math.min(c.width-1,x1+pad);y1=Math.min(c.height-1,y1+pad);
  out=document.createElement('canvas');out.width=x1-x0+1;out.height=y1-y0+1;out.getContext('2d').drawImage(c,x0,y0,out.width,out.height,0,0,out.width,out.height)}
 return new Promise(r=>out.toBlob(r,'image/png'));
}
// The signature dialog as PDF24 has it (owner 2026-12-13, image-81207b0e2a5b, image-876f91ca3559): «اختيار توقيع» lists
// the saved signatures (kept in this profile's folder on this device only, api.signatures) to pick or delete, with
// «+ توقيع جديد»; a new one is made on one of four tabs - كتابة (the name in handwriting fonts bundled with KINAN,
// vendor/pdf/signature-fonts, Arabic-capable ones first; a font without Arabic is left out for an Arabic name), رسم
// (drawn with the mouse or a pen), رفع صورة (a picture, its white cleared) and كاميرا (a photo of a signature on
// paper, its white cleared) - in a colour from the swatches; «تطبيق» keeps it in the list (not in a private window)
// and arms the tool: the next press on the page places it. «رجوع» goes back to the list.
const SIG_FONTS=[['KSig Ruqaa',1],['KSig Alkalami',1],['KSig Marhey',1],['KSig Dancing',0],['KSig Vibes',0],['KSig Sacramento',0],['KSig Caveat',0]];
const HAS_ARABIC=/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const sigFontsFor=text=>SIG_FONTS.filter(f=>f[1]||!HAS_ARABIC.test(text));
async function sigTextPng(text,family,colour){
 const px=72;try{await document.fonts.load(px+'px "'+family+'"',text)}catch{}
 const c=document.createElement('canvas'),g=c.getContext('2d');g.font=px+'px "'+family+'"';
 const w=Math.ceil(g.measureText(text).width)+px;c.width=Math.max(40,w);c.height=Math.round(px*2);
 g.font=px+'px "'+family+'"';g.fillStyle=cssColour(rgbOf(colour));g.textAlign='center';g.textBaseline='middle';g.direction=HAS_ARABIC.test(text)?'rtl':'ltr';
 g.fillText(text,c.width/2,c.height/2);
 return signaturePng(await new Promise(r=>c.toBlob(r,'image/png')),0);
}
async function signatureDialog(){
 if(S.readOnly||dialogs.isOpen())return;
 let colour='ink',tab='type',font=0,made=null,n=0,stream=null;const strokes=[];
 const stopCamera=()=>{if(stream){for(const tr of stream.getTracks())tr.stop();stream=null}};
 const body=h('div',{class:'kpdf-dialog-body kpdf-sig2'});
 const applyBtn=h('button',{type:'button',class:'kpdf-btn primary','data-act':'sig-apply','data-answer':'insert',disabled:true,onclick:()=>void apply()},h('span',{text:t('pdfSignApply')}));
 const setMade=b=>{made=b||null;applyBtn.disabled=!made};
 async function apply(){
  // armed and closed at once (a press on the page right after «تطبيق» places it); kept in the list meanwhile
  if(!made)return;const blob=made;S.sigArmed={blob};stopCamera();dialogs.close();
  if(!S.private){const r=await api.signatureSave(await b64ofBlob(blob)).catch(()=>null);if(!r?.ok)toast(t('pdfSignKeepFailed'))}
 }
 // the list of saved signatures
 async function listScreen(){
  stopCamera();setMade(null);
  const saved=await api.signatures().catch(()=>null);const items=Array.isArray(saved?.list)?saved.list:[];
  const list=h('div',{class:'kpdf-sig-list','data-field':'sig-list'});
  if(!items.length)list.append(h('p',{class:'kpdf-muted','data-field':'sig-none',text:t('pdfSignNoneYet')}));
  for(const x of items){const url='data:image/png;base64,'+x.data;
   list.append(h('div',{class:'kpdf-sig-card'},
    h('button',{type:'button',class:'kpdf-sig-use','data-sig':x.id,'aria-label':t('pdfSignUse'),title:t('pdfSignUse'),onclick:()=>{S.sigArmed={blob:new Blob([b64decode(x.data)],{type:'image/png'})};dialogs.close()}},h('img',{src:url,alt:''})),
    S.private?null:h('button',{type:'button',class:'k-ib kpdf-sig-del','data-sig-del':x.id,'aria-label':t('pdfSignDelete'),title:t('pdfSignDelete'),'data-k-tip':t('pdfSignDelete'),html:icon('trash',16),onclick:async()=>{
     const r=await api.signatureDelete(x.id).catch(()=>null);if(r?.ok)void listScreen()}})))}
  body.replaceChildren(list,h('div',{class:'kpdf-sig2-foot'},h('button',{type:'button',class:'kpdf-btn primary','data-act':'sig-new',onclick:()=>newScreen()},h('span',{text:'+ '+t('pdfSignNew')}))));
 }
 // a new signature, on four tabs
 function newScreen(){
  const panel=h('div',{class:'kpdf-sig2-panel',role:'tabpanel'});
  const tabs=h('div',{class:'kpdf-sig2-tabs',role:'tablist','aria-label':t('pdfSignNew')});
  const TABS=[['type','pdfSignTabType'],['draw','pdfSignTabDraw'],['upload','pdfSignTabUpload'],['camera','pdfSignTabCamera']];
  const showTab=id=>{tab=id;stopCamera();setMade(null);for(const b of tabs.children){const on=b.dataset.sigTab===id;b.setAttribute('aria-selected',String(on));b.classList.toggle('selected',on);b.tabIndex=on?0:-1}
   panel.replaceChildren(...({type:typeTab,draw:drawTab,upload:uploadTab,camera:cameraTab}[id])())};
  for(const [id,key] of TABS)tabs.append(h('button',{type:'button',role:'tab','data-sig-tab':id,'aria-selected':'false',onclick:()=>showTab(id),
   onkeydown:e=>{const k=TABS.findIndex(x=>x[0]===tab),rtl=document.documentElement.dir==='rtl',d={ArrowRight:rtl?-1:1,ArrowLeft:rtl?1:-1}[e.key];if(!d)return;e.preventDefault();const nx=TABS[(k+d+TABS.length)%TABS.length][0];showTab(nx);tabs.querySelector('[data-sig-tab="'+nx+'"]').focus()}},h('span',{text:t(key)})));
  const swatches=swatchRow(colour,c=>{colour=c;refreshColour()});swatches.dataset.field='sig-colours';
  let refreshColour=()=>{};
  function typeTab(){
   const name=h('input',{type:'text',class:'kpdf-save-name','data-field':'sig-name',dir:'auto',maxlength:'60',placeholder:t('pdfSignYourName'),'aria-label':t('pdfSignYourName'),spellcheck:'false'});
   const fonts=h('div',{class:'kpdf-sig2-fonts','data-field':'sig-fonts',role:'listbox','aria-label':t('pdfSignTabType')});
   const draw=()=>{const text=name.value.trim(),shown=sigFontsFor(text||'x');if(font>=shown.length)font=0;fonts.replaceChildren();
    shown.forEach((f,k)=>fonts.append(h('button',{type:'button',role:'option',class:'kpdf-sig2-font','data-font':f[0],'aria-selected':String(k===font),
     onclick:()=>{font=k;draw();void make()}},h('span',{dir:'auto',class:text?'':'is-empty',style:{'font-family':'"'+f[0]+'"',color:text?cssColour(rgbOf(colour)):null},text:text||t('pdfSignYourName')}))))};
   const make=async()=>{const text=name.value.trim(),k=++n;if(!text){setMade(null);return}const f=sigFontsFor(text)[font];const b=await sigTextPng(text,f[0],colour).catch(()=>null);if(k===n)setMade(b)};
   name.addEventListener('input',()=>{draw();void make()});refreshColour=()=>{draw();void make()};
   draw();queueMicrotask(()=>name.focus());
   return [name,fonts];
  }
  function drawTab(){
   const c=h('canvas',{class:'kpdf-sig2-pad','data-field':'sig-pad',width:'640',height:'220','aria-label':t('pdfSignTabDraw')});strokes.length=0;
   const paint=()=>{const g=c.getContext('2d');g.clearRect(0,0,c.width,c.height);g.strokeStyle=cssColour(rgbOf(colour));g.lineWidth=4;g.lineCap='round';g.lineJoin='round';
    for(const st of strokes){g.beginPath();st.forEach(([x,y],j)=>j?g.lineTo(x,y):g.moveTo(x,y));if(st.length===1)g.lineTo(st[0][0]+.1,st[0][1]);g.stroke()}};
   const at=e=>{const r=c.getBoundingClientRect();return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]};
   const make=async()=>{if(!strokes.length){setMade(null);return}const k=++n;const b=await signaturePng(await new Promise(r=>c.toBlob(r,'image/png')),0).catch(()=>null);if(k===n)setMade(b)};
   c.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();try{c.setPointerCapture(e.pointerId)}catch{}strokes.push([at(e)]);paint();
    const mv=ev=>{strokes.at(-1).push(at(ev));paint()},up=()=>{c.removeEventListener('pointermove',mv);c.removeEventListener('pointerup',up);c.removeEventListener('pointercancel',up);void make()};
    c.addEventListener('pointermove',mv);c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up)});
   refreshColour=()=>{paint();void make()};
   return [c,h('div',{class:'kpdf-sig2-row'},h('span',{class:'kpdf-muted',text:t('pdfSignDrawHint')}),h('button',{type:'button',class:'kpdf-btn','data-act':'sig-clear-pad',onclick:()=>{strokes.length=0;paint();setMade(null)}},h('span',{text:t('pdfSignClear')})))];
  }
  function picturePreview(){return h('div',{class:'kpdf-sig-preview','data-field':'sig-preview'},h('span',{class:'kpdf-muted',text:t('pdfSignNone')}))}
  function uploadTab(){
   const preview=picturePreview();let picked=null;refreshColour=()=>{};
   const clear=h('input',{type:'checkbox','data-field':'sig-clear',checked:true});
   const level=h('input',{type:'range',class:'kpdf-range',min:'1',max:'100',value:'40','data-field':'sig-threshold','aria-label':t('pdfSignThreshold')});
   const make=async()=>{if(!picked)return;const k=++n;const b=await signaturePng(picked,clear.checked?Number(level.value):0).catch(()=>null);if(k!==n)return;level.disabled=!clear.checked;
    preview.replaceChildren(b?h('img',{src:URL.createObjectURL(b),alt:t('pdfSignTool')}):h('span',{class:'kpdf-error',text:t('pdfSignBad')}));setMade(b)};
   clear.addEventListener('change',make);level.addEventListener('input',make);
   const pick=h('button',{type:'button',class:'kpdf-btn','data-act':'sig-attach',onclick:async()=>{
    const r=await api.pickFiles('signature',false).catch(()=>null);const f=r?.files?.[0];
    if(r?.failed?.length)toast(pictureMessage({key:r.failed[0].messageKey,format:r.failed[0].format}));if(!f)return;
    try{picked=(await pictures(new Blob([f.bytes],{type:f.mime}),f.name))[0]}catch(error){toast(pictureMessage(error));return}await make()}},
    h('span',{html:icon('upload',18)}).firstChild,h('span',{text:t('pdfSignAttach')}));
   return [h('div',{class:'kpdf-sig2-row'},pick),preview,h('label',{class:'kpdf-save-same'},clear,h('span',{text:t('pdfSignClearWhite')})),h('label',{class:'kpdf-sig-level'},h('span',{text:t('pdfSignThreshold')}),level)];
  }
  function cameraTab(){
   const video=h('video',{class:'kpdf-sig2-video','data-field':'sig-video',autoplay:true,muted:true,playsinline:true,hidden:true});
   const preview=picturePreview(),note=h('p',{class:'kpdf-muted','data-field':'sig-camera-note',text:t('pdfSignCameraHint')});refreshColour=()=>{};
   const shoot=h('button',{type:'button',class:'kpdf-btn','data-act':'sig-shoot',disabled:true,onclick:async()=>{
    if(!video.videoWidth)return;const c=document.createElement('canvas');c.width=video.videoWidth;c.height=video.videoHeight;c.getContext('2d').drawImage(video,0,0);
    const b=await signaturePng(await new Promise(r=>c.toBlob(r,'image/png')),40).catch(()=>null);preview.replaceChildren(b?h('img',{src:URL.createObjectURL(b),alt:t('pdfSignTool')}):h('span',{class:'kpdf-error',text:t('pdfSignBad')}));setMade(b)}},
    h('span',{html:icon('video-camera',18)}).firstChild,h('span',{text:t('pdfSignShoot')}));
   const start=h('button',{type:'button',class:'kpdf-btn','data-act':'sig-camera',onclick:async()=>{
    try{stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280}},audio:false});video.srcObject=stream;video.hidden=false;shoot.disabled=false;note.textContent=t('pdfSignCameraAim')}
    catch{stream=null;note.textContent=t('pdfSignCameraFailed');note.classList.add('kpdf-error')}}},h('span',{text:t('pdfSignCameraStart')}));
   return [h('div',{class:'kpdf-sig2-row'},start,shoot),note,video,preview];
  }
  const back=h('button',{type:'button',class:'kpdf-btn kpdf-sig2-back','data-act':'sig-back',onclick:()=>void listScreen()},h('span',{html:icon('arrow-left',16)}).firstChild,h('span',{text:t('pdfSignBack')}));
  back.firstChild.classList.add('ki-flip');
  body.replaceChildren(tabs,panel,h('div',{class:'kpdf-sig2-foot'},h('label',{class:'kpdf-sig2-colour'},h('span',{text:t('pdfPropColour')}),swatches),applyBtn),h('div',{class:'kpdf-sig2-row'},back));
  showTab('type');
 }
 await listScreen();
 await dialogs.ask({name:'signature',title:t('pdfSignTitle'),body,cancel:'cancel',buttons:[]});
 stopCamera();
 if(S.sigArmed){armed();return}
 if(S.tool==='signature')setTool('select');
}
function armed(){if(S.tool!=='signature'){S.tool='signature';const main=$('#kpdfMain');if(main)main.className='kpdf-main tool-signature';refreshToolbar()}toast(t('pdfSignPlace'))}
// Placed with its middle at the point, about 160 pt wide (a signature line), never wider than half the page.
async function placeSignature(i,p){
 const arm=S.sigArmed;if(!arm)return;S.sigArmed=null;
 const pic=await addPicture(arm.blob);const entry=S.pages[i],d=displaySize(entry);
 const w=Math.min(160,d.w*0.5,pic.w*0.75,d.h*0.5*pic.w/pic.h),hh=w*pic.h/pic.w;
 addItem(i,{type:'image',asset:pic.id,...placeBox(entry,p,w,hh),sig:true});
 S.tool='select';const main=$('#kpdfMain');if(main)main.className='kpdf-main tool-select';refreshToolbar();drawItems(i);showFormatBar();
}
// ---------------------------------------------------------------------------------------------- stamp and QR code
// The stamp tool (owner 2026-12-13, PDF24): a dialog of ready stamps (each in its own colour) and one's own words in a
// chosen colour; the stamp chosen is placed where the page is pressed next, a framed bold text (type 'stamp') that
// moves, turns and scales like any item. Its words are written in the interface's language.
const STAMPS=[['pdfStampApproved','green'],['pdfStampRejected','red'],['pdfStampDraft','blue'],['pdfStampConfidential','red'],['pdfStampReviewed','blue'],['pdfStampUrgent','orange'],['pdfStampPaid','green'],['pdfStampCopy','ink']];
function backToSelect(){S.tool='select';const main=$('#kpdfMain');if(main)main.className='kpdf-main tool-select';refreshToolbar()}
function armTool(tool,msg){if(S.tool!==tool){S.tool=tool;const main=$('#kpdfMain');if(main)main.className='kpdf-main tool-'+tool;refreshToolbar()}toast(t(msg))}
function swatchRow(cur,onPick){
 const row=h('div',{class:'kpdf-swatches kpdf-pick-colours',role:'radiogroup','aria-label':t('pdfPropColour')});
 const draw=()=>{row.replaceChildren();for(const n of SWATCHES){if(n==='accent')continue;row.append(h('button',{type:'button',class:'kpdf-swatch','data-swatch':n,role:'radio','aria-checked':String(cur===n),'aria-pressed':String(cur===n),style:{'--sw':cssColour(rgbOf(n))},'aria-label':t(SWATCH_LABEL[n]),title:t(SWATCH_LABEL[n]),'data-k-tip':t(SWATCH_LABEL[n]),
  onclick:()=>{cur=n;draw();onPick(n)}}))}};
 draw();return row;
}
async function stampDialog(){
 if(S.readOnly||dialogs.isOpen())return;
 let colour='red';
 const own=h('input',{type:'text',class:'kpdf-save-name','data-field':'stamp-text',maxlength:'60',placeholder:t('pdfStampOwnHint'),'aria-label':t('pdfStampOwn'),dir:'auto'});
 const list=h('div',{class:'kpdf-stamp-list','data-field':'stamp-list'});
 for(const [key,c] of STAMPS){const text=t(key);
  list.append(h('button',{type:'button',class:'kpdf-stamp-pick','data-stamp':key,'aria-label':text,title:text,onclick:()=>{S.stampArmed={text,color:rgbOf(c)};dialogs.close();armTool('stamp','pdfStampPlace')}},
   h('span',{class:'kpdf-stamp-face',style:{color:cssColour(rgbOf(c))},text})))}
 const body=h('div',{class:'kpdf-dialog-body kpdf-stamp'},list,
  h('div',{class:'kpdf-stamp-own'},h('label',{class:'kpdf-field-label'},h('span',{text:t('pdfStampOwn')}),own),swatchRow(colour,n=>{colour=n})));
 const answer=await dialogs.ask({name:'stamp',title:t('pdfStampTitle'),body,cancel:'cancel',wide:true,buttons:[{id:'cancel',label:t('cancel')},{id:'use',label:t('pdfStampUse'),primary:true}]});
 if(answer==='use'&&own.value.trim()){S.stampArmed={text:own.value.trim().slice(0,60),color:rgbOf(colour)};armTool('stamp','pdfStampPlace');return}
 if(!S.stampArmed&&S.tool==='stamp')setTool('select');
}
function placeStamp(i,p){
 const arm=S.stampArmed;if(!arm)return;S.stampArmed=null;
 const size=18,entry=S.pages[i],w=String(arm.text).length*size*.62+size*.7,hh=size*1.25+size*.7;
 const box=placeBox(entry,p,w,hh);
 addItem(i,{type:'stamp',text:arm.text,x:box.x,y:box.y,angle:box.angle,size,color:arm.color,bold:true,...currentFont()});
 backToSelect();drawItems(i);showFormatBar();
}
// The QR code tool: words or a link typed in a dialog become a QR code drawn on this device (vendor/pdf/qrcode-
// generator.js, MIT, loaded on first use; UTF-8 so Arabic works), placed as a picture where the page is pressed next.
async function qrPng(text,colour='ink'){
 if(!window.qrcode)await loadScript('../vendor/qrcode-generator.js');
 const q=window.qrcode;q.stringToBytes=q.stringToBytesFuncs['UTF-8'];
 const code=q(0,'M');code.addData(text,'Byte');code.make();
 const n=code.getModuleCount(),cell=8,quiet=4,c=document.createElement('canvas');c.width=c.height=(n+quiet*2)*cell;
 const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.fillStyle=cssColour(rgbOf(colour));
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(code.isDark(y,x))g.fillRect((x+quiet)*cell,(y+quiet)*cell,cell,cell);
 return new Promise(r=>c.toBlob(r,'image/png'));
}
async function qrDialog(){
 if(S.readOnly||dialogs.isOpen())return;
 let png=null,n=0,colour='ink';
 const text=h('textarea',{class:'kpdf-save-name','data-field':'qr-text',rows:'3',maxlength:'1200',placeholder:t('pdfQrHint'),'aria-label':t('pdfQrText'),dir:'auto'});
 const preview=h('div',{class:'kpdf-qr-preview','data-field':'qr-preview'},h('span',{class:'kpdf-muted',text:t('pdfQrEmpty')}));
 const ok=()=>document.querySelector('.kpdf-dialog[data-dialog="qr"] [data-answer="insert"]');
 const refresh=async()=>{const v=text.value.trim(),k=++n;if(!v){png=null;preview.replaceChildren(h('span',{class:'kpdf-muted',text:t('pdfQrEmpty')}));if(ok())ok().disabled=true;return}
  let b=null;try{b=await qrPng(v,colour)}catch{b=null}if(k!==n)return;png=b;
  preview.replaceChildren(b?h('img',{src:URL.createObjectURL(b),alt:t('pdfToolQr')}):h('span',{class:'kpdf-error',text:t('pdfQrTooLong')}));if(ok())ok().disabled=!b};
 text.addEventListener('input',refresh);
 const body=h('div',{class:'kpdf-dialog-body kpdf-qr'},h('label',{class:'kpdf-field-label'},h('span',{text:t('pdfQrText')}),text),swatchRow(colour,c=>{colour=c;void refresh()}),preview);
 const answer=await dialogs.ask({name:'qr',title:t('pdfQrTitle'),body,cancel:'cancel',buttons:[{id:'cancel',label:t('cancel')},{id:'insert',label:t('pdfQrInsert'),primary:true,disabled:true}]});
 if(answer==='insert'&&png){S.qrArmed={blob:png,text:text.value.trim()};armTool('qr','pdfQrPlace');return}
 if(!S.qrArmed&&S.tool==='qr')setTool('select');
}
async function placeQr(i,p){
 const arm=S.qrArmed;if(!arm)return;S.qrArmed=null;
 const pic=await addPicture(arm.blob);const entry=S.pages[i],d=displaySize(entry),w=Math.min(110,d.w*.4,d.h*.4);
 addItem(i,{type:'image',asset:pic.id,...placeBox(entry,p,w,w),kind:'qr'});
 backToSelect();drawItems(i);showFormatBar();
}
// ---------------------------------------------------------------------------------------------- more pages
// Pages of another PDF: copied once into the file under the edits (pdf-lib), shown again by pdf.js, then placed in
// the page list; undo takes them out of the list (the copy stays unused and is not saved).
async function swapBase(bytes){
 const task=pdfjs.getDocument({...scanDecoders,data:bytes.slice(),isEvalSupported:false,enableXfa:false,cMapUrl:'../vendor/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'../vendor/pdfjs/standard_fonts/',stopAtErrors:false});
 const pdf=await task.promise;const old=S.pdf;
 S.bytes=bytes;S.pdf=pdf;S.rendered.clear();
 try{await old?.destroy?.()}catch{}
 await readFields();
}
async function insertPdfPages(bytes,at,pick=null){
 if(S.readOnly)return 0;
 await loadComposer();
 const {PDFDocument}=window.PDFLib;
 let src;try{src=await PDFDocument.load(bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),{updateMetadata:false})}catch(error){toast(t(/encrypt/i.test(String(error?.message))?'pdfInsertLocked':'pdfErrOpen'));return 0}
 const indexes=(Array.isArray(pick)&&pick.length?pick:src.getPageIndices()).filter(i=>Number.isInteger(i)&&i>=0&&i<src.getPageCount());
 if(!indexes.length)return 0;
 const base=await PDFDocument.load(S.bytes,{updateMetadata:false});
 const start=base.getPageCount();
 for(const p of await base.copyPages(src,indexes))base.addPage(p);
 await swapBase(new Uint8Array(await base.save({useObjectStreams:true,updateFieldAppearances:false})));
 const added=[];
 for(let k=0;k<indexes.length;k++){const page=await S.pdf.getPage(start+k+1);const vp=page.getViewport({scale:1});added.push({src:start+k,w:vp.width,h:vp.height,rot:0,items:[]})}
 placePages(added,at);
 return added.length;
}
// Each picture its own page, as wide as A4 and as tall as the picture needs (a scan keeps its proportions).
async function insertImagePages(blobs,at){
 if(S.readOnly)return 0;
 const added=[];
 for(const blob of blobs){
  let list;try{list=await pictures(blob,blob?.name||'')}catch(error){toast(pictureMessage(error));continue}
  for(const one of list){
  let pic;try{pic=await addPicture(one)}catch(error){toast(pictureMessage(error));continue}
  const w=595.28,hh=Math.min(14400,Math.max(72,w*pic.h/pic.w));
  added.push({src:null,w,h:hh,rot:0,items:[{type:'image',asset:pic.id,x:0,y:0,w,h:hh,angle:0}]});
  }
 }
 if(added.length)placePages(added,at);
 return added.length;
}
function placePages(added,at){
 const where=Math.max(0,Math.min(S.pages.length,Number.isInteger(at)?at:S.current+1));
 pushUndo();S.pages.splice(where,0,...added);
 S.selPages=new Set(added.map((_,k)=>where+k));S.current=where;afterPages();scrollToPage(where);
 toast(t('pdfPagesInserted',{'العدد':added.length,n:added.length}));
}

// ---------------------------------------------------------------------------------------------- drag and drop
// Files from the computer (Explorer) and things dragged from a page in another tab: a PDF opens (no file open yet),
// or its pages are inserted (dropped on the page list, or «Insert» after asking when dropped on a page); a picture
// becomes an image item where it falls (or pages, on the page list); text becomes a text box; a link its address.
const DROP_TYPES=['Files','text/uri-list','text/plain','text/html'];
const isPdfFile=f=>f&&(/\.pdf$/i.test(f.name||'')||f.type==='application/pdf');
const isImageFile=f=>f&&(/^image\//.test(f.type||'')||PICTURE_EXT.test(f.name||''));
// The page point in the middle of what is seen of the page most in view (Sami 2026-12-13, item 5 step 4: a picture
// pasted or inserted without a press lands right under the zoom and the scroll, never on a part out of sight).
function viewPoint(){
 const main=$('#kpdfMain');if(!main)return null;const m=main.getBoundingClientRect();
 let best=null;
 for(const sheet of main.querySelectorAll('.kpdf-sheet')){const r=sheet.getBoundingClientRect();
  const x0=Math.max(r.left,m.left),x1=Math.min(r.right,m.left+main.clientWidth),y0=Math.max(r.top,m.top),y1=Math.min(r.bottom,m.top+main.clientHeight);
  const area=Math.max(0,x1-x0)*Math.max(0,y1-y0);if(area>0&&(!best||area>best.area))best={i:Number(sheet.dataset.index),area,x:(x0+x1)/2,y:(y0+y1)/2}}
 if(!best||!S.pages[best.i])return null;
 return {page:best.i,point:pointOf({clientX:best.x,clientY:best.y},best.i)};
}
function dropTarget(e){
 const el=e.target instanceof Element?e.target:null;
 const li=el?.closest('.kpdf-thumb'),gap=el?.closest('.kpdf-thumb-gap'),list=el?.closest('.kpdf-panel');
 if(gap)return {thumbs:true,at:Number(gap.dataset.insert),li:gap};
 if(li||list&&S.panel==='pages')return {thumbs:true,at:li?Number(li.dataset.index):S.pages.length,li};
 const sheet=el?.closest('.kpdf-sheet');
 if(sheet){const i=Number(sheet.dataset.index);return {page:i,point:pointOf(e,i),sheet}}
 const seen=viewPoint();if(seen)return seen;
 const i=S.current,entry=S.pages[i];return entry?{page:i,point:{x:entry.w/2,y:entry.h/3}}:{};
}
function clearDropMarks(){$('#kpdfDrop')?.classList.remove('is-over');for(const x of document.querySelectorAll('.is-drop-target,.drop-before'))x.classList.remove('is-drop-target','drop-before')}
document.addEventListener('dragover',e=>{
 const types=[...(e.dataTransfer?.types||[])];
 if(types.includes('text/x-kpdf-page')||!types.some(x=>DROP_TYPES.includes(x)))return;
 e.preventDefault();e.dataTransfer.dropEffect='copy';
 if(!S.pdf){$('#kpdfDrop')?.classList.add('is-over');return}
 const target=dropTarget(e);
 for(const x of document.querySelectorAll('.is-drop-target,.drop-before'))if(x!==target.sheet&&x!==target.li)x.classList.remove('is-drop-target','drop-before');
 target.sheet?.classList.add('is-drop-target');target.li?.classList.add('drop-before');
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)clearDropMarks()});
document.addEventListener('drop',e=>{
 const types=[...(e.dataTransfer?.types||[])];
 if(types.includes('text/x-kpdf-page'))return;
 e.preventDefault();
 const target=S.pdf?dropTarget(e):{};clearDropMarks();
 void handleDrop(e.dataTransfer,target).catch(error=>{console.error(error);toast(t('pdfDropFailed'))});
});
async function handleDrop(dt,target){
 const files=[...(dt?.files||[])];
 if(!S.pdf){
  const pdf=files.find(isPdfFile),images=files.filter(isImageFile);
  if(!pdf&&images.length)return void imagesToPdf(images);
  const file=pdf||files[0];if(!file)return;
  const p=api.pathOf(file);if(p)return void openResult(api.openPath(p));
  return void toast(t('pdfErrOpen'));
 }
 if(S.readOnly){toast(t('pdfLockedNote'));return}
 if(files.length){
  const pdfs=files.filter(isPdfFile),images=files.filter(isImageFile);
  if(target.thumbs){
   let at=target.at;
   for(const f of pdfs)at+=await insertPdfPages(new Uint8Array(await f.arrayBuffer()),at);
   if(images.length)await insertImagePages(images,at);
   return;
  }
  for(const f of pdfs){
   const path_=api.pathOf(f);
   const answer=await dialogs.ask({name:'drop-pdf',title:t('pdfDropPdfTitle',{'الاسم':f.name,name:f.name}),cancel:'cancel',
    buttons:[{id:'cancel',label:t('cancel')},...(path_?[{id:'open',label:t('pdfDropOpen')}]:[]),{id:'insert',label:t('pdfDropInsert'),primary:true}]});
   if(answer==='open')void openResult(api.openPath(path_,{newTab:true}));
   else if(answer==='insert')await insertPdfPages(new Uint8Array(await f.arrayBuffer()),target.page+1);
  }
  let k=0;for(const f of images){await insertPicture(target.page,{x:target.point.x+k*16,y:target.point.y+k*16},f);k++}
  if(!pdfs.length&&!images.length)toast(t('pdfDropFailed'));
  return;
 }
 // From a web page: a picture (its address, or the picture in the dragged HTML), else the text, else the link.
 const html=dt.getData('text/html')||'',uris=(dt.getData('text/uri-list')||'').split(/\r?\n/).filter(u=>u&&!u.startsWith('#')),text=dt.getData('text/plain')||'';
 let src='';
 if(html){try{const doc=new DOMParser().parseFromString(html,'text/html');const img=doc.querySelector('img[src]');if(img&&!doc.body.textContent.trim())src=img.getAttribute('src')}catch{}}
 if(!src&&uris[0]&&/\.(png|jpe?g|jfif|gif|webp|bmp|ico|avif|svg|tiff?|heic|heif)(\?|#|$)/i.test(uris[0])&&(!text||text===uris[0]))src=uris[0];
 if(src){
  try{const blob=await pictureFrom(src);if(blob){await insertPicture(target.page,target.point,blob);return}}
  catch(error){toast(pictureMessage(error));return}
 }
 if(text.trim()){addTextAt(target.page,target.point,text);return}
 if(uris[0]){addTextAt(target.page,target.point,uris[0]);return}
 toast(t('pdfDropFailed'));
}
// data: pictures are read here; web addresses through main (this page fetches nothing from the network).
async function pictureFrom(src){
 const m=/^data:(image\/[\w+.-]+);base64,(.*)$/i.exec(src);
 if(m){
  const type=m[1].toLowerCase(),label=PICTURE_GATE.formatOf(type.slice(6),FORMAT_LABEL[type.slice(6)]);
  if(m[2].length>PICTURE_GATE.maxDataUrlLength(PICTURE_LIMITS))throw new PictureError('pdfImageTooBig',label);
  try{const bytes=b64decode(m[2]);if(bytes.byteLength>PICTURE_LIMITS.maxBytes)throw new PictureError('pdfImageTooBig',label);return new Blob([bytes],{type})}
  catch(error){if(error instanceof PictureError)throw error;return null}
 }
 if(!/^https?:\/\//i.test(src))return null;
 const r=await api.fetchImage(src).catch(()=>null);
 return r&&r.ok&&r.bytes?new Blob([r.bytes],{type:r.mime||'image/png'}):null;
}
addEventListener('resize',()=>{placeRail();placeFormatBar();placeFind();refreshOverhang()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void applyTheme()});
function toast(text){$('.kpdf-toast')?.remove();const el=h('div',{class:'kpdf-toast',role:'status',text});document.body.append(el);setTimeout(()=>el.remove(),2600)}
api.on('load',({token})=>{if(token)void load(token)});
api.on('theme',look=>{if(look&&look.layout){setOverhang(look.overhang);setFrame(look.frame);return}void applyTheme(look).then(()=>{if(S.pdf)render();else render()})});
api.on('command',({command})=>{if(command==='save'&&!scanActive)void quickSave();else if(command==='confirm-close')void confirmClose()});
// The tab is closing with changes (main asked, tabs-controller kept it open): KINAN's own dialog, never a Windows one.
async function confirmClose(){
 if(scanActive||dialogs.isOpen())return;
 if(S.editing)commitText();
 const answer=await dialogs.ask({name:'close',kind:'warning',title:t('pdfCloseUnsaved'),detail:S.name,cancel:'cancel',
  buttons:[{id:'cancel',label:t('cancel')},{id:'discard',label:t('pdfCloseDiscard'),danger:true},{id:'save',label:t('pdfSave'),primary:true}]});
 if(answer==='discard'){await api.close({discard:true});return}
 if(answer==='save'){const r=await saveDialog();if(r?.ok)await api.close({})}
}
// For the runtime check (scripts/pdf-editor-runtime.js): read-only views of the state, never a way in.
// Every item as kept (checks compare a draft before and after it is reopened).
// The final (flattened) file as Save writes it, for check:pdf-context-bar (notes, underline in the saved file).
window.__kpdfBuildFinal=async()=>build({flatten:true});
window.__kpdfItems=()=>JSON.parse(JSON.stringify(S.pages.map(e=>e.items.map(i=>i.asset?{...i,asset:undefined,assetMime:S.assets.get(i.asset)?.mime||'',assetSize:(S.assets.get(i.asset)?.data||'').length}:i))));
window.__kpdfState=()=>({lastSave:S.lastSave?{folder:S.lastSave.folder,name:S.lastSave.name,kind:S.lastSave.kind}:null,sel:S.sel?{...S.sel}:null,editing:!!S.editing,name:S.name,pages:S.pages.map(e=>({src:e.src,rot:e.rot,w:Math.round(e.w),h:Math.round(e.h),items:e.items.length,list:e.items.map(i=>({type:i.type,kind:i.kind,text:i.text,x:Math.round(i.x),y:Math.round(i.y),w:Math.round(i.w||0),h:Math.round(i.h||0),size:i.size,font:i.font||'',color:i.color||null,strokes:i.strokes?i.strokes.length:0,date:i.date||null,digits:i.digits||null,asset:i.asset||null,sig:!!i.sig,dash:i.dash||null,angle:i.angle||0,crop:i.crop?{...i.crop}:null,opacity:i.opacity??null,mime:i.asset?S.assets.get(i.asset)?.mime||null:null,aw:i.asset?S.assets.get(i.asset)?.w||0:0}))})),values:{...S.values},dirty:dirty(),tool:S.tool,colour:cssColour(toolColour()),locked:S.locked,
 fields:uniqueFields().map(f=>f.name),created:S.pages.map(e=>(e.fields||[]).map(f=>({name:f.name,type:f.type,label:f.label}))),zoom:S.zoom,panel:S.panel,fonts:S.fonts.families.length,font:S.font,families:S.fonts.families.map(f=>({family:f.family,regular:f.regular,arabic:!!f.arabic,latin:!!f.latin})),readOnly:!!S.readOnly,flattenedElsewhere:!!S.flattenedElsewhere,ids:S.pages.map(e=>e.items.map(i=>i.id||'')),current:S.current,undo:S.undo.length,redo:S.redo.length,translation:S.translation?{text:S.translation.text,message:S.translation.message}:null});
(async()=>{
 await applyTheme();
 if(S.token)await load(S.token);else render();
})();
})();
