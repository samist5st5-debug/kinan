'use strict';
// UI audit S5: no hard-coded colour in the browser's own UI unless it is listed, with a reason, in colour-literals-allow.json.
// Colours that should follow the theme read a CSS variable (var(--x) or var(--x,#fallback)); colours that are fixed on purpose
// (brand logos, file-type badges, media overlays, colour-swatch data, the unthemed floating windows) are listed with why.
// Scanned: ui/*.css, electron/*.css, <style> blocks and style="" attributes in ui/*.html and electron/*.html, and inline
// style strings (style="", .style.x=, cssText) in ui/*.js and electron/*.js. Not colours: custom-property definitions
// (the tokens themselves), var() fallbacks, url(), mask images (only their alpha counts), comments, and dark shadows
// (box-shadow, text-shadow and drop-shadow colours with every channel at or below 64). SVG/canvas illustration data and
// palette tables in JS are data, not styles, and are not scanned.
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const ALLOW_FILE=path.join(__dirname,'colour-literals-allow.json');
const NAMED=['white','black','red','green','blue','yellow','orange','purple','pink','gray','grey','silver','gold','navy','teal','maroon','olive','lime','aqua','fuchsia'];
const COLOUR=new RegExp('#[0-9a-fA-F]{3,8}\\b|\\b(?:rgba?|hsla?)\\([^()]*(?:\\([^()]*\\)[^()]*)*\\)|\\b(?:'+NAMED.join('|')+')\\b','g');
const SHADOW_PROPS=/^(?:-webkit-)?box-shadow$|^text-shadow$|^filter$|^-webkit-filter$/;

function stripFunction(value,name,keepFirstArg){ // removes name(...) (balanced); var(--x,fb) keeps only var(--x)
 let out='',i=0;
 while(i<value.length){
  const at=value.indexOf(name+'(',i);
  if(at<0){out+=value.slice(i);break}
  if(at>0&&/[\w-]/.test(value[at-1])){out+=value.slice(i,at+name.length+1);i=at+name.length+1;continue}
  let depth=0,j=at+name.length,comma=-1;
  for(;j<value.length;j++){const c=value[j];if(c==='(')depth++;else if(c===')'){depth--;if(!depth)break}else if(c===','&&depth===1&&comma<0)comma=j}
  out+=value.slice(i,at)+(keepFirstArg?'var('+value.slice(at+name.length+1,comma<0?j:comma)+')':'');
  i=j+1;
 }
 return out;
}
function channels(colour){
 const c=colour.toLowerCase();
 if(c==='black')return[0,0,0];
 let m=c.match(/^#([0-9a-f]{3,8})$/);
 if(m){let h=m[1];if(h.length<=4)h=h.split('').map(x=>x+x).join('');return[0,2,4].map(k=>parseInt(h.slice(k,k+2),16))}
 m=c.match(/^rgba?\(\s*([\d.]+)%?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?/);
 return m?[+m[1],+m[2],+m[3]]:null;
}
function darkShadow(prop,colour,value){
 if(!SHADOW_PROPS.test(prop))return false;
 if(/^filter$|^-webkit-filter$/.test(prop)&&!/drop-shadow\(/.test(value))return false;
 const ch=channels(colour);return !!ch&&ch.every(v=>v<=64);
}
function scanValue(prop,value,push){
 prop=prop.trim().toLowerCase();
 if(prop.startsWith('--'))return;
 if(/^(?:-webkit-)?mask(?:-image|-border)?$/.test(prop))return;
 if(/^(content|font|font-family|src|quotes|counter-reset|counter-increment|will-change|transition|transition-property|animation|animation-name|grid-template-areas)$/.test(prop))return;
 let v=stripFunction(value,'var',true);
 v=stripFunction(v,'url',false);
 v=v.replace(/"[^"]*"|'[^']*'/g,'');
 for(const m of v.matchAll(COLOUR)){
  const colour=m[0].toLowerCase().replace(/\s+/g,' ');
  if(darkShadow(prop,colour,v))continue;
  push(prop,colour);
 }
}
// A small CSS walker: block selectors on a stack, declarations inside the innermost block.
function scanCss(css,file,lineOffset,hits,contextPrefix){
 css=css.replace(/\/\*[\s\S]*?\*\//g,m=>m.replace(/[^\n]/g,' '));
 const stack=[];let buf='',bufStart=0,line=1;
 const flush=end=>{
  const text=buf;buf='';
  if(!text.trim())return;
  const sel=stack.length?stack[stack.length-1]:'';
  const colon=text.indexOf(':');
  if(colon<0||!stack.length)return;
  const prop=text.slice(0,colon),value=text.slice(colon+1);
  if(!/^\s*-?[\w-]+\s*$/.test(prop))return;
  scanValue(prop,value,(p,colour)=>hits.push({file,line:lineOffset+bufStart,selector:(contextPrefix||'')+sel.replace(/\s+/g,' ').trim(),prop:p,colour}));
 };
 for(let i=0;i<css.length;i++){
  const c=css[i];
  if(c==='\n')line++;
  if(c==='{'){stack.push(buf.trim());buf='';continue}
  if(c==='}'){flush();stack.pop();continue}
  if(c===';'){flush();continue}
  if(!buf.trim()&&c.trim())bufStart=line;
  buf+=c;
 }
}
function lineOf(text,index){return text.slice(0,index).split('\n').length}
function scanInlineStyle(style,file,line,context,hits){
 for(const decl of style.split(';')){const colon=decl.indexOf(':');if(colon<0)continue;
  scanValue(decl.slice(0,colon),decl.slice(colon+1),(prop,colour)=>hits.push({file,line,selector:context,prop,colour}));}
}
function scan(){
 const hits=[];
 const list=dir=>fs.readdirSync(path.join(root,dir)).map(f=>dir+'/'+f);
 const files=[...list('ui'),...list('electron'),...require('./electron-files.js').FOLDERS.flatMap(d=>list('electron/'+d))].filter(f=>/\.(css|html|js)$/.test(f)).sort();
 for(const file of files){
  const text=fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
  if(file.endsWith('.css')){scanCss(text,file,0,hits);continue}
  if(file.endsWith('.html')){
   for(const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g))scanCss(m[1],file,lineOf(text,m.index)-1,hits,'<style> ');
   for(const m of text.matchAll(/\sstyle="([^"]*)"/g))scanInlineStyle(m[1],file,lineOf(text,m.index),'style="'+m[1].slice(0,60)+'"',hits);
   continue;
  }
  // JS: inline style strings only.
  const lines=text.split('\n');
  lines.forEach((src,k)=>{
   for(const m of src.matchAll(/style=\\?["']([^"'\\]*)/g))scanInlineStyle(m[1],file,k+1,src.trim().slice(0,120),hits);
   for(const m of src.matchAll(/\.style\.(\w+)\s*=\s*(['"`])([^'"`]*)\2/g))scanValue(m[1].replace(/[A-Z]/g,x=>'-'+x.toLowerCase()),m[3],(prop,colour)=>hits.push({file,line:k+1,selector:src.trim().slice(0,120),prop,colour}));
   for(const m of src.matchAll(/(?:cssText|textContent)\s*=\s*(['"`])([^'"`]*(?:#[0-9a-fA-F]{3,8}|rgba?\()[^'"`]*)\1/g)){
    if(/textContent/.test(m[0])&&!/[{;]/.test(m[2]))continue;
    const css=m[2];
    if(/\{/.test(css))scanCss(css,file,k,hits,'');else scanInlineStyle(css,file,k+1,src.trim().slice(0,120),hits);
   }
  });
 }
 return hits;
}
function globToRe(g){return new RegExp('^'+g.split('*').map(s=>s.replace(/[.+?^${}()|[\]\\]/g,'\\$&')).join('[^/]*')+'$')}
function check(){
 const allow=JSON.parse(fs.readFileSync(ALLOW_FILE,'utf8'));
 const problems=[];
 allow.forEach((a,i)=>{if(!a.file||!a.reason||a.reason.length<12)problems.push('allow entry '+i+' needs a file and a real reason')});
 const used=new Set(),unlisted=[];
 const hits=scan();
 for(const h of hits){
  const k=allow.findIndex(a=>globToRe(a.file).test(h.file)&&(a.selector==null||h.selector.includes(a.selector))&&(!a.colours||a.colours.map(c=>c.toLowerCase()).includes(h.colour)));
  if(k<0)unlisted.push(h);else used.add(k);
 }
 allow.forEach((a,i)=>{if(!used.has(i))problems.push('stale allow entry (nothing matches it any more, remove it): '+JSON.stringify(a))});
 for(const h of unlisted)problems.push('hard-coded colour '+h.colour+' in '+h.file+':'+h.line+' '+h.prop+' ['+h.selector.slice(0,90)+'] - use a theme variable, or list it with a reason in scripts/colour-literals-allow.json');
 return {hits,unlisted,problems};
}
module.exports={scan,check,scanCss,scanValue};
if(require.main===module){
 // Self-test of the scanner itself, so a broken scanner cannot pass by finding nothing.
 const t=[];scanCss('.a{color:#123456;background:var(--x,#fff);box-shadow:0 1px 2px rgb(0 0 0/.2);--tok:#abc;mask:linear-gradient(#000,transparent)}.b{border:1px solid rgba(255,255,255,.5)}/* white */',
  'self.css',0,t);
 if(t.length!==2||t[0].colour!=='#123456'||t[1].colour!=='rgba(255,255,255,.5)'){console.error('colour scanner self-test failed: '+JSON.stringify(t));process.exit(1)}
 const {hits,unlisted,problems}=check();
 if(problems.length){console.error('Colour literals QA failed ('+problems.length+'):\n - '+problems.join('\n - '));process.exit(1)}
 console.log('Colour literals QA passed: '+hits.length+' fixed colours, all listed with a reason; '+unlisted.length+' unlisted.');
}
