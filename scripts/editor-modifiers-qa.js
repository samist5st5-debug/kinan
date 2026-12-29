'use strict';
// The modifier keys both editors share (owner 2026-12-12; ui/editor-tools.js): one list (MODIFIER_HELP) that names
// every key and what it does in Arabic and English, shown in Settings › Shortcuts and on the tools' tips. Static: the
// strings exist in both languages with the same keys, the Arabic has no Latin letters, the list is rendered in the
// shortcuts page, and both editors put the keys' tip on the tools they change. The behaviour itself is checked live by
// scripts/editor-modifiers-runtime.js (picture editor) and scripts/pdf-modifiers-runtime.js (PDF editor).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const KT=require('../ui/editor-tools.js'),I18N=require('../ui/i18n.js');
const {ar,en}=I18N.translations;
const keys=new Set(['editorModTitle','editorModTip']);
for(const row of KT.MODIFIER_HELP){assert.equal(row.length,3,'a row is [key text, key-name i18n key or null, what it does]: '+JSON.stringify(row));if(row[1])keys.add(row[1]);keys.add(row[2])}
for(const k of keys){
 assert.ok(ar[k]&&en[k],'«'+k+'» in Arabic and English');
 assert.ok(!/[A-Za-z]/.test(ar[k]),'no Latin in the Arabic «'+k+'»: '+ar[k]);
}
for(const want of ['editorModShape','editorModLine','editorModRatio','editorModCenter','editorModSnap','editorModDuplicate','editorModAxis','editorModNudge','editorModNudgeBig'])
 assert.ok(KT.MODIFIER_HELP.some(r=>r[2]===want),'the list names '+want);
assert.equal(KT.modifierKeys(['Shift + ','editorKeyArrows','x'],k=>ar[k]),'Shift + '+ar.editorKeyArrows,'the arrow keys are named in the interface language');
const exp=read('ui/kinan-experience.js');
assert.ok(/fixedShortcutsHTML[\s\S]{0,900}MODIFIER_HELP/.test(exp)&&exp.includes('data-shortcut-section="editor-mods"'),'Settings › Shortcuts lists the editors\' keys');
assert.ok(read('ui/pdf-editor/pdf-editor.js').includes("t('editorModTip')"),'the PDF editor\'s rail tips name the keys');
assert.ok(read('ui/editor.js').includes("tr('editorModTip')"),'the picture editor\'s tool tips name the keys');
for(const f of ['ui/editor.js','ui/pdf-editor/pdf-editor.js'])assert.ok(/modsOf\(/.test(read(f)),f+' reads the keys through KinanEditorTools.modsOf');
// the shared helpers
assert.deepEqual(KT.dragBox(10,10,40,20,{square:true}),{x:10,y:10,w:30,h:30});
assert.deepEqual(KT.dragBox(50,50,60,70,{center:true}),{x:40,y:30,w:20,h:40});
assert.deepEqual(KT.snapLine(0,0,100,-70,45).map(v=>Math.round(v)),[86,-86]);
assert.deepEqual(KT.lockAxis(30,-8),[30,0]);
assert.equal(KT.snapTo(97,[0,100,200]),100);assert.equal(KT.snapTo(57,[0,100]),60);
assert.deepEqual(KT.nudgeOf({key:'ArrowLeft'}),[-1,0]);assert.deepEqual(KT.nudgeOf({key:'ArrowDown',shiftKey:true}),[0,10]);
assert.equal(KT.keepRatio('image',{}),true);assert.equal(KT.keepRatio('image',{shiftKey:true}),false);assert.equal(KT.keepRatio('rect',{shiftKey:true}),true);
console.log('PASS editor modifiers: '+KT.MODIFIER_HELP.length+' keys listed in both languages, in Settings › Shortcuts and on the tools\' tips; helpers');
