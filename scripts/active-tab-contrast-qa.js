'use strict';
// Tab contrast, Design v2 "Flow" (docs/design-v2-spec.md §4). Node only, no Electron: colours are resolved from the
// CSS token formulas themselves. The current tab is the shared indicator (.tab-flow-fill) painted --flow-fill, which is
// the toolbar row's --bar-2; inactive tabs sit on the bars gradient (or --bar-1 fallback).
// Across all shipped palettes, four tint levels, light and the three dark tones, this asserts
// 4.5:1, its close icon (--muted) at 3:1 and an inactive tab's name (--muted) at 4.5:1.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,'ui',f),'utf8').replace(/\r\n/g,'\n');
const system=read('theme-system.css'),tabsCss=read('design-tabs.css'),exp=read('experience-v2.css');
const THEME=require(path.join(root,'ui','theme-preferences.js'));
const TEXT_MIN=4.5,ICON_MIN=3;

// --- colour math (sRGB <-> OKLab/OKLCH), WCAG ratio ---
const lin=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};
const gam=v=>{v=Math.max(0,Math.min(1,v));return 255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055)};
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
function toLab(c){const [r,g,b]=c.map(lin);const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
 return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s]}
function fromLab([L,A,B]){const l=(L+.3963377774*A+.2158037573*B)**3,m=(L-.1055613458*A-.0638541728*B)**3,s=(L-.0894841775*A-1.291485548*B)**3;
 return [4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s].map(gam)}
const lum=c=>.2126*lin(c[0])+.7152*lin(c[1])+.0722*lin(c[2]);
const ratio=(a,b)=>{const x=lum(a),y=lum(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};

// --- CSS formulas: relative/absolute OKLCH and numeric variables ---
function topLevelSplit(text){const out=[];let depth=0,cur='';for(const ch of text){if(ch==='(')depth++;if(ch===')')depth--;if(ch===' '&&!depth){if(cur)out.push(cur);cur=''}else cur+=ch}if(cur)out.push(cur);return out}
function evaluate(expr,env){
 const js=expr.replace(/var\(--([\w-]+)\)/g,(_,name)=>{assert(Number.isFinite(env[name]),'unknown CSS variable: --'+name);return String(env[name])}).replace(/\bcalc\(/g,'(').replace(/\bmin\(/g,'Math.min(').replace(/\bc\b/g,()=>Number(env.c).toFixed(9));
 assert(/^[\d.\s+*\-/(),Mathmin]+$/.test(js),'unsupported token expression: '+expr);
 return Function('return '+js)();
}
function oklch(expr,vars,env){
 const m=expr.match(/^oklch\(from var\(--([\w-]+)\) (.+) h\)$/);
 let L,chroma,h;
 if(m){
  const parts=topLevelSplit(m[2]);assert.equal(parts.length,2,'unsupported relative token formula: '+expr);
  const base=toLab(vars[m[1]]),c=Math.hypot(base[1],base[2]);h=Math.atan2(base[2],base[1]);
  L=evaluate(parts[0],{...env,c});chroma=evaluate(parts[1],{...env,c});
 }else{
  assert(expr.startsWith('oklch(')&&expr.endsWith(')'), 'unsupported token formula: '+expr);
  const parts=topLevelSplit(expr.slice(6,-1));assert.equal(parts.length,3,'unsupported absolute token formula: '+expr);
  [L,chroma,h]=parts.map(p=>evaluate(p,env));h*=Math.PI/180;
 }
 return fromLab([L,chroma*Math.cos(h),chroma*Math.sin(h)]);
}
const token=(block,name)=>{const m=block.match(new RegExp('--'+name+':([^;]+);'));assert(m,'--'+name+' not found');return m[1].trim()};
const blockAfter=(text,marker)=>{const at=text.indexOf(marker);assert(at>=0,'rule not found: '+marker);return text.slice(at,text.indexOf('}',at))};
const light=blockAfter(system,':where(body){'),dark=blockAfter(system,':where(body.dark,body.theme-midnight,body.private-mode){');

// --- the cascade this check models, asserted so a refactor cannot leave the model behind ---
assert(/#tabs\{[^}]*--flow-fill:var\(--bar-2\)/.test(tabsCss),'the flow fill is the toolbar row surface (--bar-2)');
assert(/\.tab-flow-fill\{[^}]*background:var\(--flow-fill\)/.test(tabsCss),'the indicator paints --flow-fill');
assert(/#tabs:not\(\.has-flow\) \.tab\.current\{background:var\(--flow-fill\)\}/.test(tabsCss),'without tab-flow.js the current tab paints the same fill');
assert(/#tabs \.tab\{[^}]*background:transparent[^}]*color:var\(--muted\)/.test(tabsCss),'inactive tabs: no box, --muted ink');
assert(/#tabs \.tab:hover,#tabs \.tab\.current\{color:var\(--text\)\}/.test(tabsCss),'current tab name in --text');
assert(/\.tabstrip \.tabclose\{[^}]*color:var\(--muted\)/.test(exp),'.tabclose rests in --muted');
assert(!/data-look-tabs/.test(tabsCss+read('tab-management.css')),'no alternative tab shapes (one signature shape)');
// The tab gradient switch is gone: no style may still hang on it, and the open tab keeps its one-colour accent rim.
assert(!/look-tab-gradient/.test(tabsCss+read('zen-sheet.css')+read('design-settings.css')),'no style is left for the retired tab gradient');
assert(read('zen-sheet.css').includes('linear-gradient(color-mix(in oklch,var(--accent) 62%,transparent),color-mix(in oklch,var(--accent) 62%,transparent)) border-box!important'),'the open tab keeps its accent rim');

const cap=(marker)=>Number(token(blockAfter(system,marker)+';', 'tint-cap'));
const modes=[['light',light,['standard'],cap('body{--seed:')],['dark',dark,['standard','dim','gray'],cap('body:is(.dark,.theme-midnight,.private-mode){--tint-cap:')]];
const liftFor=tone=>tone==='standard'?0:Number(token(blockAfter(system,'body[data-dark-tone="'+tone+'"]:not(.private-mode){')+';','dark-lift'));
const tints=Object.keys(THEME.TINT_K);
assert(read('zen-sheet.css').includes('var(--bar-stops,var(--tint-bar),var(--tint-bar))'),'chrome uses the palette-defined bars gradient');
const failures=[],report=[];let checks=0;
for(const accent of THEME.colors){
 const {seed,accent:acc}=THEME.colorsOf({accent});
 const vars={seed:hex(seed),'accent-base':hex(acc)};
 for(const [mode,block,tones,cap] of modes)for(const tone of tones)for(const tintName of tints){
  const look={accent,tint:tintName,darkTone:tone},tint=THEME.tintOf(look);
  const env={'tint-k':THEME.TINT_K[tintName],'dark-lift':liftFor(tone),'tint-s':tint.s,'tint-h':tint.h,'tint-c':tint.c,'tint-c-bar':tint.bar,'tint-cap':cap};
  const seen=new Set(),c=n=>{
   assert(!seen.has(n),'cyclic colour token alias: --'+n);seen.add(n);
   const expr=token(block,n),alias=expr.match(/^var\(--([\w-]+)\)$/),rgb=alias?c(alias[1]):oklch(expr,vars,env);seen.delete(n);return rgb;
  };
  const fill=c('bar-2'),row=c('bar-1'),text=c('text'),muted=c('muted');
  const rowStops=THEME.fabricStops(look,mode==='dark').map(hex);
  const r={accent,mode:mode+(tone==='standard'?'':'/'+tone),tint:tintName,name:ratio(text,fill),close:ratio(muted,fill),inactive:Math.min(ratio(muted,row),...rowStops.map(bg=>ratio(muted,bg)))};
  checks+=3;report.push(r);
  if(r.name<TEXT_MIN)failures.push(`${r.mode} ${tintName} ${accent}: current tab name ${r.name}:1 < ${TEXT_MIN}`);
  if(r.close<ICON_MIN)failures.push(`${r.mode} ${tintName} ${accent}: current tab close ${r.close}:1 < ${ICON_MIN}`);
  if(r.inactive<TEXT_MIN)failures.push(`${r.mode} ${tintName} ${accent}: inactive tab name ${r.inactive}:1 < ${TEXT_MIN}`);
 }
}
if(process.argv.includes('--report'))console.table(report);
if(failures.length){console.error('FAIL tab contrast: '+failures.length+' of '+checks+' checks');for(const f of failures)console.error('  '+f);process.exit(1)}
const low=k=>Math.min(...report.map(r=>r[k])).toFixed(2);
console.log('PASS tab contrast (Flow): '+checks+' checks ('+THEME.colors.length+' palettes x 4 tints x light + 3 dark tones): current name >= '+low('name')+':1, close >= '+low('close')+':1, inactive name >= '+low('inactive')+':1.');
