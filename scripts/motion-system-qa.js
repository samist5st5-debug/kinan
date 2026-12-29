'use strict';
// The motion system (owner 2026-12-20, hark/kinan-motion-system): one way to move across the whole browser. Static checks
// over ui/ and electron/ (vendor code excluded):
//  1 every duration and curve is a token of ui/kinan-motion.css §1; nothing else defines one, and no sheet, inline style or
//    Web Animation writes its own number, except the explicit allow-list below (documents that cannot load the shell's files);
//  2 reduced motion zeroes every motion token under both switches, and the net under them covers both;
//  3 keyboard focus is a tint, never a ring; a field only recolours its own 1px edge; forced colours and high contrast keep a system outline;
//  4 truncation keeps the logical end (RTL first) and expanding labels reserve the longer word (no width jumps);
//  5 the moving parts take their colours and corners from the theme (--r-k), never literals;
//  6 KinanMotion is the only maker of the highlight, row actions, inline confirm and progress; the old names are gone;
//  7 each surface moved onto the shared behaviours stays there; 8 every window reads ui/kinan-motion.css (or is a listed
//    exception); 9 hover tones are the shared ones, and the sheets that keep their own are counted with their reason;
// 10 every <select> opens the shared menu (ui/kinan-select.js), with no list look of its own.
// Runtime behaviour: scripts/*-runtime.js (popup-motion, seg-pill, tip-glide, tip-steady, dep-stagger, tab-flip, vtabs-peek-*).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const SKIP=/(^|\/)(vendor|node_modules|pdfjs)(\/|$)/;
const walk=(dir,ext)=>fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(e=>{const f=dir+'/'+e.name;
  return SKIP.test(f)?[]:e.isDirectory()?walk(f,ext):ext.test(e.name)?[f]:[]});
const css=[...walk('ui',/\.css$/),...walk('electron',/\.css$/)],code=[...walk('ui',/\.(js|html)$/),...walk('electron',/\.(js|html)$/)];
const noComments=s=>s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"`\\])\/\/[^\n]*/g,'$1').replace(/<!--[\s\S]*?-->/g,'');
const MOTION='ui/kinan-motion.css',motion=read(MOTION),motionJs=read('ui/kinan-motion.js');
// Documents that cannot read the shell's stylesheet, each with its reason. Anything else with its own number fails.
const ALLOW={
  'electron/print-preview.html':'print preview is a hashed-CSP document with no file access (scripts/print-preview-csp-qa.js)',
  'electron/network-error-page.js':'the error page is one inline document served in the page view, with no shell files',
  'electron/subtitles/video-subtitles-page.js':'injected into third-party pages, where the shell tokens do not exist',
  'ui/first-run.js':'the reduced-motion fade of the welcome caps its length (Math.min(...,200)): opacity only, never motion'
};
const fails=[];const fail=(f,what)=>{if(!ALLOW[f])fails.push(f+': '+what)};

// 1a. The tokens: defined in kinan-motion.css §1 (and zeroed in §2), nowhere else.
const sec=n=>{const a=motion.indexOf('/* ---------- '+n+' '),b=motion.indexOf('/* ---------- '+(n+1)+' ');assert(a>=0&&b>a,'kinan-motion.css section '+n);return motion.slice(a,b)};
const tokens=[...sec(1).matchAll(/(--(?:t|ease|m)-[\w-]+):([^;}]+)/g)].map(m=>({name:m[1],value:m[2].trim()}));
assert(tokens.length>=20,'the token section defines the motion tokens');
for(const f of [...css,...code])if(f!==MOTION){const s=noComments(read(f));
  for(const m of s.matchAll(/(?<![\w-])(--(?:t|ease)-[\w-]+)\s*:/g))fail(f,'defines its own motion token '+m[1])}
// 1b. No literal duration or curve in a transition / animation, in sheets or in CSS written by scripts and pages.
const LITERAL=v=>{const lit=v.replace(/var\([^()]*(?:\([^()]*\)[^()]*)*\)/g,'').replace(/calc\([^)]*\)/g,'');
  return /(^|[\s,(])\.?\d[\d.]*m?s\b/.test(lit)&&!/^\s*0m?s?\s*(!important)?\s*$/.test(lit)&&!/(^|[\s,])0s?\b/.test(lit.trim())||/cubic-bezier|steps\(|linear\(|\bease(-in|-out|-in-out)?\b|\blinear\b/.test(lit)};
const scanDecls=(f,s)=>{for(const m of s.matchAll(/(?:^|[;{\s"'`])((?:transition|animation)(?:-duration|-delay|-timing-function)?)\s*:\s*([^;}'"`]*)/g))
  if(LITERAL(m[2]))fail(f,m[1]+':'+m[2].trim().slice(0,70))};
const net=sec(2);
for(const f of css){if(f===MOTION){scanDecls(f,noComments(motion.replace(sec(1),'').replace(net,'')));continue}scanDecls(f,noComments(read(f)))}
// The reduced-motion net is the only place with a literal (1ms), and only there.
assert.equal((noComments(net).match(/animation-duration:1ms!important/g)||[]).length,2,'the reduced-motion net (1ms) is in §2 under both switches');
for(const f of code){const s=noComments(read(f));
  if(f!=='ui/kinan-motion.js'&&f!=='ui/motion-curve.js'&&/cubic-bezier\(\s*[-\d.]/.test(s))fail(f,'writes a cubic-bezier of its own');
  scanDecls(f,s);
  for(const m of s.matchAll(/\.animate\(([\s\S]{0,400}?)\)(?:\.|;|\n)/g))if(/duration:\s*(?:Math\.\w+\()?[^,}]*\b[1-9]\d*\b/.test(m[1].replace(/\[[^\]]*\]/g,''))&&!/KinanMotion|\bM\.(ms|hold)|\b(dur|time|duration|ms|tok)\b/.test(m[1]))fail(f,'a Web Animation with its own duration');
  for(const m of s.matchAll(/easing:\s*'([^']+)'/g))fail(f,'a Web Animation with its own curve '+m[1])}

// 2. Reduced motion: both switches zero every motion duration and distance; holds (not motion) keep their length.
const HOLD=new Set(['--t-confirm','--t-notice','--t-undo','--t-tip-warm','--t-card-delay','--t-spin','--t-loop','--t-intro']);
const moving=tokens.filter(t=>/^--t-/.test(t.name)&&!HOLD.has(t.name)).map(t=>t.name);
const kx=/body\.kx-reduced-motion\{([^}]*)\}/.exec(net)?.[1]||'',sys=/@media \(prefers-reduced-motion:reduce\)\{body\{([^}]*)\}\}/.exec(net)?.[1]||'';
for(const name of [...moving,'--m-remove','--m-toast','--m-slide','--m-rise'])for(const [label,block] of [['KINAN reduced motion',kx],['prefers-reduced-motion',sys]])
  assert(new RegExp(name+':0(ms|px)').test(block),label+' zeroes '+name);
assert(/body\.kx-reduced-motion \*[\s\S]*?transition-duration:1ms!important/.test(net)&&/prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{[\s\S]*?transition-duration:1ms!important/.test(net),'the net covers both switches');
assert(motionJs.includes("prefers-reduced-motion: reduce")&&motionJs.includes("'kx-reduced-motion'")&&/const ms=[^\n]*if\(reduced\(\)\)return 0/.test(motionJs),'KinanMotion.ms is 0 under both switches');
// The floating windows read the same file (their sheet imports it), so their motion and focus follow it too.
assert(read('electron/floating/floating-surface.css').includes('@import url("../../ui/kinan-motion.css");'),'the floating windows load the motion system');

// 3. Focus: a tint, never a ring. A ring is an outline, or a box-shadow spread that is not the 100vmax tint.
const SWITCH_EDGE=/kx-toggle input\[type="checkbox"\]/; // a switch recolours its own off-state edge (owner: «selected = legal-switch look»)
const tintVar=name=>{for(const f of css){const m=new RegExp(name+':([^;}]+)').exec(read(f));if(m)return /100vmax/.test(m[1])}return false};
for(const f of css){const s=noComments(read(f)),ctx=[];const re=/([^{};]*)\{|\}/g;let m;
  while((m=re.exec(s))){
    if(m[0]==='}'){const c=ctx.pop();if(!c||!c.rule||!/:focus/.test(c.sel.replace(/:not\((?:[^()]|\([^()]*\))*\)/g,'')))continue;
      const body=s.slice(c.start,m.index),at=ctx.map(x=>x.sel).join(' ');
      if(/forced-colors|high-contrast|prefers-contrast/.test(at+c.sel)||SWITCH_EDGE.test(c.sel))continue;
      const outline=/(?:^|;)\s*outline(?:-style|-width)?\s*:\s*(?!none|0(?:px)?\s*(?:!important)?\s*(?:;|$))[^;]+/.test(body);
      const shadow=((/box-shadow\s*:([^;]*)/.exec(body)||[])[1]||'').replace(/inset 0 0 0 100vmax var\([^)]*\)/g,'');
      // fields too (owner 2026-12-21): a field may only recolour its own 1px edge (border, or the inset 1px edge it rests with)
      const ring=/0 0 0 (?!1px)[\d.]+px/.test(shadow.replace(/inset 0 0 0 1px [^,]+/g,''))||/(?<!inset )0 0 0 1px/.test(shadow)||/var\((--[\w-]*focus[\w-]*)\)/.test(shadow)&&!tintVar(/var\((--[\w-]*focus[\w-]*)\)/.exec(shadow)[1]);
      if(outline||ring)fails.push(f+': a focus ring on '+c.sel.trim().slice(0,80));continue}
    const sel=m[1].trim();ctx.push({sel,rule:!sel.startsWith('@'),start:re.lastIndex})}}
assert(/body:not\(\.kx-high-contrast\) :focus-visible\{outline:none!important\}/.test(motion)&&/@media \(forced-colors:active\)\{:focus-visible\{outline:2px solid Highlight!important\}\}/.test(motion),'focus: no ring in the shell, a system outline in forced colours');

// 4. Truncation at the logical end and reserved widths.
assert(/\.km-trunc\{[^}]*text-overflow:ellipsis[^}]*unicode-bidi:plaintext/.test(motion),'km-trunc cuts the end of the text in its own direction');
for(const f of css){const s=noComments(read(f));for(const r of s.matchAll(/([^{}]+)\{([^}]*text-overflow:ellipsis[^}]*)\}/g))
  if(/direction:ltr/.test(r[2])&&!/unicode-bidi:plaintext/.test(r[2])&&/address|url|title|name/.test(r[1])&&/km-/.test(r[1]))fails.push(f+': '+r[1].trim().slice(0,60)+' cuts the start of RTL text')}
assert(/\.km-lab>span\{grid-area:1\/1/.test(motion)&&/\.km-lab>\.km-lab-done\{visibility:hidden\}/.test(motion),'a label slot stacks both words in one cell: as wide as the longer one');
assert(/\.km-confirm>\*\{grid-area:1\/1\}/.test(motion),'inline confirm reserves its slot');
assert(motionJs.includes('<span class="km-lab-done">'),'every expanding action carries its done word in the same slot');

// 5. Colours and corners of the moving parts come from the theme.
assert(/--zen-r-in:calc\(8px \* var\(--r-k/.test(sec(1)),'the one 8px corner (--zen-r-in) lives here and follows the corner setting (--r-k)');
// The corner family (owner 2026-12-21, pages and websites match): the page corner and the main card are --zen-r-in's multiples,
// and no sheet of a document that loads this file writes the 8px corner itself (check:page-corners compares them at runtime).
assert(/--zen-r-page:round\(calc\(var\(--zen-r-in\) \* 1\.25\),1px\);--zen-r-card:calc\(var\(--zen-r-in\) \* 2\)/.test(sec(1)),'the page corner and the main card corner are --zen-r-in multiples');
{const docs=[...walk('ui',/\.html$/),...walk('electron',/\.html$/)].map(f=>[f,read(f)]),users={};
 for(const [f,s] of docs)for(const m of s.matchAll(/href="([^"]+\.css)"/g)){const c=path.posix.normalize(path.posix.join(path.posix.dirname(f),m[1]));(users[c]||=[]).push(s.includes('kinan-motion.css'))}
 for(const [f,loads] of Object.entries(users))if(f!==MOTION&&loads.every(Boolean)&&fs.existsSync(path.join(root,f))&&/calc\(8px ?\* ?var\(--r-k/.test(noComments(read(f))))fails.push(f+': writes the 8px corner itself (var(--zen-r-in))')}
for(const t of [...sec(1).matchAll(/(--km-[\w-]+):([^;}]+)/g)])if(t[1]!=='--km-on-shadow')assert(!/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i.test(t[2]),t[1]+' is a theme colour, not a literal');
{const rules=noComments(motion.replace(sec(1),''));
 assert(!/#[0-9a-f]{3,8}\b/i.test(rules),'no literal colour in the motion rules');
 for(const m of rules.matchAll(/border-radius:([^;}]+)/g))assert(/var\(--zen-r-in\)|inherit|50%|0\b/.test(m[1]),'motion corners use --zen-r-in: '+m[1])}

// 6. One implementation each, and the old motion code is gone.
const MADE={'km-hl':'the highlight pill','km-act':'an expanding row action','km-confirm-ask':'inline confirm','km-progress':'a progress bar','km-lab':'a label slot'};
const highlightSync=require('./sync-motion-highlight.js');highlightSync.check();
for(const f of code)if(f!=='ui/kinan-motion.js'){const s=noComments(f==='electron/page-preload.js'?read(f).replace(highlightSync.block,''):read(f));
  for(const [cls,what] of Object.entries(MADE))if(new RegExp('(?<!/)(class=\\\\?["\']|className\\s*=\\s*[\'"]|classList\\.add\\([\'"])'+cls+'(?![\\w-])').test(s))fails.push(f+': makes '+what+' itself (KinanMotion)');
  if(/function (removeRow|undoList|springValue|confirmHTML|placePill|hlState)\(/.test(s))fails.push(f+': a second copy of a KinanMotion behaviour')}
const exported=/window\.KinanMotion=Object\.freeze\(\{([^}]*)\}\)/.exec(motionJs)[1].split(',').map(s=>s.trim()).filter(Boolean);
const everything=code.filter(f=>f!=='ui/kinan-motion.js').map(f=>read(f)).join('\n')+walk('scripts',/\.js$/).map(f=>read(f)).join('\n');
for(const name of exported)assert(new RegExp('KinanMotion\\??\\.'+name+'\\b|\\bM\\.'+name+'\\b').test(everything),'KinanMotion.'+name+' is used outside the motion system (else it stays internal)');
const OLD=['kx-hint-done','vtabsReduceMotion','vtabsEaseOut','vtabsEaseIn','VTABS_OPEN_MS','VTABS_FOLD_MS','MORPH_OPEN_MS','MORPH_CLOSE_MS','reducedQuery'];
const shell=[...css,...code].map(f=>read(f)).join('\n');
for(const name of OLD)assert(!new RegExp('(?<![\\w-])'+name+'(?![\\w-])').test(shell),'old motion code is gone: '+name);

// 7. Coverage: surfaces the owner named, held on the shared system (docs/HANDOFF-motion-system.md, coverage table).
{const cmd=noComments(read('ui/command-bar.css')),canvas=noComments(read('ui/canvas.css'));
 assert(/\.command-results\{[^}]*overflow:hidden auto/.test(cmd),'command bar: the results never scroll sideways (owner 2026-12-21)');
 assert(!/\.command-input\{[^}]*border:1px solid var\(--field-border/.test(cmd)&&!/command-input[^{]*\{[^}]*box-shadow:inset 0 0 0 1px/.test(cmd),'command bar: the field has no frame or ring of its own');
 assert(/#commandResults','\.command-row',true/.test(motionJs),'command bar: the results are a highlight list');
 for(const m of canvas.matchAll(/([^{}]+)\{([^}]*)\}/g))if(/box-shadow:[^;]*0 0 0 [1-9][\d.]*px/.test(m[2])||/outline:\s*[1-9]/.test(m[2]))fails.push('ui/canvas.css: a ring on '+m[1].trim().slice(0,60));
 assert(/#kinanCanvas \.cv-boards \.cv-board\.current\{background:var\(--km-on-bg\)/.test(canvas),'canvas: the open board wears the legal-switch selected look');
 assert(!/\.bm-folder\.active/.test(read('ui/bookmarks-explorer.css')+read('ui/bookmarks-explorer.js'))&&/\.bm-sidebar \.bm-folder\.selected\{background:transparent;color:var\(--km-on-ink\)/.test(read('ui/design-settings.css')),'bookmarks folders: the chosen folder wears the legal-switch ink, never an accent wash');
 {const mpc=noComments(read('ui/media-panel.css')),mpj=read('ui/media-panel.js');
  assert(!/\.mp-item:hover|\.mp-actions \.k-ib/.test(mpc)&&/list\.dataset\.kmHl='\.mp-item'/.test(mpj)&&/mp-actions km-actions km-over km-keep/.test(mpj)&&/KinanMotion\.action\(/.test(mpj)&&/el\('div','chrome-popover-heading'\)/.test(mpj),
   'media panel: shared highlight on its rows, shared expanding row actions, the shared popover heading (its own hover/k-ib row buttons are gone)');}
 assert(/kx-sidebar-on:not\(\.kx-sidebar-auto,\.website-fullscreen\) #quickSidebar\{top:0/.test(canvas),'canvas: the pinned sidebar covers its column from the top (no toolbar shows above it)');
 // settings cards and Customize (owner queue 2026-12-21): a card heading, the way to an add-on's page and a Home element row
 // answer with the shared tint (§13); Home's engines and card styles are choice cards on the shared highlight, chosen = legal switch
 assert(/title\.classList\.add\('km-tint'\)/.test(read('ui/settings/01-core.js'))&&/class="kx-adv-row km-tint"/.test(read('ui/settings/02-addons.js'))&&/kx-home-row'\+\(sub\?' km-tint'/.test(read('ui/settings/08-home-cards.js')),'settings cards: the heading, the add-on page row and Home element rows are tint rows');
 for(const f of css){const s=noComments(read(f));if(/kx-group-toggle:hover|kx-adv-row:hover|kx-home-row[^{]*:hover|kx-card-mode:hover|kx-card-mode\.selected\{border-color:var\(--accent/.test(s))fails.push(f+': a settings card row or choice card paints its own hover or accent chosen look')}
 assert(/\['\.search-engine-grid,\.ks-engines','\.engine-option',false,true\],\['\.kx-card-modes','\.kx-card-mode',false,true\]/.test(motionJs),'Customize and setup: the engines and card styles are highlight hosts');
 assert(!/#kinanSetup \.engine-option\.selected\{|\.engine-option:not\(\.selected\)|button\.engine-option/.test(css.map(f=>noComments(read(f))).join('\n')),'setup engines: chosen = legal switch, no accent frame or own hover');
 // the page's autofill / password / field-history offer (a sandboxed data window): the shared sheet inlined, the shared
 // highlight script run in it, the card unfolds from the field; no hover or keyboard-row paint of its own
 {const offer=noComments(read('electron/vault/offer-window.js'));
  assert(/motionFile\('kinan-motion\.css'\)/.test(offer)&&/motionFile\('motion-curve\.js'\)\+'\\n'\+motionFile\('kinan-motion\.js'\)/.test(offer)&&/data-km-hl="button\[aria-selected\]" data-km-hl-list/.test(offer)&&/km-unfold/.test(offer),'autofill offer: the motion system\'s sheet and highlight, unfold from the field');
  assert(!/--offer-hover|button\.pointer|:hover,button\[aria-selected=true\]\{background:var/.test(offer+read('electron/vault/offer-preload.js')),'autofill offer: no hover or keyboard-row colour of its own');}}
 // floating windows (owner queue item 3): the tab menu and the bar's «…» tools menu are highlight hosts in their own window
 for(const [name,rule] of [['tabmenu',/\.tab-menu button:focus-visible\{background/],['tools',/\.tool:hover\{/]]){const html=read('electron/floating/floating-'+name+'.html');
  assert(/src="\.\.\/\.\.\/ui\/motion-curve\.js"><\/script><script defer src="\.\.\/\.\.\/ui\/kinan-motion\.js"/.test(html)&&/<main id="list" role="menu" data-km-hl=/.test(html)&&!rule.test(noComments(read('electron/floating/floating-'+name+'.css'))),'floating '+name+': the shared highlight, no hover or focus paint of its own')}
 assert(/--hover-bg:var\(--g-hover\);--state-press:var\(--g-press\)/.test(read('electron/floating/floating-surface.css')),'floating windows: the highlight takes the glass tones');
 // one visit or one finished download dropped from a list: the row slips out with Undo (undoList), like the clipboard
 {const h=noComments(read('ui/features/history-ui.js')),d=noComments(read('ui/features/downloads-ui.js')),ev=noComments(read('ui/app-events.js'));
  assert(/historyUndo=KinanMotion\.undoList\(/.test(h)&&/historyPending\.has\(historyKey/.test(h)&&/downloadUndo=KinanMotion\.undoList\(/.test(d)&&/action==='remove'\)return void removeDownloadRow\(/.test(d)&&/action==='remove'\)\{void removeDownloadRow\(/.test(ev)&&!/'remove'\?api\.downloadRemove/.test(ev),'history / downloads: single-row delete leaves with Undo');}
 // floating downloads: the shared row actions (kept over the row end) and the one progress bar; no hover paint of its own
 {const html=read('electron/floating/floating-downloads.html'),js=noComments(read('electron/floating/floating-downloads.js')),sheet=noComments(read('electron/floating/floating-downloads.css'));
  assert(/src="\.\.\/\.\.\/ui\/motion-curve\.js"><\/script><script defer src="\.\.\/\.\.\/ui\/kinan-motion\.js"/.test(html)&&/KinanMotion\.action\(/.test(js)&&/km-actions km-over km-keep/.test(js)&&/KinanMotion\.progress\(/.test(js)&&/KinanMotion\.setProgress\(/.test(js)&&!/'progress'\)|<progress/.test(js),'floating downloads: shared row actions and progress bar');
  assert(!/\.item:hover|\.actions button|(^|[^-])progress(::|\{)/.test(sheet),'floating downloads: no row or button hover, no native progress paint');}

 // tips (owner queue item 3): the «?» and control tips, the tab hover card (main strip and floating strip) and the floating
 // bar's tips share one timing and glide (KinanMotion.tips); none keeps a delay or a warm window of its own
 {const tipFiles={'ui/kinan-hint.js':/KinanMotion\.tips\(\)/,'ui/app-tab-preview.js':/KinanMotion\.tips\(\{wait:'--t-card-delay'\}\)/,'electron/floating/floating-bar.js':/KinanMotion\.tips\(\)/,'electron/floating/floating-tabs.js':/KinanMotion\.tips\(\{wait:'--t-card-delay'\}\)/};
  for(const [f,use] of Object.entries(tipFiles)){const s=noComments(read(f));if(!use.test(s))fails.push(f+': its tip does not use KinanMotion.tips');if(/setTimeout\([^;]*[sS]how[^;]*,\s*\d{3}\)|--t-tip-warm|lastTipAt/.test(s))fails.push(f+': a tip delay or warm window of its own')}
  assert(/src="\.\.\/\.\.\/ui\/motion-curve\.js"><\/script>\s*<script defer src="\.\.\/\.\.\/ui\/kinan-motion\.js"/.test(read('electron/floating/floating-bar.html')),'floating bar: loads the shared motion scripts for its tips');}

 // PDF editor (owner queue item 4): the shell's motion scripts and sheet, menus / field list / folder list on the shared
 // highlight, hover and press on the shared tones, chosen = legal switch, the one progress bar, no reduced-motion net of
 // its own (the shared one, and KINAN's own switch comes with the shell's look); the tip view reads the tokens too
 {const html=read('ui/pdf-editor/index.html'),sheet=noComments(read('ui/pdf-editor/pdf-editor.css')),js=noComments(read('ui/pdf-editor/pdf-editor.js'));
  assert(/href="\.\.\/ui\/kinan-motion\.css"/.test(html)&&/src="\.\.\/ui\/motion-curve\.js"><\/script>\s*<script src="\.\.\/ui\/kinan-motion\.js"/.test(html),'PDF editor: loads the shared motion sheet and scripts');
  assert(/\['\.kpdf-menu','button:not\(:disabled\):not\(\.k-ib\)',false\],\['\.kpdf-flist','\.kpdf-frow',false\],\['\.kpdf-folder-list','label',false\]/.test(motionJs),'PDF editor: menus, the field list and the folder list are highlight hosts');
  if(/\.kpdf-menu button:hover|\.kpdf-frow:hover|\.kpdf-folder-list label:hover|prefers-reduced-motion|background:var\(--state-hover\)|\.kpdf-progress/.test(sheet))fails.push('ui/pdf-editor/pdf-editor.css: a hover, progress or reduced-motion rule of its own');
  assert(/\.kpdf-seg button\[aria-selected="true"\],\.kpdf-seg button\.selected\{background:var\(--km-on-bg\);color:var\(--km-on-ink\);box-shadow:var\(--km-on-shadow\)/.test(sheet)&&/\.kpdf-save-kind:has\(input:checked\)\{border-color:transparent;background:var\(--km-on-bg\)/.test(sheet),'PDF editor: the chosen option wears the legal switch');
  assert(/KinanMotion\.progress\(/.test(js)&&/kx-reduced-motion\|private-mode/.test(js),'PDF editor: the one progress bar; KINAN\'s reduced motion follows the shell');
  assert(/\['\/ui\/motion-curve\.js',[^\]]+\],\['\/ui\/kinan-motion\.js',/.test(read('electron/pdf/pdf-editor.js')),'PDF editor: its origin serves the shared motion scripts (else KinanMotion is undefined there)');
  assert(/href="kinan-motion\.css"/.test(read('ui/hint-view.html')),'tip view: reads the motion tokens');}
 // media clip editor (video trim): the one progress bar, no bar of its own
 assert(/KinanMotion\.progress\(0\)/.test(read('ui/media-panel.js'))&&/KinanMotion\.setProgress\(root\.querySelector\('\.mc-progress \.km-progress'\)/.test(read('ui/media-panel.js'))&&!/mc-bar/.test(read('ui/media-panel.css')+read('ui/media-panel.js')),'media clip editor: the shared progress bar');
 // print preview cannot load the shell's files (ALLOW): its two motions copy the tokens by value
 {const pp=read('electron/print-preview.html'),tok=n=>new RegExp(n+':([^;]+);').exec(motion)?.[1].trim(),sec=v=>parseFloat(v)/(/ms$/.test(v)?1000:1);
  const turn=/#moreChevron\{[^}]*transition:transform ([\d.]+)s (cubic-bezier\([^)]*\))/.exec(pp),shine=/animation:pp-shine ([\d.]+)s linear infinite/g;
  assert(turn&&+turn[1]===sec(tok('--t-quick'))&&turn[2].replace(/\s/g,'')===tok('--ease-settle').replace(/\s/g,''),'print preview: the chevron turns in --t-quick on --ease-settle');
  for(const m of pp.matchAll(shine))assert.equal(+m[1],sec(tok('--t-loop')),'print preview: the shimmer loops in --t-loop');}

 // 8. Every KINAN window reads the motion sheet: an HTML window links ui/kinan-motion.css (or a sheet that imports it), a data
 // window inlines it (the autofill offers; shell-look.js for the screen picker, the sharing bar and the pinned capture);
 // the rest are listed with their reason (COVERAGE.md, «Windows»)
 {const WINDOW_EXCEPTIONS={
   'electron/print-preview.html':'hashed CSP, no file access: its two motions copy the tokens by value (checked above)',
   'electron/floating/floating-page.html':'a status page (title, detail, code) with no control and nothing that moves'};
  const imports=new Set(css.filter(f=>/@import\s+(url\()?["'][^"']*kinan-motion\.css/.test(read(f))).map(f=>path.basename(f)));
  for(const f of code.filter(f=>f.endsWith('.html'))){const s=noComments(read(f)),sheets=[...s.matchAll(/href="([^"]+\.css)"/g)].map(m=>path.basename(m[1]));
   if(!sheets.some(n=>n==='kinan-motion.css'||imports.has(n))&&!WINDOW_EXCEPTIONS[f])fails.push(f+': a window that does not read ui/kinan-motion.css (link it, or list it with its reason)')}
  for(const f of Object.keys(WINDOW_EXCEPTIONS))assert(fs.existsSync(path.join(root,f)),'window exception still exists: '+f);
  assert(/motionFile\('kinan-motion\.css'\)/.test(read('electron/vault/offer-window.js')),'autofill offers: inline the motion sheet');
  const look=read('electron/shell-look.js');
  assert(/readFileSync\(.*'kinan-motion\.css'/.test(look)&&/return motion\(\)\+/.test(look),'shell-look.js: lookCss starts with the motion sheet');
  for(const f of ['electron/screen-share.js','electron/capture/capture-extras.js'])assert(/lookBody\(look\)/.test(read(f)),f+': the body takes KINAN\'s high contrast / reduced motion (lookBody)');
  const share=noComments(read('electron/screen-share.js'))+noComments(look);
  if(/outline:2px|var\(--hover\)|box-shadow:0 0 0 1px var\(--accent\)/.test(share))fails.push('screen picker / shell-look: a focus ring, an own hover tone or an accent frame');}

 // 9. Hover tones: a hover paints with the shared tones (--km-hl, --km-press and the theme tones they read) or nothing.
 // The surfaces that keep a tone of their own are counted per sheet, each with its reason (COVERAGE.md, «Local hover
 // tones»); a new one fails until it moves onto the shared tones or is listed here.
 {const SHARED_TONE=/^\s*((linear-gradient\()?var\(--(km-hl|km-press|km-danger-tint|hover-bg|state-hover|state-press|hover-selected-bg|g-hover|g-glass-hover|ds-hover)[,)]|transparent|none)/;
  const LOCAL_HOVER={
   'ui/experience-v2.css':[11,'Home over the wallpaper (--home-ink), window close red (#c42b1c, the OS caption colour), the selected tab-overflow row, scrollbar thumb, accent buttons (global button style, owner)'],
   'electron/floating/floating-tabs.css':[10,'generated from the tab sheets (tab-anatomy.css, design-tabs.css): the tab strip and window buttons, window-theme-qa / tab-anatomy-qa own their tones'],
   'ui/tab-anatomy.css':[9,'tab tiles, the tab strip buttons and the caption buttons (--caption-*-hover): window-theme-qa / tab-anatomy-qa own their tones'],
   'ui/pdf-editor/pdf-editor.css':[4,'the accent save button, controls on the accent fill and page spots on the document (global button style, owner)'],
   'ui/home-brave.css':[1,'Home\'s rail buttons over the wallpaper (--hb-chip); the search field and its suggestions use the shared tones'],
   'ui/zen-sheet.css':[6,'tab group colours (--group-ink), quiet buttons (--btn-quiet-hover), site account buttons on a tab, the canvas board chips, the quick sidebar on the page colour, the toolbar tile press'],
   'ui/design-tabs.css':[2,'controls on the accent-filled active tab (--on-accent)'],
   'ui/settings-cards.css':[1,'the accent action row on a card (global button style, owner)'],
   'ui/snap-layouts.css':[2,'snap layout zones preview the accent where the window will land'],
   'ui/sticky-notes.css':[2,'notes on their paper colour and over the wallpaper (--home-ink)'],
   'ui/kinan-motion.css':[4,'the final-confirm red face, a chosen option that keeps its legal-switch fill under the pointer, a chosen choice card that keeps its accent tint under the pointer, and a menu\'s checked / current row that keeps its state layer under the pointer (§15)'],
   'ui/canvas.css':[1,'the open board chip (legal switch) under the pointer'],'ui/design-settings.css':[1,'the group colour chips (--group-hue)'],
'ui/editor.css':[1,'the accent primary button (global button style, owner)'],
   'ui/quick-peek.css':[1,'the peek\'s accent pill buttons over a page'],
   // the assistant's card window keeps its own palette (--card-hover), not the shell theme
   [css.find(f=>/^ui\/[a-z]+-card\.css$/.test(f))]:[1,'its own palette (--card-hover)'],
   'electron/floating/floating-bar.css':[3,'glass controls (--g-control-hover) and the caption close red (--caption-close-hover) of the floating bar']};
  const seen={};
  for(const f of css){const s=noComments(read(f));for(const m of s.matchAll(/:hover[^{]*\{([^}]*)\}/g)){const bg=/background(?:-color)?\s*:([^;}]*)/.exec(m[1]);if(bg&&!SHARED_TONE.test(bg[1]))seen[f]=(seen[f]||0)+1}}
  for(const [f,n] of Object.entries(seen))if(n>(LOCAL_HOVER[f]?.[0]||0))fails.push(f+': '+n+' hover tones of its own (allowed '+(LOCAL_HOVER[f]?.[0]||0)+'): use --km-hl / --km-press');
  for(const [f,[n]] of Object.entries(LOCAL_HOVER))if((seen[f]||0)<n)fails.push(f+': now '+(seen[f]||0)+' hover tones of its own, lower its allowance ('+n+') in motion-system-qa §9')}

// 10 Select lists (owner 2026-12-22): every <select> opens the browser's one menu (ui/kinan-select.js), drawn by the shared
//    popover shell and open motion, never the browser's own list with a frame, a tick and two highlights of its own; the
//    field never wears a ring while open and recolours its edge for keyboard focus only.
{
  const index=read('ui/index.html');
  if(!/<script src="kinan-motion\.js"><\/script>\s*<script src="kinan-select\.js"><\/script>/.test(index))fails.push('ui/index.html: load kinan-select.js right after kinan-motion.js');
  const sel=noComments(read('ui/kinan-select.js'));
  for(const need of ['showPopover','data-km-hl-list','dispatchEvent(new Event(\'change\'','aria-activedescendant'])if(!sel.includes(need))fails.push('ui/kinan-select.js: lost '+need);
  for(const f of css){
    if(f===MOTION||ALLOW[f])continue;const s=noComments(read(f));
    for(const m of s.matchAll(/([^{}]+)\{/g)){const head=m[1];
      for(const part of head.split(',')){
        if(/::picker\(select\)|::checkmark|\bselect\s+option\b|\boption:(checked|hover)/.test(part))fails.push(f+': '+part.trim().slice(0,80)+' — a select\'s list is the shared menu (kinan-motion.css §14)');
        if(/\bselect\b[^,]*:focus(?![-\w])/.test(part))fails.push(f+': '+part.trim().slice(0,80)+' — a select shows keyboard focus only (:focus-visible)');
        if(/\bselect:open\b/.test(part)&&!/\.tabstrip/.test(part))fails.push(f+': '+part.trim().slice(0,80)+' — no look of its own while open (select[data-km-open] in §14)');
      }}
  }
  const shell=noComments(read('ui/design-v2.css')),pop=noComments(read('ui/zen-sheet.css'));
  // the lists that used to draw their own popup (a frame, a shadow, a corner of their own, no motion) are in the shared shell and motion
  const shellList=(/:is\(([^)]*)\)\{\s*background:var\(--pop-surface\)!important/.exec(shell)||[])[1]||'',popList=(/:is\(([^)]*)\):not\(\[hidden\]\)\{\s*border-radius:var\(--zen-r-panel\);animation:kx-pop-in/.exec(pop)||[])[1]||'';
  for(const c of ['.km-select-menu','.kx-font-panel','.cv-menu','.capture-editor-shape-menu','.media-clip-editor']){
    if(!shellList.split(/,\s*/).includes(c))fails.push('ui/design-v2.css §5: '+c+' left the shared popover shell');
    if(!popList.split(/,\s*/).includes(c))fails.push('ui/zen-sheet.css: '+c+' left the shared open motion')}
  // the screenshot editor opens like a dialog; its panel keeps nothing after the unfold (fill backwards), since a kept
  // scale/translate makes it the containing block of the rail's fixed shapes menu and moves the menu off the rail
  const cap=/#captureEditor:not\(\[hidden\]\) \.capture-editor-panel\{animation:kx-unfold [^;}]*/.exec(shell);
  if(!cap)fails.push('ui/design-v2.css: the screenshot editor panel lost its open motion (kx-unfold)');
  else if(!/\bbackwards\b/.test(cap[0])||/\bboth\b|\bforwards\b/.test(cap[0]))fails.push('ui/design-v2.css: the screenshot editor panel must unfold with fill backwards (a kept transform moves the fixed shapes menu)');
  // selects live only in the main window (which loads the script); a new window with one needs kinan-select.js too
  for(const f of code){if(f.startsWith('ui/')&&!f.startsWith('ui/pdf-editor/')||ALLOW[f])continue;const s=noComments(read(f));
    if(/<select\b|createElement\(['"]select['"]\)/.test(s))fails.push(f+': a <select> outside the main window: load ui/kinan-select.js there and list it here')}
}

// 15. Choices keep the chosen one in sight (owner 2026-12-22: in Customize, the theme mode and the search engine picker the
//     chosen option disappeared while the pointer moved over the options). kinan-motion.css §15; real pointer, pixels and
//     a pick in scripts/choice-hover-runtime.js. Each check names what it holds.
{const m=noComments(motion),at=m.indexOf('[data-km-hl-choice]>.km-hl-item{'),s15=at<0?'':m.slice(at);
 const ch=(ok,what)=>{if(!ok)fails.push('choices (§15): '+what)};
 // the chosen option keeps the legal-switch fill and lift under the pointer and the press, in every choice family
 const keep=/:is\(([^{]*)\):is\(\.selected,\[aria-checked="true"\],\[aria-pressed="true"\],\[aria-selected="true"\]\):is\(:hover,:active\)\{\s*background-color:var\(--km-on-bg\)!important;background-image:none!important;border-color:transparent!important;box-shadow:var\(--km-on-shadow\)!important\}/.exec(s15);
 ch(keep,'the chosen option of a choice group must keep the legal-switch fill and lift under the pointer and the press');
 for(const fam of ['.kx-choices.kx-seg>button',':is(section.kx-group,#kinanSetup) .kx-choices>button','.legal-switch-item','.kpdf-seg button','.clip-filters button','#kinanSetup .ks-imp-list .ks-opt'])
  ch(keep&&keep[1].includes(fam),fam+' left the kept-chosen rule');
 // the chosen choice card (owner 2026-12-23): accent-tinted surface, its own edge in the accent, label in the accent ink, kept under the pointer
 ch(/\[data-km-hl-choice\]>\.km-hl-item:is\(\.selected,\[aria-checked="true"\],\[aria-pressed="true"\]\):is\(:hover,:active\)\{\s*background-color:var\(--km-pick-bg\)!important;background-image:none!important;border-color:var\(--km-pick-line\)!important;box-shadow:none!important;color:var\(--km-on-ink\)\}/.test(s15),'a chosen choice card keeps the accent tint and accent edge, also under the pointer and the press');
 ch(/--km-pick-bg:color-mix\(in oklab,var\(--accent\) \d+%,var\(--surface\)\)/.test(sec(1))&&/--km-pick-line:color-mix\(in oklab,var\(--accent\) \d+%,transparent\)/.test(sec(1)),'the chosen card tokens (--km-pick-bg, --km-pick-line) are theme colours in §1');
 ch(/\.kx-card-modes>\.kx-card-mode\)\.selected\{background:var\(--km-pick-bg\);border-color:var\(--km-pick-line\);box-shadow:none\}/.test(noComments(read('ui/design-settings.css'))),'the Light / Dark / Device tiles, engines and card styles: chosen = the accent tint and edge');
 // choice cards sit on the quiet track with no frame; the gliding pill shows through a pointed card (never cleared to transparent)
 ch(/^\[data-km-hl-choice\]>\.km-hl-item\{background-color:var\(--km-choice-rest\);border-color:transparent\}/.test(s15),'choice cards rest on the quiet track fill (--km-choice-rest) with no frame');
 ch(/--km-choice-rest:color-mix\(in oklch,var\(--text\) 5%,transparent\)/.test(sec(1)),'--km-choice-rest is the segmented track\'s quiet fill (text 5%)');
 ch(/\.km-hl-live \.km-hl-item:is\(:hover,:focus-visible\):not\(:disabled,\.selected,\[aria-checked="true"\],\[aria-pressed="true"\],\[data-km-hl-choice\]>\*\)/.test(sec(4)),'a pointed choice card keeps its own fill over the pill (§4 clears only list rows)');
 ch(/:is\(\.kx-mode-tile,:is\(\.search-engine-grid,\.ks-engines\)>\.engine-option,\.kx-card-modes>\.kx-card-mode\)\{border:1px solid transparent;border-radius:var\(--zen-r-in\);background:var\(--km-choice-rest\)/.test(noComments(read('ui/design-settings.css'))),'the choice cards (Light / Dark / Device, engines, card styles) rest on --km-choice-rest with no frame');
 // dark: the chosen surface is a clear step above the hover tone (surface-3 alone matched a pointed option)
 const dark=/body\.dark,body\.theme-midnight,body\.private-mode\{--km-on-bg:([^}]*)\}/.exec(m);
 ch(dark&&/color-mix\(in oklch,var\(--surface-3,var\(--surface\)\),var\(--text\) (\d+)%\)/.test(dark[1])&&Number(/(\d+)%\)$/.exec(dark[1].trim())[1])>=12,'dark: the chosen surface steps above the hover tone (surface-3 mixed toward the text by 12% or more)');
 // the choice hosts are marked as such, and the legal switch, setup's strips and the clipboard filters use the shared tokens
 for(const [host,item] of [['.kx-mode-tiles','.kx-mode-tile'],['.search-engine-grid,.ks-engines','.engine-option'],['.kx-card-modes','.kx-card-mode'],['#kinanSetup .ks-grid:has(>.ks-tile)','.ks-tile'],['#kinanSetup .ks-grid:has(>.ks-wall)','.ks-wall']])
  ch(motionJs.includes("['"+host+"','"+item+"',false,true]"),host+' is a choice host (kinan-motion.js AUTO, 4th field)');
 ch(/if\(choice\)h\.setAttribute\('data-km-hl-choice',''\)/.test(motionJs),'adoptHosts marks choice hosts (data-km-hl-choice)');
 ch(/\.legal-switch-item\.selected\{color:var\(--km-on-ink\);background:var\(--km-on-bg\);box-shadow:var\(--km-on-shadow\)\}/.test(noComments(read('ui/experience-v2.css'))),'the legal switch\'s chosen item is the shared legal-switch look (km-on tokens)');
 ch(/#kinanSetup \.ks-seg-choice>button\.selected[^{]*\{background:var\(--km-on-bg\)!important;background-image:none!important;color:var\(--km-on-ink\)!important;font-weight:600;border-color:transparent!important;box-shadow:var\(--km-on-shadow\)!important\}/.test(noComments(read('ui/first-run.css'))),'setup\'s strips: the chosen option is the shared legal-switch look');
 ch(/\.clip-filters button\{border:1px solid transparent;background:var\(--km-choice-rest\)/.test(noComments(read('ui/experience-v2.css')))&&/\.clip-filters button:not\(\[aria-pressed=true\]\):hover\{background:var\(--hover-bg\)\}/.test(noComments(read('ui/experience-v2.css'))),'the clipboard filters rest on the quiet fill and answer the pointer');
 // no sheet paints a chosen option of a choice group under the pointer (the old «a selected item deepens its tint»)
 const FAM=/kx-mode-tile|engine-option|kx-card-mode|data-kx-theme|data-kx-custom|kx-choices|kx-seg|legal-switch|kpdf-seg|kpdf-save-kind|clip-filters|ks-tile|ks-wall|ks-opt|ks-seg-choice|kx-theme-switch/;
 const CHOSEN=/\.selected|\[aria-(checked|pressed|selected)=["']?true|:checked|\.current/;
 for(const f of css){if(f===MOTION)continue;const s=noComments(read(f));
  for(const r of s.matchAll(/([^{}]+)\{([^{}]*)\}/g))for(const part of r[1].split(/,(?![^()]*\))/))
   if(FAM.test(part)&&CHOSEN.test(part)&&/:hover|:active/.test(part)&&/background/.test(r[2])&&!/:not\([^)]*(selected|true|checked)/.test(part)&&!/kx-high-contrast/.test(part))
    fails.push(f+': '+part.trim().slice(0,90)+' paints a chosen option under the pointer (it keeps its look, kinan-motion.css §15)')}
 // Customize patches its window in place: the pill is not a row, and the hosts are marked again after the patch
 const studio=read('ui/settings/23-studio.js');
 ch(/filter\(n=>!n\.classList\?\.contains\('kx-flow'\)&&!n\.classList\?\.contains\('km-hl'\)\)/.test(studio),'Customize\'s patch skips the highlight pill (else every row moves onto its neighbour\'s node)');
 ch(/morphNode\(root,[^;]*\);window\.KinanMotion\?\.adopt\?\.\(root\)/.test(studio),'Customize marks its highlight hosts again after each patch (KinanMotion.adopt)');
 ch(/if\(!host\.isConnected\|\|!host\.dataset\.kmHl\)return;/.test(motionJs)&&/function adopt\(root\)/.test(motionJs),'a host the patch stripped is adopted again, and a node that stopped being a host is left alone');
}

// 16 One row action everywhere (owner 2026-12-23: «the small row buttons and pills move like the clipboard and downloads
//    rows»). A list row's icon actions are KinanMotion.action (expanding, shared hover/press/on/delete) — screenshot history
//    and the capture toast, site styles, site apps, the price watcher, Home's sites/apps, translation packs, site dark mode;
//    the toolbar icon button (.k-ib) and a row's text pill (.kx-site-remove) take the same tones and press.
{
 const ra=(ok,what)=>{if(!ok)fails.push('row actions (§16): '+what)};
 ra(/\.km-actions\.km-still>\.km-act:is\(:hover,:focus-visible,\[data-km-done\]\):not\(:disabled\)\{grid-template-columns:var\(--m-row\) 0fr\}/.test(motion),'a row of fields keeps its actions folded (km-still)');
 ra(exported.includes('actionEl')&&/function actionEl\(/.test(motionJs),'KinanMotion.actionEl (the row action as a node) is exported');
 const ROWS={'ui/capture-toast.js':/KinanMotion\.actionEl\(/,'ui/site-styles.js':/node\('span',\{class:'km-actions'\},\[edit,remove\]\)/,
  'ui/app-site-apps.js':/KinanMotion\.actionEl\(/,'ui/app-price-watch.js':/km-actions pw-item-actions/,
  'ui/settings/08-home-cards.js':/data-home-remove-app="'\+esc\(a\.id\)\+'"',label/,'ui/settings/13-translation.js':/data-kx-tr-delete="'\+esc\(x\.lang\)\+'"',label/,
  'ui/settings/02-addons.js':/data-kx-site-dark-remove="'\+host\+'"[\s\S]{0,80}label:tr\('siteDarkRemove'\)/};
 for(const [f,re] of Object.entries(ROWS))ra(re.test(read(f)),f+' draws its row actions with KinanMotion.action');
 const OLDROW=[/capture-toast-actions k-ib-row/,/class="pw-bell/,/class="k-ib is-danger kx-site-dark-remove/,/class="kx-site-remove" data-(kx-site-remove|home-remove-app|kx-tr-delete)=/,/'k-ib' \+ \(danger \? ' is-danger'/];
 for(const f of code){const s=read(f);for(const re of OLDROW)if(re.test(s))fails.push(f+': '+re+' — a row action of its own (use KinanMotion.action, §16)')}
 const z=noComments(read('ui/zen-sheet.css'));
 ra(/body \.k-ib\.k-ib:hover:not\(:disabled\)\{background:var\(--km-hl/.test(z)&&/body \.k-ib\.k-ib:active:not\(:disabled\)\{background:var\(--km-press/.test(z),'the icon button hovers and presses on the row-action tones');
 ra(/body \.k-ib\.k-ib\.is-danger:is\(:hover,:focus-visible\):not\(:disabled\)\{background:var\(--km-danger-tint/.test(z),'a delete icon button takes the shared red tint');
 ra(/\.kx-site-remove:hover:not\(:disabled\)\{background:var\(--km-hl\)\}/.test(noComments(read('ui/experience-v2.css'))),'a row\'s text pill hovers on the row-action tone');
}

// 17 The scanner and printing (owner 2026-12-23: «the scanner's list is the system blue, its selection differs, printing does
//    not take the theme colour, it has no motion»). The PDF editor's selects are the shared menu (kinan-select.js), its
//    dialogs open like the shell's, a chosen scanned page has the pages rail's mark, the print sidebar takes KINAN's theme.
{
 const sc=(ok,what)=>{if(!ok)fails.push('scanner/print (§17): '+what)};
 const pdfHtml=read('ui/pdf-editor/index.html'),pdfCss=noComments(read('ui/pdf-editor/pdf-editor.css'));
 sc(/<script src="\.\.\/ui\/kinan-motion\.js"><\/script>\s*<script src="\.\.\/ui\/kinan-select\.js"><\/script>/.test(pdfHtml),'the PDF editor loads the shared select menu after the motion system');
 sc(/\['\/ui\/kinan-select\.js',path\.join\(ROOT,'ui','kinan-select\.js'\)\]/.test(read('electron/pdf/pdf-editor.js')),'the editor\'s origin serves the shared select menu (it 404ed)');
 sc(/\.km-select-menu\{border-radius:var\(--r-lg/.test(pdfCss),'the select list has the menus\' corner in the editor');
 sc(/@keyframes km-fade\{/.test(motion)&&/@keyframes km-dialog-in\{/.test(motion),'kinan-motion.css has the dialog open keyframes');
 sc(/\.kpdf-dialog\{[^}]*animation:km-fade var\(--t-med\)/.test(pdfCss)&&/\.kpdf-dialog>\.kpdf-dialog-card\{animation:km-dialog-in var\(--t-med\)/.test(pdfCss),'PDF editor dialogs (the scanner) open with the shared motion');
 sc(/\.kpdf-scan-page\.is-selected \.kpdf-scan-thumb\{outline:2px solid var\(--accent\);outline-offset:3px\}/.test(pdfCss)&&!/kpdf-scan-thumb\{[^}]*border-color:var\(--accent\)/.test(pdfCss),'a chosen scanned page has the pages rail\'s mark');
 sc(/\.k-ib\.is-danger:is\(:hover,:focus-visible\):not\(:disabled\)\{background:var\(--km-danger-tint\)\}/.test(pdfCss),'the PDF editor\'s delete icons take the shared red tint');
 const ppPre=read('electron/print-preview-preload.js'),pp=read('electron/print-preview.js'),main=read('electron/main.js');
 sc(/function applyLook\(look\)/.test(ppPre)&&/applyLook\(payload\.look\)/.test(ppPre)&&/'--accent':look\.accent/.test(ppPre),'the print sidebar paints KINAN\'s theme (applyLook)');
 sc(/themeLook=null\}/.test(pp)&&(pp.match(/look:session\.look\|\|null\}/g)||[]).length===2,'print-preview.js sends the theme with both states');
 sc(/themeLook:owner=>require\('\.\/shell-look\.js'\)\.shellLook\(/.test(main),'main gives the print preview the shell\'s look');
}

// 18 Destructive text buttons (owner 2026-12-23 sweep): the delete / cancel buttons that are words answer like a row's delete,
//    from one rule in kinan-motion.css §16 (red tint while pointed, solid red while pressed); their sheets paint no tone of their own.
{
 const DANGER=['#historyDeleteSelected','.kx-props-danger','.downloads-clear','.pw-mini.is-danger','.kpdf-prop-del','.kpdf-del','.kx-upd-cancel'];
 const m=noComments(motion),list=':is('+DANGER.join(',')+')';
 if(!m.includes(list+':is(:hover,:focus-visible):not(:disabled){\n  background:var(--km-danger-tint);color:var(--danger)}'))fails.push('§18: kinan-motion.css §16 tints the destructive text buttons with --km-danger-tint');
 if(!/:is\(\.kinan-main-menu,\.tab-context-menu,\.toolbar-more-menu,\.tab-overflow-menu,#kxSubmenu,\.kn-menu\) :is\(button\.selected,\[aria-checked="true"\],\[aria-current="true"\],\[aria-pressed="true"\]\):not\(\.gp-color\):is\(:hover,:active\)\{\s*background:var\(--state-selected\)!important;color:var\(--state-selected-ink\)!important\}/.test(m))fails.push('sweep: a menu\'s checked / current row keeps its state layer under the pointer (kinan-motion.css §15)');
 if(!m.includes(list+':active:not(:disabled){\n  background:var(--danger-fill,var(--danger))'))fails.push('§18: the destructive text buttons are solid red while pressed');
 for(const f of ['ui/browser-management.css','ui/editor-props.css','ui/experience-v2.css','ui/pdf-editor/pdf-editor.css','ui/update-dialog.css']){
  const s=noComments(read(f));
  for(const r of s.matchAll(/([^{}]*):(?:hover|active|focus-visible)[^{]*\{([^}]*)\}/g))if(DANGER.some(d=>r[1].includes(d))&&/background/.test(r[2]))fails.push('§18: '+f+' paints its own tone on a destructive text button ('+r[1].trim().slice(-60)+')')}
}

// 19 Press (sweep 2026-12-23): controls that answer the pointer with the shared hover tone darken to --km-press while pressed (kinan-motion.css §17).
{
 const PRESS=[".browser-management-row button", ".history-day .history-day-row", ".bm-folder-edit-btn", ".bm-tree-toggle", ".bm-dupe-tools button", ".bm-dupe-head button", ".cv-btn", ".cv-fold", ".capture-editor-mode", ".dialog-close", ".find-bar button", ".site-look-more", ".kpdf-tile", ".kpdf-card", ".kpdf-group-more", ".bookmark-folder-row button", ".bookmark-folder-form button", ".bookmark-manage-row button", ".translate-popover .translate-actions button", ".translate-popover button.translate-never", "button.site-info-row", "button.site-info-row-main", ".site-info-clear", ".sessions-actions button", ".sessions-rename button", ".cd-chip", ".clear-data-type:has(input:enabled)", ".capture-mode-row label", ".chrome-popover-heading button", ".recent-download-row"];
 if(!noComments(motion).includes(':is('+PRESS.join(',')+'):active:not(:disabled,[aria-disabled="true"],.primary,.danger,.is-danger,.selected,[aria-checked="true"],[aria-pressed="true"]){\n  background-color:var(--km-press)!important'))fails.push('§19: the press rule of kinan-motion.css §17 lists its controls');
}

// 20 Floating browser motion (owner 2026-12-23, item 8: «the shared motions on the floating browser, ONLY motion»): every
//    floating card, the bar and its tab row load electron/floating/floating-motion.css as their last sheet; that sheet sets
//    motion properties only (no colour, glass, surface, corner, size or layout: the floating sheets keep theirs, glass and no
//    theme, 2026-11-26), with the shared tokens and keyframes; main lets a card leave before it closes (floating:leave).
{
 const FM='electron/floating/floating-motion.css',fm=noComments(read(FM));
 const WINDOWS=['bar','history','downloads','bookmarks','adblock','video-skip','screenshot','site','tools','tabmenu','tabcard'];
 for(const w of WINDOWS){const html=read('electron/floating/floating-'+w+'.html'),sheets=[...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m=>m[1]);
  if(sheets.at(-1)!=='floating-motion.css')fails.push('§20: floating-'+w+'.html loads floating-motion.css as its last sheet');
  if(!sheets.includes('floating-surface.css'))fails.push('§20: floating-'+w+'.html reads the motion system through floating-surface.css')}
 const MOTION_PROPS=/^((transition|animation)(-[a-z-]+)?|scale|translate|transform-origin)$/;
 const body=fm.replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^}]*\})*\s*\}/g,'');
 for(const [,decls] of body.matchAll(/\{([^}]*)\}/g))for(const d of decls.split(';')){const prop=d.split(':')[0].trim();if(prop&&!MOTION_PROPS.test(prop))fails.push('§20: floating-motion.css sets '+prop+' (motion properties only: no colour, surface, corner, size or layout)')}
 for(const [,frames] of fm.matchAll(/@keyframes\s+[\w-]+\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g))for(const [,decls] of frames.matchAll(/\{([^}]*)\}/g))for(const d of decls.split(';')){const prop=d.split(':')[0].trim();if(prop&&!/^(opacity|scale|translate)$/.test(prop))fails.push('§20: a floating keyframe animates '+prop)}
 if(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(|color-mix|oklch|--g-|--km-(hl|press|on|pick|danger|done)|\d+ms|\d+(\.\d+)?s\b|cubic-bezier/i.test(fm))fails.push('§20: floating-motion.css names a colour, a tone or a literal duration / curve (tokens only)');
 for(const need of ['animation:km-pop-in var(--t-med) var(--ease-spring) backwards','km-win-out var(--t-fast) var(--ease-exit)','scale:var(--m-press)'])if(!fm.includes(need))fails.push('§20: floating-motion.css lost '+need);
 const surf=noComments(read('electron/floating/floating-surfaces.js')),pre=noComments(read('electron/floating/floating-preload.js'));
 if(!/send\('floating:leave'\)/.test(surf)||!/win\.on\('blur',\(\)=>leave\(entry\)\)/.test(surf)||!/function close\(kind,owner\)\{for\(const e of matching\(kind,owner\)\)leave\(e\)/.test(surf))fails.push('§20: floating-surfaces.js lets every card leave (floating:leave) before it closes');
 const leaveMs=+(/LEAVE_MS=(\d+)/.exec(surf)||[])[1];if(leaveMs!==+(/--t-fast:(\d+)ms/.exec(motion)||[])[1])fails.push('§20: LEAVE_MS equals --t-fast');
 if(!/ipcRenderer\.on\('floating:leave',\(\)=>document\.body\?\.classList\.add\('km-leave'\)\)/.test(pre))fails.push('§20: floating-preload.js marks body.km-leave');
}

assert.deepEqual(fails,[],'motion system:\n  '+fails.join('\n  '));
console.log('PASS motion system: '+tokens.length+' tokens in one file, no stray durations or curves ('+Object.keys(ALLOW).length+' allowed documents), reduced motion on both switches, focus is a tint, logical-end truncation, reserved labels, theme colours and corners, one implementation per behaviour, '+OLD.length+' old names gone.');
