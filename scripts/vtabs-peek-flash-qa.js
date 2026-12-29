'use strict';
// Node check (npm run check): the flash when the vertical tab rail expands (vtabsPeek) stays fixed. Opening the icon
// rail must not flash the window background black or white: the page steps aside once to the open width and keeps it
// while the rail glides, the strip it leaves is painted under the page before anything moves, and the shell is never
// raised for it. The live behaviour runs in scripts/vtabs-peek-push-runtime.js (npm run check:vtabs-peek-push).
// This file only locks the rules in the source; it does not change the tab system.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const toolbar=require('./ui-source.js').partSource('app-toolbar.js');
const app=fs.readFileSync(path.join(root,'ui','app.js'),'utf8');
const sheet=fs.readFileSync(path.join(root,'ui','zen-sheet.css'),'utf8');
const layout=fs.readFileSync(path.join(root,'electron','view-layout.js'),'utf8');

// The body of one top-level function: from its declaration to the next top-level function.
const fn=(src,name)=>{
 const i=src.indexOf(name);assert.notEqual(i,-1,name+' not found');
 const j=src.indexOf('\nfunction ',i+name.length);return src.slice(i,j===-1?undefined:j);
};

// 1. The page's width while the rail glides is one number, fixed for the whole glide: the open width when opening,
//    the previous width when folding. It is read from the glide's run, never from the rail's width mid-glide.
assert.match(toolbar,/function vtabsPeekPageWidth\(\)\{const run=vtabsPeekRun;return run&&run\.pageW>0\?Math\.round\(run\.pageW\):0\}/);
assert.match(toolbar,/const run=vtabsPeekRun=\{open,rowsW,raf:0,pageW:open\|\|!prev\?rowsW:prev\.pageW\}/,'the page keeps the open width until folded');

// 2. sendBounds never lets the page follow the rail's per-frame width: the rail's live width is clamped to the
//    glide's fixed width, so the page bounds change once as the rail opens and once as it has folded.
assert.match(toolbar,/const railWidth=railNow\?Math\.max\(railNow,vtabsPeekPageWidth\(\),vtabsMorphPageWidth\(\)\):0;/);

// 3. Opening goes through the two-frame prep: the strip is painted before the swap, so no frame shows the window
//    background where the page will step aside.
assert.match(toolbar,/if\(on\)\{vtabsPeekPrep\(\);return\}/,'setVtabsPeek(true) must prepare before it opens');
const prep=fn(toolbar,'function vtabsPeekPrep(){');
assert.match(prep,/b\.classList\.add\('kx-vtabs-peek-prep'\)/);
assert.match(prep,/vtabsPrepRaf=requestAnimationFrame\(\(\)=>\{vtabsPrepRaf=requestAnimationFrame\(\(\)=>\{/,'two frames of prep before the swap');
assert.match(prep,/vtabsPeekSwap\(true\);vtabsPeekGlide\(true\)/);

// 4. The swap never raises the shell (that reordered the window's native views and flashed heavy dark pages black).
const swap=fn(toolbar,'function vtabsPeekSwap(on){');
assert.doesNotMatch(swap,/uiOverlay\(/,'vtabsPeekSwap must not raise the shell');
assert.doesNotMatch(swap,/restack\(/,'vtabsPeekSwap must not reorder the views');
assert.match(swap,/sendBounds\(\); \/\/ the shell is never raised for the open list: it pushes the page/);

// 5. The open rail is not an overlay in app.js either: it is not listed in hasOpenOverlay or passiveOverlayOnly, so
//    opening it never raises the shell from the overlay side.
for(const name of ['function hasOpenOverlay(){','function passiveOverlayOnly(){']){
 const body=fn(app,name);assert.doesNotMatch(body,/kx-vtabs-peek/,name+' must not list the open rail');
}

// 6. The strip beside the gliding rail is painted in the rail's layers (zen-sheet.css 6): it covers exactly the width
//    the page leaves, and while preparing it is 400px wider than the page's step, so the hole is filled in advance.
assert.match(sheet,/body:is\(\.kx-vtabs-peek-glide,\.kx-vtabs-peek-prep\)::after,html\.kx-shell-under\.site-live body\.kx-vtabs-morph::after\{content:"";position:fixed;z-index:-1;top:0;bottom:0;width:var\(--vtabs-page-w,0px\);pointer-events:none;/);
assert.match(sheet,/body\.kx-vtabs-peek-prep::after,html\.kx-shell-under\.site-live body\.kx-vtabs-morph-in::after\{width:calc\(var\(--vtabs-page-w,0px\) \+ 400px\)\}/);

// 7. The page layout never special-cases the peek: no view is raised, reordered or resized for it in view-layout.js.
assert.doesNotMatch(layout,/kx-vtabs-peek/,'view-layout must not know the peek');

console.log('vtabs-peek-flash-qa: ok');
