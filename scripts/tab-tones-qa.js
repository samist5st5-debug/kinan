'use strict';
// Three tab tones (owner approval 2026-12-04, from sample tiles3.css): pinned 18%, normal 10%, sleeping 4% of the theme's
// ink (--text) over the bar, horizontal strip and vertical rail alike; the open tab keeps its white tile with the
// gradient rim. Theme variables only. The rejected pins-side sample (transparent pinned tabs) is not used. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const css=fs.readFileSync(path.join(__dirname,'..','ui','zen-sheet.css'),'utf8').replace(/\r\n/g,'\n').replace(/\/\*[\s\S]*?\*\//g,'');
const tone=name=>(css.match(new RegExp('--tile-'+name+':color-mix\\(in oklch,var\\(--text\\) (\\d+)%,transparent\\)'))||[])[1];
assert.equal(tone('pinned'),'18','--tile-pinned is 18% of --text');
assert.equal(tone('awake'),'10','--tile-awake is 10% of --text');
assert.equal(tone('asleep'),'4','--tile-asleep is 4% of --text');
const rule=sel=>{const i=css.lastIndexOf(sel);return i<0?'':css.slice(i,css.indexOf('}',i)+1)};
const awake=rule('body .tabstrip #tabs .tab:not(.current):not(.split-tab){');
const asleep=rule('body .tabstrip #tabs .tab.is-sleeping:not(.current):not(.split-tab):not(.pinned){');
const pinned=rule('body .tabstrip #tabs .tab.pinned:not(.current):not(.split-tab){');
assert(/background:var\(--tile-awake\)!important/.test(awake),'a background tab (strip and rail) uses --tile-awake');
assert(/background:var\(--tile-asleep\)!important/.test(asleep),'a sleeping tab uses --tile-asleep (a pinned one stays pinned)');
assert(/background:var\(--tile-awake\)!important/.test(pinned),'a pinned tab is the same tile as any other (owner 2026-12-09): --tile-awake, only its container differs');
// They come after the one tile model rule, so they are what shows.
const model=css.lastIndexOf('body .tabstrip #tabs .tab,body #verticalTabs #tabs .tab,body #kinanCanvas .cv-boards .cv-board{box-sizing');
assert(model>=0&&css.lastIndexOf('body .tabstrip #tabs .tab:not(.current):not(.split-tab){')>model,'the tones follow the tile model rule');
assert(!/#[0-9a-f]{3,8}\b/i.test(awake+asleep+pinned),'theme variables only');
// The open tab is untouched: white tile with the gradient rim.
assert(/\.tab\.current:not\(\.split-tab\)[^{]*\{background:linear-gradient\(var\(--tile-on\),var\(--tile-on\)\) padding-box/.test(css),'the open tab keeps its tile and rim');
// No later rule dims the background tabs again (the old 6% «step back» face).
assert(!/#tabs \.tab:not\(\.current\):not\(\.split-tab\):not\(:hover\)[^{]*\{background/.test(css),'the 6% step-back face is gone for tabs');
assert(!/--pins-side|tabs-pins \.tab\{background:transparent/.test(css),'pins-side sample not used');
console.log('tab-tones-qa: pinned 18%, normal 10%, sleeping 4% (strip and rail), open tab unchanged');
