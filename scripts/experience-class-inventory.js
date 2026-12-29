'use strict';
const fs=require('node:fs'),{execFileSync}=require('node:child_process');
const read=f=>fs.readFileSync(f,'utf8');
const css=read('ui/experience-v2.css').replace(/\/\*[\s\S]*?\*\//g,s=>s.replace(/[^\n]/g,' '));
const index=new Map();
for(const block of css.matchAll(/([^{}]+)\{/g)){
 const selector=block[1];
 if(selector.trim().startsWith('@'))continue;
 for(const hit of selector.matchAll(/\.([_a-zA-Z][\w-]*)/g)){
  const name=hit[1];
  if(!index.has(name))index.set(name,{css:css.slice(0,block.index+hit.index).split('\n').length});
 }
}
const files=execFileSync('git',['ls-files','ui','electron','web-preview','scripts','tests'],{encoding:'utf8'}).split(/\r?\n/).filter(f=>/\.(?:[cm]?js|html|ts)$/.test(f)&&!f.endsWith('experience-class-inventory.js'));
function mark(text,key,source){
 for(const word of text.match(/[\w-]+/g)||[]){
  const row=index.get(word);
  if(row)row[key]??=source;
 }
}
for(const file of files.sort((a,b)=>Number(!a.startsWith('ui/'))-Number(!b.startsWith('ui/')))){
 read(file).split('\n').forEach((line,n)=>{
  const source=file+':'+(n+1);
  if(/^(scripts|tests)\//.test(file)){mark(line,'test',source);return}
  if(/^\s*(?:\/\/|\*|\/\*|<!--)/.test(line))return;
  for(const m of line.matchAll(/\bclass\s*=\s*["']([^"']*)["']/g))mark(m[1],'markup',source);
  for(const m of line.matchAll(/\bclassList\.(?:toggle|add|remove|replace)\(\s*['"\x60]([\w-]+)/g))mark(m[1],'state',source);
  for(const m of line.matchAll(/\b(?:className\s*=|class\s*:)\s*['"\x60]([^'"\x60]+)/g))mark(m[1],'assign',source);
  for(const m of line.matchAll(/['"\x60]([^'"\x60]+)['"\x60]/g))mark(m[1],'string',source);
  mark(line,'other',source);
 });
}

// B-M7, 059dcd1a. Run from the repository root with Node. Add --all for TSV.
// A row identifies a class token and its first CSS line, not a reachable selector.
// Keep all hits. No single string match, missing token or test proves a rule dead.
// Electron CSSStyleSheet.replaceSync + recursive cssRules.selectorText scan
// independently found the same 651 unique names (empty symmetric difference).
// Prior changes to this sheet only, docs/audit-integrated-acceptance.md:124,138:
// 688a3861 removed widget-empty-status, home-left-rail and home-apps-panel.
// Windows Home card press and rail geometry passed. eb44aa6e removed the
// kx-privacy-actions.kx-privacy-clear combination and task-editor input/select branches. Settings
// CSSOM matched before/after in 5 sections x AR/EN x light/dark (20 cases).
// Other stylesheets and section 3 popup behavior are outside this decision.
const overrides = new Map();
function retain(names, reason, site) {
  for (const name of names.split(' ')) overrides.set(name, [reason, site]);
}
retain('is-connecting is-disconnecting is-missing', 'constructed', 'ui/app-toolbar.js:403-407');
retain('wx-stale date-line-lead kx-coupon-sources kx-coupon-source kx-kinan-vpn-card is-unloaded has-account is-pinned confirming kx-vault-account kc-side-end is-live kc-caption-hint kx-card cp-body cp-host cp-result is-best cp-was cp-actions is-hit is-down is-set', 'constructed', '');
retain('tab current site-group', 'constructed', 'ui/features/tab-tile.js:76');
retain('site-drop-after', 'constructed', 'ui/app-events.js:457');
retain('open', 'constructed', 'ui/kinan-experience.js:2123,2177');
retain('ki', 'constructed', 'ui/kinan-icons.js:249');
retain('up down', 'constructed', 'ui/app-price-watch.js:153');
retain('dark theme-midnight', 'theme', 'ui/app.js:743-744');
retain('private-mode', 'theme', 'ui/app-toolbar.js:496');
retain('kx-high-contrast', 'theme', 'ui/kinan-experience.js:3326');
retain('brand widget', 'incidental token only, theme/layout unverified', '');
retain('kx-city-input home-daily home-top-sites quick-access-tile home-right-rail home-customize-floating home-weather kx-fold-body', 'selector consumer, producer unverified', '');
retain('quickmenu chrome-popover history-row', 'excluded menu or popup surface', '');
retain('home-center-stage date-big-day date-hijri-sub hark-home-button hark-logo hark-logo-on-dark site-acc-bar kx-fold', 'QA reference only, check legacy contract before removal', '');
retain('kx-toolbar-list kx-toolbar-row kx-warp-card', 'customization or contrast states unverified', '');
retain('kx-find recent-empty vault-readonly-summary', 'form, empty or vault state unverified', '');
retain('kinan-icon', 'icon fallback unverified, ki is a separate class', '');
const counts = new Map();
const verbose = process.argv.includes('--all');
if (verbose) console.log('name\tcssLine\tkeepReason\tfirstEvidence\tfirstTest');
for (const [name, row] of index) {
  let [reason, site] = overrides.get(name) || [];
  if (name.startsWith('tab-group-') && !row.other) {
    reason = 'generated palette';
    site = 'ui/features/tab-context-menu.js:5,51 ui/features/tab-tile.js:58,66';
  } else if (name.startsWith('file-badge-') && !row.other) {
    reason = 'generated file kind';
    site = 'ui/app.js:53-57';
  } else if (name.startsWith('kc-hint-') && !row.other) {
    reason = 'generated event kind';
    site = 'ui/app-league.js:71,76';
  } else if (name.startsWith('kc-crest-') && !row.other) {
    reason = 'generated crest size';
    site = 'ui/app-league.js:36,101,107 ui/app-league-customize.js:22 ui/app-league-drawer.js:11';
  }
  const key = ['state','markup','assign','string','other'].find(k => row[k]);
  reason ||= ['state','markup','assign'].includes(key) ? key : 'unclassified';
  site ||= name === 'brand' || name === 'widget' ? '-' : row[key] || '-';
  counts.set(reason, (counts.get(reason) || 0) + 1);
  if (verbose) console.log([name,row.css,reason,site,row.test || '-'].join('\t'));
}
console.error('experience-v2.css unique classes', index.size, Object.fromEntries(counts));
if (counts.has('unclassified')) process.exitCode = 1;
