'use strict';
// Owner-approved UI decisions (branch hark/ui-decisions-2026-12-05): C1-C4 soft buttons, B6 one focus rule for popovers
// and sheets, C6 Home search in dark, C7 the floating windows' Glassline sheet (readable without blur).
// Node only (static source checks); npm run check:ui-decisions, and part of npm run check (scripts/qa.js).
// The colour numbers themselves (contrast and colour spread on real pixels) are checked by npm run check:theme.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const SPLIT=new Set(['ui/app.js','ui/app-toolbar.js','ui/app-panels.js','ui/app-managers.js','ui/app-events.js']); // split plan phase 3: these read with their ui/features parts
const read=file=>(SPLIT.has(file)?require('./ui-source.js').partSource(file.slice(3)):fs.readFileSync(path.join(root,file),'utf8')).replace(/\r\n/g,'\n');
const noComments=css=>css.replace(/\/\*[\s\S]*?\*\//g,'');
const passed=[];

// ---------- C1-C4: soft buttons ----------
{
 const zen=noComments(read('ui/zen-sheet.css'));
 const on='body[data-look-accent-gradient="true"]:not(.kx-high-contrast,.private-mode)';
 // Two stops only, both from the accent: 18% toward the colour's first / last point, then 12% away from the ink.
 assert(/--btn-soft-away:contrast-color\(contrast-color\(var\(--accent\)\)\)/.test(zen),'C1: the soft stops move away from the accent ink');
 for(const [stop,point] of [['from','a'],['to','b']])
  assert(new RegExp('--btn-soft-'+stop+':color-mix\\(in oklch,color-mix\\(in oklch,var\\(--accent\\) 82%,var\\(--hue-'+point+',var\\(--accent\\)\\)\\) 88%,var\\(--btn-soft-away\\)\\)').test(zen),'C1: --btn-soft-'+stop+' = accent + 18% of --hue-'+point+', 12% away from the ink');
 assert(/--btn-soft:linear-gradient\(var\(--grad-angle\),var\(--btn-soft-from\),var\(--btn-soft-to\)\)/.test(zen),'C1: two stops, along the reading direction');
 const rules=[...zen.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m=>({sel:m[1].trim(),body:m[2]})).filter(r=>r.sel.startsWith(on));
 const primary=rules.find(r=>/background-image:var\(--btn-soft\)/.test(r.body));
 assert(primary,'C1: one rule paints the soft gradient');
 for(const s of ['#confirmRoot .modal .primary','#dialogRoot .modal .primary','.ks-next','.bm-primary','.pw-primary','#kxSettingsContent .primary','.kx-default-bar>button.primary'])
  assert(primary.sel.includes(s),'C1: '+s+' wears the soft gradient');
 assert(/:not\(\.danger,\.kx-danger,\.bm-danger\)/.test(primary.sel),'C1: danger buttons keep their red');
 assert(/--on-accent:contrast-color\(var\(--accent\)\)/.test(primary.body)&&/color:var\(--on-accent\)!important/.test(primary.body),'C1: the ink is the accent\'s own (contrast-color)');
 // All filled buttons follow the same switch, including selected options in popovers.
 for(const sel of ['.cd-chip[aria-checked="true"]','.kc-tabs [role="tab"][aria-selected="true"]',
  '.kx-vpn-row button','.kx-upd-go','.reader-summary-lead','.ks-go','.k-ib.is-primary'])
  assert(primary.sel.includes(sel),'Button gradient missing on '+sel);
 // Owner 2026-12-19 (motion system 2026-12-20): the chosen option of a segmented / theme switch is the legal-switch look,
 // never the filled gradient, so its sliding pill and its resting look are one recipe (ui/kinan-motion.css §9).
 for(const sel of ['.kx-theme-switch button.selected','.kx-choices>button.selected','.kx-seg button.selected'])assert(!primary.sel.includes(sel),'no gradient fill on '+sel);
 for(const {sel,body} of rules)if(/background-image:.*(?:gradient|--btn-soft)/.test(body))
  assert(!/(?:^|[,(])\s*(?:button\s*[,)]|input\[type="submit"\]|\[role="(?:button|menuitem)"\])/.test(sel),'No blanket gradient on quiet controls: '+sel);
 const checked=rules.find(r=>r.sel.includes('.kx-toggle input')&&r.sel.includes(':checked'));
 assert(checked&&checked.body.includes('background-image:var(--btn-soft)'),'Checked switches follow the gradient preference');
 // Owner 2026-12-11: the knob is white on the accent, dark only on a light accent (--on-fill-ink), not contrast-color().
 assert(/--kx-sw-knob-on:var\(--on-fill-ink\)/.test(zen)&&/--on-fill-ink:oklch\(from var\(--accent\)/.test(zen),'C3: the knob is white on the accent (dark only on a light one)');
 assert(!/var\(--grad-ink/.test(zen)&&!/var\(--grad-tick/.test(zen),'C2/C4: no control in the shell is inked from the old full-sky gradient');
 // The network error page follows the same rule from the accent and the colour's two end points.
 const page=read('electron/network-error-page.js'),actions=read('electron/page-actions.js');
 assert(!/--grad-btn|--grad-ink/.test(page.split('function pageLook')[0])&&!/buttonGradient/.test(actions),'C1: the error page no longer draws the full-sky gradient');
 assert(/html\[data-grad\] \.btn\.p\{[^}]*color-mix\(in oklch,color-mix\(in oklch,var\(--accent\) 82%,var\(--hue-a\)\) 88%,var\(--soft-away\)\)[^}]*color-mix\(in oklch,color-mix\(in oklch,var\(--accent\) 82%,var\(--hue-b\)\) 88%,var\(--soft-away\)\)/.test(page),'C1: the error page button is the soft two-stop accent');
 assert(/html\[data-grad\] \.btn\.p\{[^}]*color:contrast-color\(var\(--accent\)\)/.test(page),'C1: the error page ink is the accent\'s own');
 assert(/vars\['--hue-a'\]=[^;]+;vars\['--hue-b'\]=/.test(actions),'C1: the error page gets the colour\'s first and last points');
 const {pageLook}=require(path.join(root,'electron/network-error-page.js'));
 if(typeof pageLook==='function'){
  assert.equal(pageLook({accent:'#5848e8',vars:{'--hue-a':'#ff7a59','--hue-b':'#4a2aa8'}}).grad,true,'C1: the error page turns its soft button on from the end points');
  assert.equal(pageLook({accent:'#5848e8',vars:{}}).grad,false,'C1: no gradient without them');
 }
 passed.push('C1-C4 soft buttons');
}

// ---------- B6: one focus rule for popovers and sheets ----------
{
 const html=read('ui/index.html'),helper=read('ui/focus-return.js');
 assert(/<script src="focus-return\.js"><\/script>[\s\S]*<script src="kinan-experience\.js">/.test(html),'B6: the focus helper loads before the surfaces that use it');
 assert(/const KinanFocus=/.test(helper)&&/function first\(/.test(helper)&&/function opened\(/.test(helper)&&/function closed\(/.test(helper),'B6: one helper (first / opened / closed)');
 assert(/setTimeout\(\(\)=>back\(false\),0\)/.test(helper),'B6: focus also comes back after a press outside');
 assert(/document\.hasFocus\(\)/.test(helper),'B6: a surface opened while the page holds the keyboard does not take it back on close');
 const uses=[['ui/app-panels.js',/KinanFocus\.opened\(panel,\{opener:anchor,focus:!only\}\)/,/KinanFocus\.closed\(panel\)/,'downloads'],
  ['ui/app-managers.js',/KinanFocus\.opened\(m,\{opener:\$\('addons'\)\}\)/,/KinanFocus\.closed\(m\)/,'extensions'],
  ['ui/app-toolbar.js',/KinanFocus\.opened\(menu,\{opener:\$\('tabSearchButton'\),search:true\}\)/,/KinanFocus\.closed\(menu\)/,'tab search'],
  ['ui/kinan-experience.js',/KinanFocus\.opened\(m\)/,/KinanFocus\.first\(studioRoot\(\)/,'main menu and Customize'],
  ['ui/app.js',/KinanFocus\.closed\(\$\('menu'\)\)/,/KinanFocus\.closed\(\$\('menu'\)\)/,'main menu close'],
  ['ui/app-toolbar.js',/KinanFocus\.first\(target\.querySelector\('\.modal'\)/,/SEARCH_SHEETS/,'sheets (showDialog)'],
  ['ui/app-autofill.js',/KinanFocus\.closed\(null,\{opener:returnFocusTo\}\)/,/KinanFocus\.closed/,'sheets (closeDialog)'],
  ['ui/canvas.js',/KinanFocus\.opened\(root\)/,/KinanFocus\.closed\(root\)/,'spatial canvas']];
 for(const [file,open,close,what] of uses)assert(open.test(read(file))&&close.test(read(file)),'B6: '+what+' follows the focus rule ('+file+')');
 const canvas=read('ui/canvas.js');
 assert(/opener=make\('button','cv-opener'/.test(canvas)&&/addEventListener\('click',\(\)=>leave\(\)\)/.test(canvas)&&/function placeOpener\(/.test(canvas),'B6: a second press of the canvas button closes the canvas');
 assert(!/\.cv-card\.current'\)\|\|viewport\)\.focus/.test(canvas),'B6: the canvas no longer picks a card for focus');
 assert(!/\$\('addons'\)\?\.focus\(\)/.test(require('./ui-source.js').partSource('app-managers.js')),'B6: the extensions card leaves focus to the rule');
 const pkg=JSON.parse(read('package.json'));
 assert.equal(pkg.scripts['check:focus-rule'],'electron scripts/focus-rule-runtime.js','B6: the runtime check stays runnable');
 assert(fs.existsSync(path.join(root,'scripts/focus-rule-runtime.js')),'B6: scripts/focus-rule-runtime.js exists');
 passed.push('B6 focus rule');
}

// ---------- C6: Home search follows the theme in dark only ----------
{
 const css=noComments(read('ui/home-brave.css'));
 const rules=[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m=>({sel:m[1].trim(),body:m[2]}));
 const DARK=/body:is\(\.dark,\.theme-midnight,\.private-mode\)/;
 const dark=rules.filter(r=>DARK.test(r.sel));
 const has=(part,re,what)=>assert(dark.some(r=>r.sel.includes(part)&&re.test(r.body)),'C6: in dark, '+what);
 has('#homeView .home-search',/background:var\(--pop-surface,var\(--surface\)\)!important/,'the field is the theme surface');
 has('#homeView .home-search',/color:var\(--text\)!important/,'the field ink is the theme text');
 has('#homeSuggest.home-suggest .address-suggest-list',/background:var\(--pop-surface,var\(--surface\)\)!important/,'the suggestion list is the same surface');
 has('#homeView .hb-search input',/color:var\(--text\)/,'typed text is the theme text');
 has('#homeView .hb-search input::placeholder',/color:var\(--muted\)/,'the placeholder is the theme muted ink');
 has('#homeSuggest .address-suggest-text b',/color:var\(--text\)/,'suggestion titles are the theme text');
 // the pointed / chosen row is the shared highlight's pill (theme tone --km-hl, light and dark), never a row tone of Home's own
 assert(/data-km-hl="\.address-suggest-row" data-km-hl-list/.test(read('ui/features/address-suggest.js'))&&!rules.some(r=>/#homeSuggest \.address-suggest-row[^,]*(:hover|\.selected)/.test(r.sel)&&/background/.test(r.body)),'C6: the chosen row is the shared highlight (theme tone), not a tone of Home\'s own');
 for(const r of dark)if(r.sel.includes('home-search')||r.sel.includes('homeSuggest')||r.sel.includes('hb-search'))
  assert(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(r.body),'C6: dark Home search uses theme variables only: '+r.sel.slice(0,80));
 // Light stays as it was: the white field and list.
 assert(rules.some(r=>r.sel==='#homeView .hb-search'&&/background:rgba\(255,255,255,\.92\)/.test(r.body)),'C6: light keeps the white field');
 assert(rules.some(r=>/^#homeView \.home-search,#homeView \.home-search\.suggest-open,#homeSuggest\.home-suggest \.address-suggest-list$/.test(r.sel)&&/background:#fff!important/.test(r.body)),'C6: light keeps the white list');
 passed.push('C6 Home search in dark');
}

// ---------- C7: one owner-approved light grey sheet with dark, readable ink ----------
{
 const surface=noComments(read('electron/floating/floating-surface.css')),bar=noComments(read('electron/floating/floating-bar.css'));
 const lum=c=>{const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])};
 const over=(top,a,bottom)=>top.map((v,i)=>v*a+bottom[i]*(1-a)),ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
 const tint=surface.match(/--g-tint-rgb:(\d+) (\d+) (\d+);--g-tint-a:(\.\d+|0\.\d+|1);/);
 assert(tint,'C7: the base floating tint and opacity are declared together');
 const rgb=tint.slice(1,4).map(Number), opacity=Number(tint[4]);
 assert.deepEqual(rgb,[224,226,230],'C7: the approved light grey');
 assert(opacity>=.74&&opacity<1,'C7: enough tint for legibility while the desktop remains visible');
 const ink=key=>{const match=surface.match(new RegExp('--g-'+key+':#([0-9a-f]{6});','i'));assert(match,'C7: missing ink '+key);return match[1].match(/../g).map(v=>parseInt(v,16))};
 for(const backdrop of [[0,0,0],[255,255,255]]){
  const sheet=over(rgb,opacity,backdrop);
  for(const foreground of [ink('ink'),ink('sec')]){
   const r=ratio(foreground,sheet);
   assert(r>=4.5&&lum(foreground)<lum(sheet),'C7: dark ink stays readable without a backdrop blur: '+r.toFixed(2));
  }
 }
 assert(!/data-material="acrylic"/.test(surface),'C7: one tint without a separate native Acrylic layer');
 assert(/prefers-reduced-transparency:reduce\)\{:root\{--g-tint-a:1\}\}/.test(surface),'C7: reduced transparency makes the tint opaque');
 assert(!/--floating-ink-backing/.test(surface+bar),'C7: no per-line dark chips behind the text');
 assert(/body\.floating-surface::before\{[^}]*background:var\(--g-sheet\)/.test(surface)&&/#sheet\{[^}]*background:var\(--g-sheet\)/.test(bar),'C7: the panel and toolbar draw the shared sheet');
 assert(!/body\.floating-surface\{[^}]*background:/.test(surface),'C7: no body background that would square the corners');
 passed.push('C7 floating light glass contrast');
}

// ---------- Windows feedback bug 7: adding a program from Customize comes back to Customize ----------
{
 const kx=read('ui/kinan-experience.js');
 const line=kx.split('\n').find(l=>l.includes("name==='add-app'"))||'';
 assert(/addApp\(\)[\s\S]*openCustomize\('shortcuts'\)/.test(line),'Bug 7: after «add program» (picked or cancelled) the Customize window reopens on its Shortcuts page');
 passed.push('bug 7 add program returns to Customize');
}

// ---------- Windows feedback bug 5 (as the owner meant it, 0.9.167): popup / sheet / dialog buttons follow the corner choice;
// the window buttons stay as before 6fa060a9 (live: check:button-shape) ----------
{
 const zen=read('ui/zen-sheet.css'),d2=read('ui/design-v2.css');
 assert(!/\.window-controls button[^{]*\{[^}]*border-radius:var\(--r-sm/.test(zen),'Bug 5: the window buttons (− □ ×) keep their look from before 6fa060a9, not the Customize corner');
 assert(/\.dialog-close\{[^}]*border-radius:var\(--r-sm\)/.test(d2),'Bug 5: a dialog\'s close (×) takes the corner chosen in Customize (--r-sm), not a fixed circle');
 assert(/\.chrome-popover-heading button\{[^}]*border-radius:var\(--r-sm\)/.test(d2),'Bug 5: a popup header\'s buttons (downloads ×, trash…) take the Customize corner (--r-sm), not a circle');
 assert(/\.km-actions>\.km-act\{[^}]*border-radius:var\(--zen-r-in\)/.test(fs.readFileSync(path.join(__dirname,'..','ui','kinan-motion.css'),'utf8'))&&/--zen-r-in:calc\(8px \* var\(--r-k,1\)\)/.test(fs.readFileSync(path.join(__dirname,'..','ui','kinan-motion.css'),'utf8')),'Bug 5: the downloads popup row actions take the Customize corner (motion system, 8px x --r-k)');
 passed.push('bug 5 popup buttons follow the corner choice, window buttons unchanged');
}

// ---------- Windows feedback bug 6: a popup never takes the shell out of the window (live: check:popup-steady) ----------
{
 const layout=read('electron/view-layout.js'),restack=layout.slice(layout.indexOf('function restack('),layout.indexOf('function syncHarkHole('));
 assert(restack.length>100&&!/removeChildView\(p\.ui\)/.test(restack),'Bug 6: restack never removes the shell view for a popup (the bars it draws would vanish for a frame and shake)');
 passed.push('bug 6 popups keep the shell in the window');
}

// ---------- Windows feedback 2, item 2: no window background between a page and Home / beside the gliding list (live: check:shell-gap) ----------
{
 const vl=read('electron/view-layout.js'),tc=read('electron/tabs-controller.js'),zen=read('ui/zen-sheet.css');
 assert(/function whenShellShows\(/.test(vl)&&/holdUntilShellShows\(p,t,target\.id\)/.test(vl),'Item 2: switching to a tab the shell draws keeps the page above the shell until it is drawn');
 assert(/releasePage\(p,t,\{holdFor:/.test(tc),'Item 2: the Home button keeps the website above the shell until Home is drawn');
 assert(/body\.kx-vtabs-morph>\.kx-page-frame\{-webkit-mask-image:none;mask-image:none\}/.test(zen),'Item 2: the page frame fills its hole while the pinned list glides');
 passed.push('item 2 no window background shows at Home or beside the gliding list');
}

console.log('PASS UI decisions: '+passed.join('; ')+'.');
