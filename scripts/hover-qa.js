'use strict';
// Every clickable in the shell answers the pointer with one color: a tint of the theme color (--hover-bg).
// A hover rule that falls back to a neutral surface or a grey wash would bring back the near-invisible hover.
// Home keeps its own look over the wallpaper, and danger, solid accent and window-close buttons keep theirs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert');
const root=path.join(__dirname,'..'),ui=path.join(root,'ui');
const theme=fs.readFileSync(path.join(ui,'theme-system.css'),'utf8');
assert(/body\{[^}]*--hover-bg:color-mix\(in oklab,var\(--accent\) 14%,transparent\)/.test(theme),'Light hover must be a 14% tint of the theme color');
assert(/body:is\(\.dark,\.theme-midnight,\.private-mode\)\{[^}]*--hover-bg:color-mix\(in oklab,var\(--accent\) 24%,transparent\)/.test(theme),'Dark hover must be a 24% tint of the theme color');
// Design v2 (spec §3): one state layer everywhere, light and dark.
const d2=fs.readFileSync(path.join(ui,'design-v2.css'),'utf8');
assert(/--state-hover:color-mix\(in oklch,var\(--text\) 7%,transparent\)/.test(d2)&&/body:not\(\.kx-high-contrast\)\{[^}]*--hover-bg:var\(--state-hover\)/.test(d2),'Every hover must be the design-v2 state layer');
const neutral=/background(?:-color)?:(var\(--surface(?:-2|-3)?\)|var\(--tint\)|var\(--input\)|color-mix\(in srgb,var\(--(?:text|chrome-2|surface-3)\) \d+%,transparent\))(?=[;!]|$)/;
const exempt=/home|quick-access|hark|scrollbar|task-|tasks-/;
const bad=[];
for(const file of fs.readdirSync(ui).filter(f=>f.endsWith('.css')&&!['hark-card.css'].includes(f))){
 const css=fs.readFileSync(path.join(ui,file),'utf8');
 for(const m of css.matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g)){
  const selector=m[1].split('*/').pop().trim();
  if(!exempt.test(selector)&&neutral.test(m[2]))bad.push(file+': '+selector);
 }
}
const caption=fs.readFileSync(path.join(ui,'tab-anatomy.css'),'utf8');
assert(/--caption-action-hover:[^;]*var\(--accent\)/.test(d2)&&/:is\(#windowMaximize,#windowMinimize\):hover\s*\{[^}]*background:var\(--caption-action-hover\)/.test(caption),'Non-destructive caption hover keeps a visible tint of the active theme');
assert.deepEqual(bad,[],'Hover rules must use --hover-bg, not a neutral surface:\n'+bad.join('\n'));
assert(theme.includes('button.selected:hover{background:var(--hover-selected-bg)}')||theme.includes(').selected:hover{background:var(--hover-selected-bg)}'),'A selected item under the pointer must deepen its tint');
// A dropdown's field is drawn in the theme; its list is the browser's one menu (ui/kinan-select.js, kinan-motion.css §14).
assert(theme.includes('body select{appearance:base-select;')&&fs.readFileSync(path.join(ui,'kinan-motion.css'),'utf8').includes('html.km-select ::picker(select){display:none}')&&fs.existsSync(path.join(ui,'kinan-select.js')),'Shell dropdowns must be drawn in the theme, not by the OS');
const motionCss=fs.readFileSync(path.join(ui,'kinan-motion.css'),'utf8');
assert(motionCss.includes('.km-select-row+.km-select-row{margin-top:4px}'),'Dropdown options must keep a gap between rows');
// the pointed option is the shared highlight pill, whose colour is the theme-color hover (--km-hl reads --hover-bg)
assert(/--km-hl:var\(--hover-bg/.test(motionCss)&&fs.readFileSync(path.join(ui,'kinan-select.js'),'utf8').includes('data-km-hl-list'),'Dropdown options must use the theme-color hover');
assert(/#customizeModal \.kx-customizer nav\{[^}]*gap:4px/.test(theme),'Appearance window list must keep a gap between items');
console.log('OK hover: every shell hover rule uses the theme-color tint; dropdowns are themed and spaced.');
