'use strict';
// Main menu text size (owner asked for larger text): items 13px, shortcuts 11px, zoom row 13 / 12px; the
// menu still scrolls on short screens. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const css=fs.readFileSync(path.join(__dirname,'..','ui/experience-v2.css'),'utf8');
assert(/\.kx-menu-section button\{[^}]*font-size:13px/.test(css)&&css.includes('.kx-menu-section button{min-height:var(--menu-h)}')&&css.includes('body{--row-h:48px;--menu-h:36px;'),'menu items: 13px text, 36px rows (31px when compact)');
assert(css.includes('.kx-menu-section kbd{font:11px "Segoe UI",sans-serif;'),'shortcuts');
assert(css.includes('.kx-zoom span{font-size:13px}')&&css.includes('.kx-zoom output{text-align:center;font-size:12px}'),'zoom row');
// 300px since 2026-11-13: sami asked for a menu that shows whole; text stays 13px.
// 0.9.135: the menu hangs from the measured chrome height instead of a hardcoded 78px top, and still scrolls.
assert(/width:300px;max-height:calc\(100vh - var\(--chrome-popover-top,99px\) - 8px\);overflow:auto/.test(css),'scrolls on short screens, under the measured chrome');
// sami (0.9.164): the same gap under the toolbar icons as every popover (ui/app-toolbar.js chromePopoverTop).
assert(css.includes('top:var(--chrome-popover-top,99px)!important'),'the menu opens under the toolbar row, never over it');
console.log('OK main menu: larger text, still scrolls on short screens.');
