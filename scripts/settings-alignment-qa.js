'use strict';
// Settings alignment and units (Sami, batch 4): everything under a switch starts on the same inset line as its rows
// (buttons kept their page margins, forms, notes, lists and sub-headings move in with the rows), read-only figures are
// ordinary rows, and no number in Arabic carries a Latin unit («4 s», «MB», «px»): units come from i18n.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const kx=read('ui/kinan-experience.js'),css=read('ui/experience-v2.css'),theme=read('ui/theme-system.css');
const {translations}=require('../ui/i18n.js');
assert(css.includes(':is(#settingsView,.kx-customizer) .kx-dependents-inner>.kx-action{margin:10px 16px;margin-inline-start:var(--dep-indent)}'),'a button under a switch keeps its margins on the inset line');
assert(css.includes('.kx-stat,.kx-note,.kx-tr-chosen,.kx-vpn-row){padding-inline-start:var(--dep-indent)}')&&css.includes('.kx-dependents-inner>.kx-sub{margin-inline-start:var(--dep-indent)}'));
// Item 5 (structure only for now): one indent knob, and the wrapper draws no box of its own so card edges close.
assert(css.includes('.kx-dependents{--dep-indent:30px}')&&css.includes('.kx-dependents>.kx-dependents-inner{background:none;border:0;border-radius:0;box-shadow:none;margin:0}'));
assert(/\.kx-sub\{margin:12px 16px 6px;/.test(css)&&css.includes('.shortcut-fixed-title{margin:20px 16px 6px;')&&css.includes('padding:8px 16px}'),'headings and fixed shortcuts start where the rows start');
assert(!/margin-left|margin-right|padding-left|padding-right/.test(css.slice(css.indexOf('/* Settings under a switch (dependents())'),css.indexOf('.kx-stat strong'))),'logical properties only, so Arabic and English mirror');
assert(!/margin-left|margin-right|padding-left|padding-right|[^-]left:|[^-]right:/.test(css.slice(css.indexOf('/* Settings under a switch (dependents())'),css.indexOf('/* A read-only figure row'))),'the hierarchy mirrors too');
assert(theme.includes('.kx-group .kx-toggle:not(.kx-internal-addon>.kx-toggle){border-radius:0}'),'edge-to-edge switch rows keep a straight top line');
assert(kx.includes("'<div class=\"kx-stat\"><span>'+tr('videoSkipSavedSegments')+'</span>")&&!kx.includes("tr('videoSkipSavedSegments')+': "),'statistics are rows, not tiny VPN status lines');
assert(kx.includes("const unit=(key,n)=>esc(t(key).replace(/\\{[^{}]+\\}/,String(n)));"));
assert(!/\+' s<|\+' s'|\+' MB'|'px'\)|\?'px':/.test(kx),'no Latin unit glued to a number in the settings');
assert(kx.includes("(n===2?tr('videoSkipSeconds2'):unit('videoSkipSecondsN',n))"),'the duration select speaks the interface language');
assert(kx.includes("'<h4 class=\"kx-sub\">'+tr('videoSkipNotifySection')+'</h4>'"),'the notifications heading no longer repeats its first switch');
for(const key of ['unitSeconds','unitMB','unitPx','videoSkipSecondsN','videoSkipSeconds2','videoSkipNotifySection']){
 assert(translations.ar[key]&&translations.en[key],key);assert(!/[A-Za-z]/.test(translations.ar[key].replace(/\{[A-Za-z]\w*\}/g,'')),'no Latin letters in Arabic: '+key);
}
assert.equal(translations.ar.videoSkipSecondsN,'{count} ثوانٍ');assert.equal(translations.en.unitMB,'{count} MB');
console.log('PASS settings alignment: one inset line under a switch, figures as rows, units in the interface language.');
