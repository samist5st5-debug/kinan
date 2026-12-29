'use strict';
// Screenshot editor QA: run from the repo root with `node scripts/screenshot-editor-qa.js`.
// No Electron and no jsdom here, so the shell around ui/editor.js is a small hand-rolled DOM stub: a canvas
// whose 2d context records its calls, buttons, inputs and selects. The editor is driven through its real
// surface (KinanEditor.open, pointer/keyboard events, button clicks) and its operations are read back through
// the test-only KinanEditor._qa handle. The save bridge is not stubbed, so saving is not covered here.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

const root=path.join(__dirname,'..');
const calls=[];
function makeCtx(){
  return{canvas:null,calls,
    save(){},restore(){},beginPath(){},closePath(){},moveTo(){},lineTo(){},stroke(){},fill(){},
    clearRect(){},strokeRect(){},fillRect(){},rect(){},clip(){},ellipse(){},setLineDash(){},roundRect(){},
    drawImage(){},
    fillText(text,x,y){calls.push({m:'fillText',text,x,y,font:this.font})},
    measureText(text){return{width:String(text).length*10}}};
}
class El{
  constructor(tag){
    this.tagName=(tag||'div').toUpperCase();this.children=[];this.style={};this.dataset={};this.attributes={};
    this.classList={add(){},remove(){},toggle(){},contains:()=>false};
    this.hidden=false;this.disabled=false;this.textContent='';this.value='';this.options=[];
    this.clientWidth=1000;this.clientHeight=800;this.offsetHeight=40;this.width=0;this.height=0;
    this._listeners={};this.parent=null;this.id='';
  }
  setAttribute(k,v){this.attributes[k]=String(v)}
  getAttribute(k){return this.attributes[k]??null}
  addEventListener(type,fn){(this._listeners[type]??=[]).push(fn)}
  dispatch(type,event={}){for(const fn of this._listeners[type]||[])fn({preventDefault(){},stopPropagation(){},...event})}
  click(){this.dispatch('click')}
  appendChild(child){child.parent=this;this.children.push(child);if(this.tagName==='SELECT')this.options.push(child);return child}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this)}
  querySelector(){const el=new El('div');el.style={};return el}
  getBoundingClientRect(){return{left:0,top:0,width:this.width,height:this.height}}
  getContext(){if(!this._ctx){this._ctx=makeCtx();this._ctx.canvas=this}return this._ctx}
  setPointerCapture(){}
  focus(){}
}
const byId=new Map(),all=[];
function reg(id,tag='div',extra={}){
  const el=new El(tag);el.id=id;Object.assign(el,extra);byId.set(id,el);all.push(el);return el;
}
function regTool(id,tool){
  const el=reg(id,'button');el.dataset.editorTool=tool;
  el.setAttribute('data-editor-tool',tool);el.getAttribute=k=>k==='data-editor-tool'?tool:el.attributes[k]??null;return el;
}
// The editor's own layer and every control it touches in init()/labels()/updateButtons().
const layer=reg('captureEditor');layer.hidden=true;
const canvas=reg('captureEditorCanvas','canvas');
const sheet=reg('captureEditorSheet');
reg('captureEditorTitle','h2');
reg('captureEditorUndo','button');reg('captureEditorRedo','button');
reg('captureEditorPin','button');reg('captureEditorRead','button');
reg('captureEditorSave','button');reg('captureEditorClose','button');
reg('captureEditorStatus','p');
regTool('captureEditorSelect','select');regTool('captureEditorCrop','crop');
regTool('captureEditorArrow','arrow');regTool('captureEditorPen','pen');
regTool('captureEditorTextTool','text');regTool('captureEditorPixelate','pixelate');
reg('captureEditorShapes','button');reg('captureEditorShapeMenu','span');reg('captureEditorShapeIcon','span');
reg('captureEditorBringForward','button');reg('captureEditorSendBackward','button');reg('captureEditorDelete','button');
reg('captureEditorFontWrap','span');reg('captureEditorFont','select');reg('captureEditorFontSize','select');
reg('captureEditorSelWrap','span');
const shapeButtons={};
for(const key of ['rect','ellipse','line','arrow','triangle','diamond','hexagon','star','callout']){
  const b=reg('shape-'+key,'button');b.dataset.editorShape=key;shapeButtons[key]=b;
}
const colors=['#e5484d','#f5b300','#2f9e44','#2563eb','#111111','#ffffff'];
for(const c of colors){const b=reg('color-'+c,'button');b.dataset.editorColor=c}
for(const w of ['thin','medium','thick']){const b=reg('width-'+w,'button');b.dataset.editorWidth=w}
const docListeners={};
const documentStub={
  readyState:'complete',
  documentElement:{dir:'rtl'},
  body:{dataset:{lookFont:'cairo',fontScale:'110',fontWeight:'medium'},style:{},classList:{contains:()=>false}},
  getElementById:id=>byId.get(id),
  createElement:tag=>{const el=new El(tag);all.push(el);return el},
  querySelectorAll(sel){
    const parts=sel.split(',').map(s=>s.trim());
    return all.filter(el=>parts.some(p=>{
      const m=/^\[data-([a-z-]+)\]$/.exec(p);if(!m)return false;
      const key=m[1].replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
      return el.dataset[key]!==undefined;
    }));
  },
  addEventListener(type,fn){(docListeners[type]??=[]).push(fn)},
};
function fireDoc(type,event={}){
  for(const fn of docListeners[type]||[])fn({preventDefault(){},stopPropagation(){},target:{closest:()=>null},...event});
}
global.window=globalThis;
global.document=documentStub;
global.getComputedStyle=()=>({fontFamily:'"Cairo",sans-serif',fontWeight:'400',
  getPropertyValue:name=>name==='--kx-local-font'?'"Segoe UI"':''});
global.Image=class{constructor(){this.naturalWidth=800;this.naturalHeight=600}
  set src(v){setTimeout(()=>this.onload&&this.onload(),0)}};

// The page loads ui/editor-tools.js before ui/editor.js (ui/index.html); the editor reads its keys through it.
vm.runInThisContext(fs.readFileSync(path.join(root,'ui/editor-tools.js'),'utf8'),{filename:'ui/editor-tools.js'});
vm.runInThisContext(fs.readFileSync(path.join(root,'ui/editor.js'),'utf8'),{filename:'ui/editor.js'});
const ed=globalThis.KinanEditor;
const qa=ed._qa;
const tick=()=>new Promise(r=>setTimeout(r,10));
const pointer=(type,x,y)=>canvas.dispatch(type,{button:0,clientX:x,clientY:y});
const drag=(x1,y1,x2,y2)=>{pointer('pointerdown',x1,y1);pointer('pointermove',x2,y2);pointer('pointerup',x2,y2)};

(async()=>{
  // Open: the picture is 800x600, the font follows the shell (Cairo at 110% scale: 24 * 1.1 = 26).
  assert.equal(ed.open({dataUrl:'data:image/png;base64,x',name:'shot.png'}),true);
  await tick();
  assert.equal(ed.state().open,true);
  assert.equal(ed.state().width,800);
  assert.equal(ed.state().font,'cairo');
  assert.equal(ed.state().textSize,26);
  assert.equal(qa.kinanFont('cairo'),'"Cairo",sans-serif');
  assert.equal(qa.fontOf({}),'"Cairo",sans-serif');
  assert.equal(qa.lookFontKey(),'cairo');

  // Pen: a stroke becomes one operation.
  byId.get('captureEditorPen').click();
  assert.equal(ed.state().tool,'pen');
  drag(100,100,150,120);
  assert.equal(qa.ops().length,1);
  assert.equal(qa.ops()[0].type,'pen');

  // Text: typed Arabic is right-to-left, keeps the shell font, and the size follows the font scale.
  byId.get('captureEditorTextTool').click();
  pointer('pointerdown',200,200);pointer('pointerup',200,200);
  const input=sheet.children.find(c=>c.tagName==='INPUT');
  assert.ok(input,'typing field opens where clicked');
  input.value='مرحبا';input.dispatch('input');
  fireDoc('keydown',{key:'Enter'});
  assert.equal(qa.ops().length,2);
  const text=qa.ops()[1];
  assert.equal(text.type,'text');assert.equal(text.text,'مرحبا');
  assert.equal(text.rtl,true);assert.equal(text.font,'cairo');assert.equal(text.size,26);
  const drawn=calls.filter(c=>c.m==='fillText').pop();
  assert.ok(drawn.font.includes('Cairo'),'text is drawn with the shell font: '+drawn.font);

  // Font list: picking another KINAN font applies to the next line, in English names only.
  const fontSel=byId.get('captureEditorFont');
  assert.deepEqual(fontSel.options.map(o=>o.textContent),
    ['IBM Plex Sans Arabic','Cairo','Rubik','Almarai','Tahoma','System','Segoe UI']);
  fontSel.value='rubik';fontSel.dispatch('change');
  assert.equal(ed.state().font,'rubik');
  pointer('pointerdown',300,300);pointer('pointerup',300,300);
  const input2=sheet.children.find(c=>c.tagName==='INPUT');
  input2.value='Hello';input2.dispatch('input');
  fireDoc('keydown',{key:'Enter'});
  assert.equal(qa.ops()[2].font,'rubik');

  // Select and move: the first line moves by the drag delta and keeps its id.
  byId.get('captureEditorSelect').click();
  assert.equal(ed.state().tool,'select');
  const before=qa.ops()[1];
  pointer('pointerdown',180,200);
  assert.equal(ed.state().selected,true);
  pointer('pointermove',190,210);pointer('pointerup',190,210);
  const moved=qa.ops()[1];
  assert.equal(moved.id,before.id);
  assert.equal(moved.x,before.x+10);assert.equal(moved.y,before.y+10);

  // Undo after a move puts the item back (owner checklist 2026-12-11: it used to remove the whole item); redo moves it
  // again; the next undo removes the newest item, as before.
  fireDoc('keydown',{key:'z',ctrlKey:true});
  assert.equal(qa.ops().length,3,'undo after a move keeps the item');
  assert.equal(qa.ops()[1].x,before.x);assert.equal(qa.ops()[1].y,before.y);
  fireDoc('keydown',{key:'y',ctrlKey:true});
  assert.equal(qa.ops()[1].x,before.x+10,'redo moves it again');
  fireDoc('keydown',{key:'z',ctrlKey:true});fireDoc('keydown',{key:'z',ctrlKey:true});
  assert.equal(qa.ops().length,2);
  fireDoc('keydown',{key:'y',ctrlKey:true});fireDoc('keydown',{key:'y',ctrlKey:true});
  assert.equal(qa.ops().length,3);assert.equal(qa.ops()[1].x,before.x+10);

  // Shapes: one button, one menu; a triangle is one operation with a normalised box.
  byId.get('captureEditorShapes').click();
  assert.equal(byId.get('captureEditorShapeMenu').hidden,false);
  shapeButtons.triangle.click();
  assert.equal(ed.state().tool,'shape');assert.equal(ed.state().shape,'triangle');
  assert.equal(byId.get('captureEditorShapeMenu').hidden,true);
  drag(300,300,360,340);
  const tri=qa.ops()[3];
  assert.equal(tri.type,'shape');assert.equal(tri.shape,'triangle');
  assert.deepEqual([tri.x,tri.y,tri.x2,tri.y2],[300,300,360,340]);

  // A shape drawn the other way round normalises to the same box.
  drag(460,440,400,400);
  const tri2=qa.ops()[4];
  assert.deepEqual([tri2.x,tri2.y,tri2.x2,tri2.y2],[400,400,460,440]);

  // Order: the later shape is on top; sending it backward swaps the two.
  byId.get('captureEditorSelect').click();
  pointer('pointerdown',330,320); // the topmost shape wins the hit test
  const triAId=qa.hitTest({x:330,y:320}).id;
  byId.get('captureEditorSendBackward').click();
  assert.equal(qa.ops()[2].id,triAId,'send backward moves the shape earlier in the list');
  byId.get('captureEditorBringForward').click();
  assert.equal(qa.ops()[3].id,triAId,'bring forward moves it back on top');

  // Delete removes the selected operation; colour applies to the selected one.
  fireDoc('keydown',{key:'Delete'});
  assert.equal(qa.ops().length,4);
  pointer('pointerdown',120,110); // the pen stroke
  assert.equal(qa.ops()[0].type,'pen');
  all.find(b=>b.dataset.editorColor==='#f5b300').click();
  assert.equal(qa.ops()[0].color,'#f5b300');

  // Re-edit: double-clicking the line reopens it with its words; Escape puts the old line back.
  pointer('pointerdown',190,210); // the moved Arabic line
  canvas.dispatch('dblclick',{clientX:190,clientY:210});
  const input3=sheet.children.find(c=>c.tagName==='INPUT');
  assert.ok(input3,'double-click reopens the line');
  assert.equal(input3.value,'مرحبا');
  fireDoc('keydown',{key:'Escape'});
  assert.equal(qa.ops().length,4);
  assert.equal(qa.ops()[1].text,'مرحبا');
  assert.equal(qa.ops()[1].id,moved.id,'Escape restores the same operation');

  // Re-edit and commit: the words change, the font and size stay.
  canvas.dispatch('dblclick',{clientX:190,clientY:210});
  const input4=sheet.children.find(c=>c.tagName==='INPUT');
  input4.value='مرحبا بكم';input4.dispatch('input');
  fireDoc('keydown',{key:'Enter'});
  const edited=qa.ops().find(o=>o.type==='text'&&o.text==='مرحبا بكم');
  assert.ok(edited,'edited line committed');
  assert.equal(edited.font,'cairo');assert.equal(edited.size,26);

  // A crop freezes the coordinates before it: earlier operations can no longer be picked up.
  byId.get('captureEditorCrop').click();
  drag(10,10,200,200);
  assert.equal(qa.ops().at(-1).type,'crop');
  assert.equal(qa.hitTest({x:120,y:110}),null,'a pre-crop stroke is out of reach');
  byId.get('captureEditorShapes').click();
  shapeButtons.triangle.click();
  drag(50,50,120,90);
  byId.get('captureEditorSelect').click();
  assert.ok(qa.hitTest({x:80,y:70}),'a post-crop shape is still selectable');

  console.log('screenshot-editor-qa: all checks passed');
})().catch(error=>{console.error(error);process.exit(1)});
