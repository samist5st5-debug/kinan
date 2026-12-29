'use strict';
// Unified editor picture tools (ui/editor-tools.js): solid-background removal, export formats and sizes.
// Runs with Node only; the canvas encode itself is Chromium's and is checked live on Windows.
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const tools=require(path.join(__dirname,'..','ui','editor-tools.js'));

// A 5x5 picture: white background, a red subject in the middle, and a white hole enclosed by the subject.
function picture(){
 const w=5,h=5,data=new Uint8ClampedArray(w*h*4);
 for(let i=0;i<w*h;i++){data[i*4]=255;data[i*4+1]=255;data[i*4+2]=255;data[i*4+3]=255}
 const set=(x,y,r,g,b)=>{const i=(y*w+x)*4;data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=255};
 for(let y=1;y<4;y++)for(let x=1;x<4;x++)set(x,y,220,30,30);
 set(2,2,255,255,255); // enclosed white: not reachable from the border, cleared all the same (owner 2026-12-14)
 return {data,w,h};
}
const alpha=(p,x,y)=>p.data[(y*p.w+x)*4+3];

let p=picture();
const changed=tools.removeSolidBackground(p.data,p.w,p.h,32);
assert.equal(changed,17,'the background is removed, border and enclosed hole');
assert.equal(alpha(p,0,0),0,'corner is transparent');
assert.equal(alpha(p,4,4),0,'far corner is transparent');
assert.equal(alpha(p,1,1),255,'the subject keeps its colour');
assert.equal(alpha(p,2,2),0,'an enclosed same-coloured hole is cleared too, like the signature');

// Zero tolerance on a noisy backdrop removes (almost) nothing instead of guessing.
p=picture();
for(let y=0;y<p.h;y++)for(let x=0;x<p.w;x++){const i=(y*p.w+x)*4;if(p.data[i]===255){p.data[i]=x*60;p.data[i+1]=y*60;p.data[i+2]=200}}
assert(tools.removeSolidBackground(p.data,p.w,p.h,0)<16,'zero tolerance stays conservative on a gradient backdrop');

// Already transparent and empty inputs are safe.
assert.equal(tools.removeSolidBackground(new Uint8ClampedArray(0),0,0,32),0);
assert.equal(tools.removeSolidBackground(null,4,4,32),0);

assert.equal(tools.formatOf('jpeg').ext,'jpg');
assert.equal(tools.formatOf('webp').mime,'image/webp');
assert.equal(tools.formatOf('unknown').ext,'png','unknown formats fall back to PNG');
assert.equal(tools.clampQuality(2),1);
assert.equal(tools.clampQuality(0),.1);
assert.equal(tools.formatBytes(512),'512 B');
assert.equal(tools.formatBytes(2048),'2.0 KB');
assert.equal(tools.formatBytes(3*1024*1024),'3.00 MB');
// Arabic: the units are words, no Latin in the Arabic size line (owner review 2026-12-13: «الحجم: 5.1 KB ← 23 KB»).
assert.equal(tools.formatBytes(512,'ar'),'512 بايت');
assert.equal(tools.formatBytes(2048,'ar'),'2.0 كيلوبايت');
assert.equal(tools.formatBytes(3*1024*1024,'ar'),'3.00 ميجابايت');
assert.equal(tools.formatBytes(2048,'en'),'2.0 KB');

// One cut for both editors (owner 2026-12-14): the PDF editor signature's «clear the white» and the picture editor's
// «بلون الخلفية الموحد» are clearBackdrop. (1) The signature's output is byte for byte what its own loop gave before
// (that loop is kept here verbatim as the reference). (2) A synthetic picture, a slightly noisy backdrop and a subject
// with anti-aliased edges that touches the bottom edge and has an enclosed hole of the backdrop colour: the backdrop
// goes transparent right up to the outline (the 2026-12-12 photo pass left a 1-2px ring of it, the halo), the hole is
// cleared too (owner 2026-12-14: the cut is global like the signature's, no longer only what touches the border), the
// subject is kept exactly, and the outline stays soft. (3) The owner's complaint: a logo, orange and purple shapes on
// white whose closed loops hold white pockets; every white pixel goes, pockets included, the shapes keep, and on a
// white backdrop the picture cut is the signature's byte for byte.
{
 const pdf=fs.readFileSync(path.join(__dirname,'..','ui','pdf-editor','pdf-editor.js'),'utf8');
 const body=pdf.slice(pdf.indexOf('function clearWhite('),pdf.indexOf('\n}',pdf.indexOf('function clearWhite('))+2);
 assert(/window\.KinanEditorTools\.clearBackdrop\(img\.data,w,h,threshold\)/.test(body)&&!/for\(/.test(body),'the signature uses the shared cut');
 // the signature's loop as it was (ui/pdf-editor/pdf-editor.js before 2026-12-14)
 const reference=(d,threshold)=>{const cut=255-Math.round(Math.min(100,Math.max(1,threshold))*1.6),soft=24;
  for(let i=0;i<d.length;i+=4){const v=Math.min(d[i],d[i+1],d[i+2]);if(v>=cut+soft)d[i+3]=0;else if(v>cut)d[i+3]=Math.round(d[i+3]*(cut+soft-v)/soft)}};
 let seed=3;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff};
 const noise=new Uint8ClampedArray(97*61*4).map(()=>Math.floor(rnd()*256));
 // a signature photo: off-white paper with grain, two anti-aliased ink strokes
 const sw=320,sh=120,sig=new Uint8ClampedArray(sw*sh*4);
 for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){let c=0;for(let j=0;j<4;j++)for(let i=0;i<4;i++){const X=x+(i+.5)/4,Y=y+(j+.5)/4;
   if(Math.abs(Y-(60+30*Math.sin(X/25)))<2.2||Math.abs(Y-(30+X*.25))<1.6)c++}
  const k=c/16,p=(y*sw+x)*4,g=(rnd()-.5)*14;sig[p]=k*20+(1-k)*(238+g);sig[p+1]=k*30+(1-k)*(236+g);sig[p+2]=k*90+(1-k)*(228+g);sig[p+3]=255}
 let checked=0;
 for(const source of [noise,sig])for(const threshold of [1,13,37.5,40,77,100,150]){
  const a=new Uint8ClampedArray(source),b=new Uint8ClampedArray(source);
  reference(a,threshold);tools.clearBackdrop(b,source===sig?sw:97,source===sig?sh:61,threshold);
  assert(Buffer.from(a.buffer).equals(Buffer.from(b.buffer)),'the signature output changed at threshold '+threshold);checked++}

 const w=480,h=360,bgc=[60,120,190],fgc=[235,200,60];
 const cx=w/2,cy=h*.5,r=h*.3,hy=cy-r*.35,hr=r*.25;
 const inHole=(x,y)=>(x-cx)**2+(y-hy)**2<hr*hr;
 const inside=(x,y)=>((x-cx)**2+(y-cy)**2<r*r||(x>cx-r*.5&&x<cx+r*.5&&y>cy))&&!inHole(x,y);
 const data=new Uint8ClampedArray(w*h*4),cov=new Float32Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let c=0;for(let j=0;j<4;j++)for(let i=0;i<4;i++)if(inside(x+(i+.5)/4,y+(j+.5)/4))c++;
  const p=y*w+x,k=c/16;cov[p]=k;for(let ch=0;ch<3;ch++)data[p*4+ch]=Math.round(k*fgc[ch]+(1-k)*bgc[ch]+(rnd()-.5)*10);data[p*4+3]=255}
 const bc=tools.borderColour(data,w,h);assert(bc.every((v,i)=>Math.abs(v-bgc[i])<=3),'the backdrop colour read from the border: '+bc);
 const out=new Uint8ClampedArray(data);const changed=tools.removeSolidBackground(out,w,h,40);
 const near=(x,y,d,f)=>{for(let j=-d;j<=d;j++)for(let i=-d;i<=d;i++){const X=x+i,Y=y+j;if(X>=0&&Y>=0&&X<w&&Y<h&&f(cov[Y*w+X]))return true}return false};
 let bgN=0,bgClear=0,ring=0,ringClear=0,inN=0,inKept=0,holeN=0,holeClear=0,edgeN=0,soft=0;const bins=[[0,0],[0,0],[0,0],[0,0]];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=y*w+x,a=out[p*4+3],c=cov[p],hole=inHole(x+.5,y+.5);
  if(c===0&&!hole&&near(x,y,2,v=>v>0)){ring++;if(a===0)ringClear++}
  if(c===0&&!near(x,y,2,v=>v>0)){if(hole){holeN++;if(a===0)holeClear++}else{bgN++;if(a===0)bgClear++}}
  else if(c===1&&!near(x,y,2,v=>v<1)){inN++;if(a===255&&out[p*4]===data[p*4]&&out[p*4+1]===data[p*4+1]&&out[p*4+2]===data[p*4+2])inKept++}
  else if(c>0&&c<1){edgeN++;if(a>0&&a<255)soft++;const k=Math.min(3,Math.floor(c*4));bins[k][0]+=a;bins[k][1]++}}
 const mean=bins.map(v=>v[0]/v[1]);
 assert(changed>0&&bgClear/bgN>.999,'the backdrop is cleared: '+(bgClear/bgN).toFixed(4));
 assert(ringClear/ring>.99,'the backdrop is cleared right up to the outline (no halo): '+(ringClear/ring).toFixed(3));
 assert.equal(inKept,inN,'the subject keeps every pixel');assert(holeN>0&&holeClear===holeN,'the hole enclosed by the subject is cleared: '+holeClear+'/'+holeN);
 assert(soft/edgeN>.03,'the outline has soft (partly clear) pixels: '+(soft/edgeN).toFixed(3));
 assert(mean[0]<128&&mean[0]<=mean[1]&&mean[1]<=mean[2]&&mean[2]<=mean[3]&&mean[3]>250,'opacity follows the edge coverage: '+mean.map(Math.round));
 assert.equal(tools.removeSolidBackground(new Uint8ClampedArray(16).fill(0),2,2,40),0,'a wholly transparent picture is left alone');

 // (3) the owner's logo: white backdrop, orange «S» rings and purple «N» bars whose closed loops enclose white pockets
 {
  const lw=360,lh=160,org=[242,140,40],pur=[110,50,150],logo=new Uint8ClampedArray(lw*lh*4),kind=new Uint8Array(lw*lh);
  // kind: 0 white outside, 1 white pocket enclosed by a shape, 2 orange, 3 purple (sampled at the pixel centre)
  const shape=(x,y)=>{
   for(const [ox,oy] of [[60,52],[60,108],[150,52],[150,108]]){const d=Math.hypot(x-ox,y-oy);if(d>=16&&d<=28)return 2}
   if(x>=210&&x<=330&&y>=30&&y<=130){const ix=x>=228&&x<=258&&y>=48&&y<=112,iy=x>=282&&x<=312&&y>=48&&y<=112;if(!ix&&!iy)return 3}
   return 0};
  const pocket=(x,y)=>[[60,52],[60,108],[150,52],[150,108]].some(([ox,oy])=>Math.hypot(x-ox,y-oy)<16)||(x>=228&&x<=258&&y>=48&&y<=112)||(x>=282&&x<=312&&y>=48&&y<=112);
  for(let y=0;y<lh;y++)for(let x=0;x<lw;x++){const cnt=[0,0,0,0];for(let j=0;j<4;j++)for(let i=0;i<4;i++)cnt[shape(x+(i+.5)/4,y+(j+.5)/4)]++;
   const p=y*lw+x,ko=cnt[2]/16,kp=cnt[3]/16,kw=1-ko-kp,k=shape(x+.5,y+.5);kind[p]=k||(pocket(x+.5,y+.5)?1:0);
   for(let ch=0;ch<3;ch++)logo[p*4+ch]=Math.round(ko*org[ch]+kp*pur[ch]+kw*255);logo[p*4+3]=255}
  assert.deepEqual(tools.borderColour(logo,lw,lh),[255,255,255],'the logo backdrop is white');
  const lout=new Uint8ClampedArray(logo),lref=new Uint8ClampedArray(logo);
  tools.removeSolidBackground(lout,lw,lh,40);reference(lref,40);
  assert(Buffer.from(lout.buffer).equals(Buffer.from(lref.buffer)),'on white the picture cut is the signature cut byte for byte');
  const pure=p=>logo[p*4]===255&&logo[p*4+1]===255&&logo[p*4+2]===255;
  let outN=0,outClear=0,pockN=0,pockClear=0,shN=0,shKept=0;
  for(let p=0;p<lw*lh;p++){const a=lout[p*4+3];
   if(kind[p]===0&&pure(p)){outN++;if(!a)outClear++}else if(kind[p]===1&&pure(p)){pockN++;if(!a)pockClear++}
   else if(kind[p]>=2&&(logo[p*4]===org[0]&&logo[p*4+1]===org[1]&&logo[p*4+2]===org[2]||logo[p*4]===pur[0]&&logo[p*4+1]===pur[1]&&logo[p*4+2]===pur[2])){shN++;if(a===255)shKept++}}
  assert(pockN>4000&&pockClear===pockN,'every white pocket inside the logo is cleared: '+pockClear+'/'+pockN);
  assert.equal(outClear,outN,'the white round the logo is cleared');assert.equal(shKept,shN,'the orange and purple shapes keep');
  console.log('unified-editor-qa: logo on white: outside '+outClear+'/'+outN+' cleared, enclosed pockets '+pockClear+'/'+pockN+' cleared, shapes '+shKept+'/'+shN+' kept, identical to the signature cut');
 }
 console.log('unified-editor-qa: shared cut, signature byte-identical in '+checked+' cases; synthetic picture: backdrop '+(100*bgClear/bgN).toFixed(2)+'% clear, ring by the outline '+(100*ringClear/ring).toFixed(1)+
  '% clear, subject '+inKept+'/'+inN+' kept, enclosed hole '+holeClear+'/'+holeN+' cleared, soft edge '+(100*soft/edgeN).toFixed(1)+'%, edge opacity by coverage '+mean.map(Math.round).join('/'));
}
console.log('unified-editor-qa: PASS');
