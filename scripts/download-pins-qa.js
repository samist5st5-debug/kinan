'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const css=name=>fs.readFileSync(require('node:path').join(__dirname,'../ui',name+'.css'),'utf8');
const row=css('experience-v2').match(/\.recent-file-name\{display:block;([^}]+)/)[1];
const pins=css('zen-sheet').match(/\.tabstrip:not\(#verticalTabs\) \.tabs-pins:not\(#_\)\{([^}]+)/)[1];
const downloads=fs.readFileSync(require('node:path').join(__dirname,'../ui/features/downloads-ui.js'),'utf8');
assert.deepEqual([row.includes('user-select:none'),downloads.includes("addEventListener('selectstart'")&&downloads.includes("closest?.('[data-drag-download]')")&&downloads.includes('event.preventDefault()'),pins.includes('padding:3px 4px')],[true,true,true]);
// The title is a button for opening/dragging the file, but it must not pick up a second shaded rectangle.
const styles=css('design-v2');
for(const state of ['hover','active']){
 const rule=styles.split(/\r?\n/).find((line,i,lines)=>lines[i-1]?.includes('.downloads-popover,.kx-translate-hint)')&&line.includes(':'+state+'{background:var(--state-'));
 assert.ok(rule, 'generic popover states retain feedback for buttons: '+state);
 assert.match(rule, /:not\([^)]*\.recent-file-name[^)]*\)/, 'generic popover states must exclude filename from '+state);
}
