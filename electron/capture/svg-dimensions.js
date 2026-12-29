'use strict';

// Recognize a complete ASCII subset only: one svg containing zero or more
// self-closing basic shapes. No declarations, entities, CSS, references or
// animation. Unknown syntax anywhere defers to Chromium, even after the root.
const shapes={
 rect:['x','y','width','height','rx','ry'],
 circle:['cx','cy','r'],ellipse:['cx','cy','rx','ry'],path:['d']
};
function fixedSvgDimensions(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length>32768)return null;
 const text=bytes.toString('latin1');
 let pos=0;
 function take(s){
  if(!text.startsWith(s,pos))return false;
  pos+=s.length;
  return true;
 }
 function spaces(){
  const start=pos;
  while(pos<text.length&&' \r\n\t'.includes(text[pos]))pos++;
  return pos!==start;
 }
 function name(){
  const start=pos;
  while(text[pos]>='a'&&text[pos]<='z')pos++;
  return text.slice(start,pos);
 }
 function attributes(allowed){
  const attrs=Object.create(null);
  while(spaces()&&text[pos]!=='/'&&text[pos]!=='>'){
   const key=name();
   if(!allowed.includes(key)||key in attrs)return null;
   spaces();
   if(!take('='))return null;
   spaces();
   const quote=text[pos++];
   if(quote!=='"'&&quote!=="'")return null;
   const start=pos;
   while(pos<text.length&&text[pos]!==quote){
    const c=text[pos++];
    if(c<' '||c>'~'||'<&()'.includes(c))return null;
   }
   attrs[key]=text.slice(start,pos);
   if(!take(quote))return null;
  }
  return attrs;
 }
 function pixels(value){
  if(!value)return null;
  const digits=value.endsWith('px')?value.slice(0,-2):value;
  if(!digits.length||digits.length>5)return null;
  for(const c of digits)if(c<'0'||c>'9')return null;
  return Number(digits);
 }
 spaces();
 if(!take('<svg'))return null;
 const root=attributes(['xmlns','width','height']);
 if(root?.xmlns!=='http://www.w3.org/2000/svg')return null;
 const width=pixels(root.width),height=pixels(root.height);
 if(!width||!height)return null;
 if(!take('/>')){
  if(!take('>'))return null;
  spaces();
  while(!take('</svg>')){
   if(!take('<'))return null;
   const tag=name();
   if(!Object.hasOwn(shapes,tag)||!attributes([...shapes[tag],'fill','stroke'])||!take('/>'))return null;
   spaces();
  }
 }
 spaces();
 return pos===text.length?{width,height}:null;
}
module.exports={fixedSvgDimensions};
