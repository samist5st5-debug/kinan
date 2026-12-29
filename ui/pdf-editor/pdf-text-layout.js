/* KINAN PDF editor: lays out a line of mixed Arabic/English/digits for writing into a PDF.
 * The Unicode bidirectional algorithm (bidi-js) gives each character its level; the line is cut into runs of one
 * level and one font, the runs are put in visual order (rule L2), and each run is shaped by fontkit (Arabic joining
 * forms, ligatures, marks, kerning) in its own direction. The answer is glyphs with x positions in visual order,
 * left to right, so the writer only places them. The same rules Chromium uses on screen (unicode-bidi: plaintext:
 * each line takes its direction from its first strong letter), so what the editor shows is what the file gets.
 * Fonts: [chosen, ...fallbacks]; a character the chosen font has no glyph for takes the first fallback that has it. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory();
 else root.KinanPdfTextLayout=factory();
}(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
// Characters that belong to whichever font their neighbour uses (spaces, joiners, marks, controls).
const NEUTRAL=/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069\u0300-\u036f\u064b-\u065f\u0670\u06d6-\u06ed\ufe00-\ufe0f]/u;
function createTextLayout(bidi){
 if(!bidi||typeof bidi.getEmbeddingLevels!=='function')throw new Error('bidi engine required');
 function fontIndexes(chars,fonts){
  const out=new Array(chars.length).fill(-1);
  for(let i=0;i<chars.length;i++){
   const ch=chars[i];if(NEUTRAL.test(ch))continue;
   const cp=ch.codePointAt(0);let fi=fonts.findIndex(f=>f&&f.hasGlyphForCodePoint(cp));
   out[i]=fi<0?0:fi;
  }
  // neutrals take the font before them, else the one after, else the chosen font
  for(let i=0;i<out.length;i++)if(out[i]<0){let j=i-1;while(j>=0&&out[j]<0)j--;if(j>=0)out[i]=out[j];else{let k=i+1;while(k<out.length&&out[k]<0)k++;out[i]=k<out.length?out[k]:0}}
  return out;
 }
 // text: one line (no line breaks). dir: 'auto' (first strong letter, as unicode-bidi:plaintext), 'rtl' or 'ltr'.
 function layoutLine(text,fonts,size,dir='auto'){
  const value=String(text||'').replace(/[\r\n]/g,'');
  const chars=Array.from(value);
  if(!chars.length)return {width:0,glyphs:[],rtl:dir==='rtl'};
  // bidi-js works on UTF-16 indexes: map them to the code point list.
  const embed=bidi.getEmbeddingLevels(value,dir==='rtl'||dir==='ltr'?dir:undefined);
  const levels=[];const starts=[];let u=0;
  for(const ch of chars){starts.push(u);levels.push(embed.levels[u]);u+=ch.length}
  // brackets and similar letters flip in a right-to-left run (rule L4); fontkit does not do it
  const mirrored=bidi.getMirroredCharactersMap(value,embed.levels);
  const fi=fontIndexes(chars,fonts);
  const runs=[];
  for(let i=0;i<chars.length;i++){
   const ch=mirrored.get(starts[i])||chars[i];
   const last=runs[runs.length-1];
   if(last&&last.level===levels[i]&&last.fi===fi[i])last.text+=ch;else runs.push({level:levels[i],fi:fi[i],text:ch});
  }
  // L2: from the highest level down to the lowest odd one, reverse every sequence of runs at that level or higher.
  const max=Math.max(...runs.map(r=>r.level));let minOdd=Math.min(...runs.map(r=>r.level).filter(l=>l%2===1));
  if(!Number.isFinite(minOdd))minOdd=max+1;
  for(let lvl=max;lvl>=minOdd;lvl--){
   for(let i=0;i<runs.length;){
    if(runs[i].level>=lvl){let j=i;while(j<runs.length&&runs[j].level>=lvl)j++;const part=runs.slice(i,j).reverse();runs.splice(i,j-i,...part);i=j}else i++;
   }
  }
  const glyphs=[];let x=0;
  for(const run of runs){
   const font=fonts[run.fi]||fonts[0];const scale=size/font.unitsPerEm;
   const laid=font.layout(run.text,undefined,undefined,undefined,run.level%2?'rtl':'ltr');
   laid.glyphs.forEach((glyph,i)=>{
    const p=laid.positions[i]||{xAdvance:glyph.advanceWidth,xOffset:0,yOffset:0};
    glyphs.push({fi:run.fi,glyph,x:x+p.xOffset*scale,y:p.yOffset*scale,advance:p.xAdvance*scale,rtl:run.level%2===1});
    x+=p.xAdvance*scale;
   });
  }
  return {width:x,glyphs,rtl:embed.paragraphs[0]?.level%2===1};
 }
 // Box: lines laid out and aligned in one box. lineHeight is a multiple of the size (CSS line-height). Each line's
 // baseline sits where CSS puts it: half the leading above the chosen font's ascent (hhea, as Chromium measures).
 // align: 'right' | 'center' | 'left' | 'start' (each line to its own start, as text-align:start with plaintext).
 function layoutBox(text,fonts,size,{align='start',lineHeight=1.25,dir='auto'}={}){
  const lines=String(text||'').split(/\r\n|\r|\n/).map(line=>layoutLine(line,fonts,size,dir));
  const width=Math.max(0,...lines.map(l=>l.width));
  const f=fonts[0],asc=f.ascent/f.unitsPerEm*size,desc=-f.descent/f.unitsPerEm*size;
  const lh=lineHeight*size,half=(lh-(asc+desc))/2;
  lines.forEach((line,i)=>{
   const a=align==='start'?(line.rtl?'right':'left'):align;
   line.x0=a==='right'?width-line.width:a==='center'?(width-line.width)/2:0;
   line.baseline=i*lh+half+asc;
  });
  return {width,height:lines.length*lh,lines,lineHeight:lh};
 }
 return {layoutLine,layoutBox};
}
return {createTextLayout};
}));
