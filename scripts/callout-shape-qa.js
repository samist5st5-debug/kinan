'use strict';
// The speech bubble is ONE shape in both editors (owner 2026-12-11 item 3): the PDF editor's callout, on the page and in
// the saved file, is the screenshot editor's (ui/pdf-editor/pdf-shapes.js): one outline, rounded body, a curved tail
// that opens out of the bottom edge with no line across its mouth, and no solid triangle for a tail. The saved file is
// drawn with poppler (pdftoppm) and its pixels read; where poppler is missing (Windows) that part is skipped.
// Run: node scripts/callout-shape-qa.js (part of npm run check)
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const Shapes=require(path.join(root,'ui/pdf-editor/pdf-shapes.js'));
const PDFLib=require(path.join(root,'vendor/pdf/pdf-lib.min.js'));
const fontkit=require(path.join(root,'vendor/pdf/fontkit.umd.min.js'));
const bidi=require(path.join(root,'vendor/pdf/bidi.min.js'))();
const {createComposer,GEOM}=require(path.join(root,'ui/pdf-editor/pdf-compose.js'));
(async()=>{
 // 1. The path: one closed outline, curves only where corners and the tail are, the tail below the body.
 const cmds=Shapes.calloutPath(0,0,300,150);
 assert.equal(cmds.filter(c=>c[0]==='M').length,1,'one outline (one subpath)');
 assert.equal(cmds.at(-1)[0],'Z','closed');
 assert.equal(cmds.filter(c=>c[0]==='C').length,6,'four rounded corners and two curves for the tail');
 assert.ok(Math.max(...cmds.flatMap(c=>c[0]==='C'?[c[6]]:c[0]==='Z'?[]:[c[2]]))>150+150*.28-.01,'the tail hangs below the body');
 const inBox=Shapes.calloutInBox(300,192,2),ys=inBox.flatMap(c=>c[0]==='Z'?[]:c.slice(1).filter((_,k)=>k%2===1)),xs=inBox.flatMap(c=>c[0]==='Z'?[]:c.slice(1).filter((_,k)=>k%2===0));
 assert.ok(Math.min(...xs)>=1-1e-6&&Math.max(...xs)<=299+1e-6&&Math.min(...ys)>=1-1e-6&&Math.max(...ys)<=191+1e-6,'the PDF editor\'s bubble and its outline stay inside the item\'s box');
 // 2. Both editors draw it from that one file.
 assert.match(read('ui/editor.js'),/op\.shape==='callout'\)\{[^}]*KinanShapes\.trace\(ctx,KinanShapes\.calloutPath\(/,'the screenshot editor draws the shared bubble');
 assert.match(read('ui/pdf-editor/pdf-editor.js'),/KinanShapes\.svgPath\(window\.KinanShapes\.calloutInBox\(|KinanShapes\.svgPath\(KinanShapes\.calloutInBox\(/,'the PDF editor shows the shared bubble on the page');
 assert.match(read('ui/pdf-editor/pdf-compose.js'),/Shapes\.calloutInBox\(/,'the saved file gets the shared bubble');
 assert.ok(!GEOM.callout||!GEOM.callout.fills,'no solid triangle for a tail any more');
 for(const [page,script] of [['ui/index.html','pdf-editor/pdf-shapes.js'],['ui/pdf-editor/index.html','pdf-shapes.js']])
  assert.ok(read(page).indexOf('src="'+script+'"')>=0&&read(page).indexOf('src="'+script+'"')<read(page).indexOf(page==='ui/index.html'?'src="editor.js"':'src="pdf-compose.js"'),page+' loads the shared bubble before it is used');
 assert.ok(read('scripts/build-web-preview.js').includes("'pdf-editor/pdf-shapes.js'"),'the web preview carries it too');
 // 3. The saved file, drawn by poppler: the body's bottom edge is inked away from the tail, the mouth is open, the tail
 //    is an outline (its inside is paper), and its tip is inked.
 let poppler=true;try{execFileSync('pdftoppm',['-v'],{stdio:'pipe'})}catch(e){poppler=e.status!==undefined&&e.code!=='ENOENT'}
 if(!poppler){console.log('PASS callout shape (poppler missing: the saved file was not drawn)');return}
 const blank=await PDFLib.PDFDocument.create();blank.addPage([595,842]);
 const composer=createComposer({PDFLib,fontkit,bidi});
 const X=100,Y=100,W=300,H=192,LW=2;
 const bytes=await composer.build(Buffer.from(await blank.save()),{pages:[{src:0,items:[{type:'callout',x:X,y:Y,w:W,h:H,width:LW,color:[0,0,0]}]}]},{});
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-callout-'));fs.writeFileSync(path.join(dir,'c.pdf'),bytes);
 execFileSync('pdftoppm',['-r','72','-gray','-singlefile',path.join(dir,'c.pdf'),path.join(dir,'c')]);
 const pgm=fs.readFileSync(path.join(dir,'c.pgm')),head=pgm.toString('latin1',0,40).split(/\s+/),pw=+head[1],ph=+head[2],start=pgm.length-pw*ph;
 const px=(x,y)=>pgm[start+Math.round(y)*pw+Math.round(x)],ink=(x,y)=>Math.min(px(x,y),px(x,y-1),px(x,y+1))<128;
 const i=LW/2,bw=W-2*i,body=(H-2*i)/1.28,bottom=Y+i+body,a=X+i+bw*.22,b=X+i+bw*.42;
 assert.ok(ink(X+i+bw*.75,bottom),'the body\'s bottom edge is drawn');
 assert.ok(!ink((a+b)/2,bottom),'no line across the tail\'s mouth');
 assert.ok(!ink((a+b)/2,bottom+4),'the tail is open inside (an outline, not a solid triangle)');
 assert.ok(!ink(X+W/2,Y+H*.3),'the body is open inside');
 let tipInk=0;for(let y=Y+H-8;y<Y+H+2;y++)for(let x=X+i+bw*.17-6;x<X+i+bw*.17+6;x++)if(px(x,y)<128)tipInk++;
 assert.ok(tipInk>0,'the tail\'s tip is drawn inside the item\'s box');
 fs.rmSync(dir,{recursive:true,force:true});
 console.log('PASS callout shape: one shared bubble (one outline, rounded body, curved open tail) in the screenshot editor, the PDF editor\'s page and its saved file.');
})().catch(e=>{console.error(e);process.exit(1)});
