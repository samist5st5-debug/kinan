'use strict';
const {appSource}=require('./ui-source.js');
// Site notes: site vs page keys, saving/removing, damaged data, limits, export, and the wiring.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const N=require('../electron/site-notes.js');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');

assert.equal(N.keyFor('https://www.Example.com/a?b=1#x','site'),'site:example.com');
assert.equal(N.keyFor('https://www.Example.com/a?b=1#x','page'),'page:example.com/a?b=1','page ignores scheme, www and #fragment');
assert.equal(N.keyFor('http://example.com/a?b=1','page'),N.keyFor('https://www.example.com/a?b=1','page'));
assert.equal(N.keyFor('kinan://home','site'),'');assert.equal(N.keyFor('javascript:x','page'),'');

let notes=N.setNote({},'https://example.com/a','site','  site note\r\n',{title:'A',now:5});
assert.deepEqual(Object.keys(notes),['site:example.com']);
assert.equal(notes['site:example.com'].text,'  site note\n');
notes=N.setNote(notes,'https://example.com/a#top','page','page note',{now:9});
const forA=N.notesFor(notes,'https://www.example.com/a');
assert.equal(forA.site.text,'  site note\n');assert.equal(forA.page.text,'page note');assert.equal(forA.site_name,'example.com');
assert.equal(N.notesFor(notes,'https://example.com/other').page,null,'page notes stay on their page');
assert(N.notesFor(notes,'https://example.com/other').site,'site notes cover every page');
assert(N.hasNote(notes,'https://example.com/zzz')&&!N.hasNote(notes,'https://other.org/'));
assert.equal(N.setNote(notes,'kinan://home','site','x'),null,'internal pages hold no notes');
const cleared=N.setNote(notes,'https://example.com/','site','   ');
assert(!cleared['site:example.com']&&cleared['page:example.com/a'],'empty text removes only that note');
assert.equal(N.setNote({},'https://e.com/','site','x'.repeat(9000))['site:e.com'].text.length,N.MAX_TEXT);
assert.equal(N.setNote({},'https://e.com/','site','a\u0000b\u0007c')['site:e.com'].text,'abc','control characters dropped');
assert.deepEqual(Object.keys(N.removeNote(notes,'page:example.com/a')),['site:example.com']);
assert.equal(N.removeNote(notes,'site:nope'),null);

// Damaged data and limits
assert.deepEqual(N.normalizeNotes(null),{});assert.deepEqual(N.normalizeNotes([1,2]),{});
assert.deepEqual(Object.keys(N.normalizeNotes({'site:a.com':{text:'ok'},'bad:x':{text:'no'},'site:b.com':{text:'  '},'site:c.com':null})),['site:a.com']);
const many={};for(let i=0;i<N.MAX_NOTES;i++)many['site:s'+i+'.com']={text:'n'};
assert.equal(N.setNote(many,'https://new.com/','site','x'),null,'full store refuses new notes');
assert(N.setNote(many,'https://s1.com/','site','edited'),'existing notes can still be edited');

// List, search, export
const list=N.listNotes(notes,'');assert.deepEqual(list.map(n=>n.key),['page:example.com/a','site:example.com'],'newest first');
assert.deepEqual(N.listNotes(notes,'PAGE').map(n=>n.scope),['page']);
assert.deepEqual(N.listNotes(notes,'example.com').length,2);
const md=N.toMarkdown(list,{heading:'Notes',siteLabel:'Site',pageLabel:'Page'});
assert(md.startsWith('# Notes\n')&&md.includes('## Page: example.com/a')&&md.includes('## Site: example.com')&&md.includes('page note'));

const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),app=appSource(),html=read('ui/index.html');
for(const name of ['note-get','note-set','notes-list','note-delete','notes-export']){assert(main.includes("handle('"+name+"'"));assert(preload.includes("'"+name+"'"))}
assert(main.includes("hasNote:!p.private&&!!store.siteNotes&&NOTES.hasNote(store.siteNotes,t.reader?.url||t.url)"),'tab state carries the dot; reader pages use their article');
assert(main.includes("changed=!key||!!target.siteNotes?.[key]!==!!next[key];"),'typing does not broadcast state');
assert(main.includes("if(p.private||!target||!safeWebURL(target.url)||!['site','page'].includes(scope)||typeof text!=='string')return false;"),'private windows never save');
assert(html.includes('id="siteNoteButton"')&&html.includes('id="notePopover"'));
assert(/function hasOpenOverlay\(\)\{[\s\S]{0,600}'notePopover'/.test(app),'note panel raises the shell');
assert(app.includes("closeNotePanel(){\n notePanelGeneration++;\n const panel=$('notePopover');if(!panel||panel.hidden)return;\n void flushNote();"),'closing the panel saves what was typed');
console.log('OK site notes: site/page scope, autosave, removal, damaged data, limits, search, Markdown export, private windows.');
