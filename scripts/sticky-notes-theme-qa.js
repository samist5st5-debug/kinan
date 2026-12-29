'use strict';
// Sticky notes and the theme (owner, 2026-12-04, audit S5): each note keeps the paper colour the person picked; the
// frame (edge, shadow), bar tint, ink and controls come from theme tokens; a dark theme dims the paper 12% toward
// --page. Literal colours left: the paper fallback (#FFF1A6, the default yellow), the note's × (kept as is), the check
// mark inside its SVG and the settings swatch tick (both sit on the picked colour). Node only; the measured contrast
// is scripts/sticky-notes-theme-runtime.js (npm run check:sticky-notes-theme).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const css=fs.readFileSync(path.join(__dirname,'..','ui','sticky-notes.css'),'utf8').replace(/\r\n/g,'\n').replace(/\/\*[\s\S]*?\*\//g,'');
const stray=[];
for(const [,sel,body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))for(const decl of body.split(';')){
 const d=decl.replace(/url\("data:[^"]*"\)/g,'url()').trim();
 for(const lit of d.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)||[]){
  if(/^#fff1a6$/i.test(lit)&&/var\(--(kn-c|d),#FFF1A6\)/i.test(d))continue; // the default paper / swatch
  if(/\.kn-x\b/.test(sel))continue; // the note's × keeps its own ink (owner: close buttons as is)
  if(/\.kn-sw\b/.test(sel)&&/^color:/.test(d))continue; // the tick on a settings swatch sits on the picked colour
  stray.push(sel.trim().slice(0,50)+' { '+d.slice(0,70)+' }');
 }
}
assert.deepEqual(stray,[],'sticky-notes.css colours outside the theme tokens:\n'+stray.join('\n'));
assert(/\.kn-note\{--kn-paper:var\(--kn-c,#FFF1A6\);[^}]*background:var\(--kn-paper\)/.test(css),'the paper is the note\'s own colour');
assert(/body:is\(\.dark,\.theme-midnight,\.private-mode\) \.kn-note\{--kn-paper:color-mix\(in oklch,var\(--kn-c,#FFF1A6\) 88%,var\(--page\)\)\}/.test(css),'dark themes dim the paper 12% toward --page');
assert(/\.kn-layer\{[^}]*--kn-ink:var\(--text\)/.test(css)&&/body:is\(\.dark,\.theme-midnight,\.private-mode\) \.kn-layer\{--kn-ink:var\(--page\)/.test(css),'ink: the theme text on light paper, the dark page colour in dark themes');
assert(/\.kn-note\{[^}]*box-shadow:[^}]*var\(--elev-2\)/.test(css)&&/\.kn-dragging\{[^}]*var\(--elev-3\)/.test(css),'the shadow is the theme elevation');
assert(!/\.kn-note[^{]*\{[^}]*background:var\(--(surface|accent)/.test(css),'notes are never recoloured by the theme');
console.log('PASS sticky notes theme: own paper colour kept, frame/bar/ink/controls from theme tokens, dark paper dimmed 12%');
