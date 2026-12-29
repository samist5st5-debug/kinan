'use strict';
// Static contract of ui/design-v2.css (docs/design-v2-spec.md §1, §3, §5). Node only, no rendering.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ui=path.join(__dirname,'..','ui');
const read=f=>fs.readFileSync(path.join(ui,f),'utf8').replace(/\r\n/g,'\n');
const strip=s=>s.replace(/\/\*[\s\S]*?\*\//g,'');
const css=strip(read('design-v2.css'));

// Colours: no hex at all; rgb() only for the white/black of a rim, sheen or shadow, plus the bars' ink (17 24 39) and the bare white of a focused field.
assert(!/#[0-9a-f]{3,8}\b/i.test(css.replace(/#(?:dialogRoot|confirmRoot|customizeModal|kxSubmenu|verticalTabs|quickSidebar|tabs)\b/g,'')),'design-v2.css: no hex colours');
for(const m of css.matchAll(/rgba?\(([^)]*)\)/g))assert(/^\s*(255 255 255|0 0 0|17 24 39)\s*\/\s*[\d.]+\s*$/.test(m[1])||/^\s*255 255 255\s*$/.test(m[1]),'design-v2.css: only white/black rgb() allowed, got rgb('+m[1]+')');

// Tokens.
const tok=n=>new RegExp('(?:^|[;{\\s])'+n+':').test(css);
for(const n of ['--r-xs','--r-sm','--r-md','--r-lg','--r-xl','--flow-r','--elev-1','--elev-2','--elev-3',
 '--state-hover','--state-press','--state-selected','--state-selected-ink','--menu-min','--menu-max','--menu-item-h','--pop-s','--pop-m','--dlg-s','--dlg-m','--dlg-l',
 '--pop-surface'])assert(tok(n),'token defined: '+n);
assert(/--state-hover:color-mix\(in oklch,var\(--text\) 7%,transparent\)/.test(css)&&/--state-press:color-mix\(in oklch,var\(--text\) 11%,transparent\)/.test(css),'state layers are 7% / 11% of the text');
for(const [n,v] of [['--menu-min','220px'],['--menu-max','320px'],['--menu-item-h','34px'],['--pop-s','300px'],['--pop-m','360px'],['--dlg-s','420px'],['--dlg-m','560px'],['--dlg-l','760px']])
 assert(css.includes(n+':'+v),'exact size '+n+' = '+v);
assert(/body\[data-look-radius="sharp"\]\{--r-k:\.5\}/.test(css)&&/body\[data-look-radius="round"\]\{--r-k:1\.35\}/.test(css),'shape scale follows look.radius');
assert(css.includes('--pop-surface:var(--surface)'),'popovers use the solid surface');
// Medium is 500, or 600 for fonts without a 500 face (owner 2026-12-12, scripts/font-weight-medium-qa.js).
assert(/body\[data-font-weight="medium"\]\{--k-fw-medium:500;font-weight:var\(--k-fw-medium\)\}/.test(css),'medium weight is 500');

// Motion tokens moved to the motion system (ui/kinan-motion.css, 2026-12-20): defined there once, zeroed there by
// kx-reduced-motion and prefers-reduced-motion, and never here (scripts/motion-system-qa.js checks the whole set).
{const motion=fs.readFileSync(path.join(ui,'kinan-motion.css'),'utf8');
 for(const n of ['--ease-settle','--ease-spring','--t-fast','--t-med','--t-slow'])assert(new RegExp('(?:^|[;{\\s])'+n+':').test(motion)&&!tok(n),'motion token '+n+' lives in kinan-motion.css only');
 assert(/body\.kx-reduced-motion\{--t-instant:0ms;--t-fast:0ms;--t-quick:0ms;--t-med:0ms;--t-slow:0ms/.test(motion),'kx-reduced-motion zeroes motion');
 assert(/@media \(prefers-reduced-motion:reduce\)\{body\{--t-instant:0ms;--t-fast:0ms;--t-quick:0ms;--t-med:0ms;--t-slow:0ms/.test(motion),'prefers-reduced-motion zeroes motion');}

// Load order: design-v2, design-tabs, design-settings are the last three stylesheets.
const links=[...read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]);
const glass=['tokens','base','chrome','tabs','content','popovers','panels','home','settings'].map(name=>'glass/glass-'+name+'.css');
assert.deepEqual(links.slice(-15),['design-v2.css','design-tabs.css','design-settings.css','zen-sheet.css','tab-anatomy.css','dialogs-v3.css',...glass],'base design order is unchanged and the glass layer loads last, in its exact order');
for(const file of glass)assert(fs.existsSync(path.join(ui,file)),'missing glass stylesheet: '+file);

assert(/--bar-filter:none;--mat-filter:none/.test(css),'both materials are off: no surface blurs');
for(const f of ['design-tabs.css','design-settings.css'])if(fs.existsSync(path.join(ui,f)))assert(!/blur\(/.test(strip(read(f))),f+': blur only through the design-v2 tokens');
assert.equal((strip(css).match(/blur\(/g)||[]).length,0,'design-v2.css: no blur left');
const shell=/\.browser-chrome|\.navigation|\.tabstrip|#verticalTabs|#quickSidebar|\.bookmark-bar|menu|popover|bubble|\.modal|\.shade|suggest|snap-layouts|tab-preview|k-hint-tip/;
const allowedSurfaces=/^(#browserChrome::before|aside#quickSidebar|#verticalTabs\.tabstrip|header \.window-controls|#settingsView \.kx-settings-layout::before|#bookmarkExplorerView::before|#bookmarkExplorerView \.bm-editor|:is\(#dialogRoot,#confirmRoot\) \.modal|#customizeModal \.modal|:is\(\.kinan-main-menu[\s\S]*\.tab-preview(,\.km-select-menu,\.kx-font-panel,\.cv-menu,\.capture-editor-shape-menu,\.media-clip-editor)?\))$/;
const bad=[];
for(const f of fs.readdirSync(ui).filter(f=>f.endsWith('.css'))){
 const src=strip(read(f));
 for(const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
  const sel=m[1].trim();
  if(/backdrop-filter:[^;}]*blur\(/.test(m[2])&&shell.test(sel)&&!/home|\.hb-|kc-|league/.test(sel))bad.push(f+': literal blur on a shell surface: '+sel.slice(0,90));
  if(/backdrop-filter:var\(--(bar|mat)-filter/.test(m[2]))for(const one of sel.split(/,(?![^(]*\))/).map(s=>s.trim()))
   if(!allowedSurfaces.test(one))bad.push(f+': material blur on a surface outside the allowed list: '+one.slice(0,90));
 }
}
assert.deepEqual(bad,[],'shell blur:\n'+bad.join('\n'));
console.log('PASS design v2: tokens, exact sizes, state layers, solid popovers, reduced motion, load order.');
