'use strict';
// «محرر كنان» / "KINAN Editor" (owner 2026-12-11): the editor of PDF files and pictures carries KINAN's name everywhere
// the user reads it (settings, toolbar, viewer button, tab title, start page, command bar), with the subtitle
// «تحرير ملفات بي دي إف والصور» / "Edit PDF files and images". Internal ids (pdfEditor, kinan-pdf://) stay as they were.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const T=require('../ui/i18n.js').translations;
const tr=(l,k)=>{const v=(T&&T[l]||{})[k];assert(typeof v==='string',`missing ${l}.${k}`);return v};
assert.equal(tr('ar','pdfEditorTitle'),'محرر كنان');assert.equal(tr('en','pdfEditorTitle'),'KINAN Editor');
assert.equal(tr('ar','kxSub_pdfEditorTitle'),'تحرير ملفات بي دي إف والصور');assert.equal(tr('en','kxSub_pdfEditorTitle'),'Edit PDF files and images');
for(const k of ['pdfEditorEnabled','pdfEditorIcon','pdfEditorViewerButton','pdfEditorShortcut','pdfOpenInEditor','editorOpenPdfMode']){
 assert(tr('ar',k).includes('محرر كنان'),`ar.${k} names «محرر كنان»: ${tr('ar',k)}`);
 assert(tr('en',k).includes('KINAN Editor'),`en.${k} names "KINAN Editor": ${tr('en',k)}`);
 assert(!/[A-Za-z]/.test(tr('ar',k)),`no Latin in ar.${k}`)}
for(const k of ['pdfEditorTitle','kxSub_pdfEditorTitle'])assert(!/[A-Za-z]/.test(tr('ar',k)));
const html=read('ui/index.html');
assert(!/محرّر بي دي إف/.test(html),'ui/index.html: no «محرّر بي دي إف» fallback title');
assert(/id="pdfEditorToolbar"[^>]*title="محرر كنان"[^>]*aria-label="محرر كنان"/.test(html),'toolbar button fallback title «محرر كنان»');
assert(/id="pdfOpenEditor"[^>]*title="افتح في محرر كنان"/.test(html),'viewer button fallback title «افتح في محرر كنان»');
const ed=read('ui/pdf-editor/pdf-editor.js'),sv=ed.slice(ed.indexOf('function startView('),ed.indexOf('function startView(')+900);
assert(/h\('h1',\{text:t\('pdfEditorTitle'\)\}\)/.test(sv),'start page heading is the editor name');
assert(/text:t\('kxSub_pdfEditorTitle'\)/.test(sv),'start page line under the name is the subtitle');
assert(/nativeText\('pdfEditorTitle'\)/.test(read('electron/pdf/pdf-editor.js')),'tab title from pdfEditorTitle');
const cmd=read('ui/command-actions.js');
assert(/pdfEditor:\[[^\]]*'محرر كنان'[^\]]*'kinan editor'[^\]]*\]/.test(cmd),'command bar aliases «محرر كنان» and "kinan editor"');
assert(/pdfEditor:\[[^\]]*'محرر بي دي اف'[^\]]*'pdf editor'/.test(cmd),'old PDF aliases kept');
assert(/محرر كنان/.test(read('docs/project/pdf-editor.md').split('\n')[0]),'docs/project/pdf-editor.md title');
const pm=read('PROJECT.md');assert(/محرر كنان/.test(pm),'PROJECT.md names «محرر كنان»');
console.log('PASS kinan-editor-name-qa: «محرر كنان» / "KINAN Editor" in settings, toolbar, viewer button, tab, start page, command bar and docs');
