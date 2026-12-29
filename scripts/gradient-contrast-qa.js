'use strict';
// Gradient controls, the shell wash and the surface tint (sami, 2026-11-25).
//  - Text on every gradient button: one ink (white or near-black) reaches 4.5:1 against BOTH ends of the colour's gradient, in
//    light and in dark (the ink is chosen from the stops alone, so brightness cannot change it), for all 15 colours and customs.
//  - The shell wash keeps the bar icon ink at >= 5:1 on every stop, light and dark, at every tint level.
//  - Four tint levels (none, soft, medium, strong): windows and surfaces tinted exactly as before (--tint-k), bars always the
//    set's soft gradient in equal steps; calm-but-coloured muted wallpapers.
//  - The shell recipe: one surface for top bar / rail / side panel, scrims only over the page, toggles without box or outline.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const T=require('../ui/theme-preferences.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..','ui',f),'utf8').replace(/\r\n/g,'\n');

const customs=[['#ff7a59','#c13a8c','#4a2aa8'],['#fff7cc'],['#101418','#2a2f36'],['#ffffff','#e8e8e8','#cfcfcf'],['#00ffd0','#0044ff'],['#7a7a7a'],['#e6194b','#3cb44b','#4363d8'],['#fafafa','#111111']];
const sets=[...T.colors.map(id=>[id,T.gradientOf({accent:id}).stops]),...customs.map((c,i)=>['custom'+i,c])];
let checks=0;
for(const [name,stops] of sets){
 const b=T.buttonGradient(stops);
 assert([ '#ffffff','#14181c' ].includes(b.ink),name+': ink is white or near-black');
 for(const end of [b.a,b.b]){checks++;assert(T.contrast(end,b.ink)>=4.5,name+': gradient end '+end+' with ink '+b.ink+' = '+T.contrast(end,b.ink).toFixed(2)+' < 4.5')}
}

// The shell wash is one fabric (ي4; it replaces the 2026-11-26 «every stop wears the first colour's hue» rule): the chosen
// points themselves from the top down, blended by KINAN_THEME.ramp, each stop only as opaque as the bar ink allows.
const ink={light:'#4d4a5e',dark:'#c5cbd2'};
const rgbOf=hex=>[1,3,5].map(k=>parseInt(hex.slice(k,k+2),16)),hexOf=c=>'#'+c.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
const mix=(a,b,t)=>hexOf(rgbOf(a).map((v,k)=>v+(rgbOf(b)[k]-v)*t));
const oklab=hex=>{const [r,g,b]=rgbOf(hex).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});
 const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
 const A=1.9779984951*l-2.4285922050*m+.4505937099*s,B=.0259040371*l+.7827717662*m-.8086757660*s;return{C:Math.hypot(A,B),h:(Math.atan2(B,A)*180/Math.PI+360)%360}};
const oklchHex=(L,C,h)=>{const A=C*Math.cos(h*Math.PI/180),B=C*Math.sin(h*Math.PI/180),p=[L+.3963377774*A+.2158037573*B,L-.1055613458*A-.0638541728*B,L-.0894841775*A-1.2914855480*B].map(v=>v**3);
 return hexOf([4.0767416621*p[0]-3.3077115913*p[1]+.2309699292*p[2],-1.2684380046*p[0]+2.6097574011*p[1]-.3413193965*p[2],-.0041960863*p[0]-.7034186147*p[1]+1.7076147010*p[2]].map(v=>{v=Math.min(1,Math.max(0,v));return 255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055)}))};
// CIEDE2000 between two hex colours (equal-step checks of the tint levels).
const lab=hex=>{const [r,g,b]=rgbOf(hex).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}),f=t=>t>.008856?Math.cbrt(t):7.787*t+16/116;
   const X=f((r*.4124+g*.3576+b*.1805)/.95047),Y=f(r*.2126+g*.7152+b*.0722),Z=f((r*.0193+g*.1192+b*.9505)/1.08883);return[116*Y-16,500*(X-Y),200*(Y-Z)]};
  const de=(p,q)=>{const [L1,a1,b1]=Array.isArray(p)?p:lab(p),[L2,a2,b2]=Array.isArray(q)?q:lab(q),d=Math.PI/180,Cb=(Math.hypot(a1,b1)+Math.hypot(a2,b2))/2,G=.5*(1-Math.sqrt(Cb**7/(Cb**7+25**7)));
   const A1=a1*(1+G),A2=a2*(1+G),c1=Math.hypot(A1,b1),c2=Math.hypot(A2,b2),h1=(Math.atan2(b1,A1)/d+360)%360,h2=(Math.atan2(b2,A2)/d+360)%360;
   let dh=c1*c2?h2-h1:0;if(dh>180)dh-=360;else if(dh<-180)dh+=360;const dH=2*Math.sqrt(c1*c2)*Math.sin(dh/2*d),Lb=(L1+L2)/2,cb=(c1+c2)/2;
   let hb=h1+h2;if(c1*c2){if(Math.abs(h1-h2)>180)hb+=hb<360?360:-360;hb/=2}
   const TT=1-.17*Math.cos((hb-30)*d)+.24*Math.cos(2*hb*d)+.32*Math.cos((3*hb+6)*d)-.2*Math.cos((4*hb-63)*d),dT=30*Math.exp(-(((hb-275)/25)**2)),RC=2*Math.sqrt(cb**7/(cb**7+25**7));
   const SL=1+.015*(Lb-50)**2/Math.sqrt(20+(Lb-50)**2),SC=1+.045*cb,SH=1+.015*cb*TT,RT=-Math.sin(2*dT*d)*RC;
   return Math.sqrt(((L2-L1)/SL)**2+((c2-c1)/SC)**2+(dH/SH)**2+RT*((c2-c1)/SC)*(dH/SH))};
const parseWash=list=>list.map(c=>{const m=String(c).match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\) ([\d.]+)%$/);assert(m,'wash stop format: '+c);
 return{hex:hexOf([+m[1],+m[2],+m[3]]),a:+m[4],at:+m[5]/100}});
// What CSS paints at a height: premultiplied interpolation, so the paint colour is weighted by the two opacities.
const paint=(list,at)=>{let i=1;while(i<list.length-1&&list[i].at<at)i++;const p=list[i-1],q=list[i],t=(at-p.at)/(q.at-p.at),a=p.a+(q.a-p.a)*t;
 return{a,hex:a?hexOf(rgbOf(p.hex).map((v,k)=>(v*p.a*(1-t)+rgbOf(q.hex)[k]*q.a*t)/a)):p.hex}};
const washSets=[...sets,['custom-reported',['#6797d6','#b0c1d6','#b0d6a3']],['custom-blue-amber',['#3f74d1','#ffc56a']],['custom-blue-amber-rose',['#3f74d1','#ffc56a','#bf3060']],
 ['custom-violet-green',['#9479ec','#9fd46e']],['custom-black',['#000000']],['custom-white',['#ffffff']],['custom-yellow',['#ffff00']],['custom-white-black',['#ffffff','#000000']]];
for(const [name,stops] of washSets)for(const dark of [false,true])for(const tint of ['none','soft','medium','strong']){
 const look=name.startsWith('custom')?{accent:'custom',customColor:stops[0],customGradient:stops,tint}:{accent:name,tint},label=name+' '+(dark?'dark':'light')+' '+tint;
 const wash=parseWash(T.washColors(look,dark)),drawn=T.ramp([...T.gradientOf(look).stops]);
 assert.deepEqual(wash.map(s=>s.hex),drawn.map(s=>s[0].toLowerCase()),label+': the wash paints the chosen points and KINAN\'s blend between them, nothing else');
 // The gradient starts to show at the very top (sami, 2026-11-27): spread evenly over the window, the bars (its top tenth) got
 // under a tenth of it and read as flat. By a tenth of the height the wash has run at least a quarter of its way.
 {const k=wash.findIndex(s=>s.at>=.1),p=wash[k-1],q=wash[k],run=(k-1+(.1-p.at)/(q.at-p.at))/(wash.length-1);checks++;
  assert(wash.length<3||run>=.25,label+': the top tenth of the window shows only '+Math.round(run*100)+'% of the gradient')}
 wash.forEach((s,i)=>{assert(Math.abs(s.at-drawn[i][1]**2)<.001,label+': position of stop '+i);assert(tint==='none'?s.a===0:s.a>0&&s.a<=.62,label+': opacity '+s.a)});
 // The window fabric (Settings, Bookmarks, the PDF editor, Home's «theme gradient»; --wash-sky) keeps its tint as before
 // (owner 2026-12-22): at «none» it is clear, the grey page and veil alone.
 if(tint==='none'){checks++;assert(wash.every(s=>s.a===0),label+': tint «none» leaves no colour in the window fabric')}
 assert.equal(wash[0].hex,stops[0].toLowerCase(),label+': the top wears the first colour');
 const base=mix(T.pageColor(look,dark),'#ffffff',dark?.08:.66);
 for(let k=0;k<=32;k++){const c=paint(wash,k/32);checks++;const on=mix(base,c.hex,c.a);
  assert(T.contrast(on,ink[dark?'dark':'light'])>=5,label+' at '+(k/32).toFixed(2)+': ink on the washed bar = '+T.contrast(on,ink[dark?'dark':'light']).toFixed(2))}
 // Focus review: between two chosen colours the paint never dulls to grey and never leaves the short way between their hues.
 const points=T.gradientOf(look).stops;
 for(let s=0;s+1<points.length;s++){const a=oklab(points[s]),b=oklab(points[s+1]);if(a.C<.05||b.C<.05)continue;
  const turn=((b.h-a.h+540)%360)-180,floor=.4*Math.min(a.C,b.C);
  for(let k=1;k<32;k++){const m=oklab(paint(wash,((s+k/32)/(points.length-1))**2).hex),along=(((m.h-a.h)*Math.sign(turn))%360+360)%360;checks++;
   assert(m.C>=floor,label+': dull grey in the middle, chroma '+m.C.toFixed(3)+' < '+floor.toFixed(3));
   assert(along<=Math.abs(turn)+8||along>=352,label+': hue '+Math.round(m.h)+' is outside '+Math.round(a.h)+' to '+Math.round(b.h))}}
}
// The fabric's sheet: one --wash from the top down, in both languages, with its own existence (not the button switch);
// none in high contrast or a private window; Settings, Bookmarks and the bars paint the very same layers in window coordinates.
{
 const sheet=read('zen-sheet.css');
 assert(/body\{[^}]*--wash-angle:180deg\}/.test(sheet),'the wash starts at the top');
 assert(!/--wash-angle:(?!180deg)[\d.]+deg/.test(sheet),'no language turns it');
 assert.deepEqual(sheet.match(/[^\n{}]*\{--wash:[^}]*\}/g),['body:not(.kx-high-contrast,.private-mode){--wash:linear-gradient(var(--wash-angle) in oklab,var(--bar-stops,var(--tint-bar),var(--tint-bar)));--wash-sky:linear-gradient(var(--wash-angle),var(--wash-stops,transparent,transparent))}'],'one --wash rule (the bars: a soft gradient from the top, --bar-stops) and the window fabric (--wash-sky), not tied to the button gradient switch');
 assert(/body:is\(\.kx-high-contrast,\.private-mode\)\{--sheet-fill:linear-gradient\((color-mix\([^()]*(?:\([^()]*\))?[^()]*\)),\1\)\}/.test(sheet),'the veil is flat in high contrast and in a private window');
 assert(sheet.includes('body:not(.kx-high-contrast):not(.private-mode) :is(#settingsView,#bookmarkExplorerView){background:var(--wash-sky,linear-gradient(transparent,transparent)) fixed,var(--sheet-fill) fixed,var(--page,var(--surface))!important}'),'Settings and Bookmarks paint the window fabric as before');
 assert(read('pdf-editor/pdf-editor.css').includes('background-image:var(--wash-sky,linear-gradient(transparent,transparent)),var(--sheet-fill,'),'the PDF editor paints the window fabric as Settings does');
 assert(!/#(settingsView|bookmarkExplorerView)\{background:linear-gradient\(color-mix\(in oklch,var\(--page\) 55%/.test(sheet),'no page veil over the fabric');
}
// Four tint levels (owner 2026-12-22, kept as they were); new users start at «none»; every saved level opens as itself.
assert.deepEqual([...T.LOOK.tint[0]],['none','soft','medium','strong']);assert.equal(T.LOOK.tint[1],'none','default is «none»');
for(const lvl of ['none','soft','medium','strong'])assert.equal(T.normalizeLook({tint:lvl}).tint,lvl,lvl+' opens as itself');
assert(T.TINT_K.none===0&&T.TINT_K.soft<T.TINT_K.medium&&T.TINT_K.medium<T.TINT_K.strong);
const sys=read('theme-system.css');
for(const [lvl,k] of Object.entries(T.TINT_K))if(lvl!=='soft')assert(sys.includes('body[data-look-tint="'+lvl+'"]{--tint-k:'+k+'}'),'theme-system.css sets --tint-k for '+lvl);
// Strong tints reach the veil over the bars as well as the surfaces.
assert(/--sheet-white:oklch\(from var\(--seed\)[^;]*var\(--tint-k\)/.test(read('design-v2.css')),'the --sheet-fill veil is tinted by --tint-k');
const lchOf=hex=>{const n=parseInt(hex.slice(1),16),c=[n>>16&255,n>>8&255,n&255].map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});
 const l=Math.cbrt(.4122214708*c[0]+.5363325363*c[1]+.0514459929*c[2]),m=Math.cbrt(.2119034982*c[0]+.6806995451*c[1]+.1073969566*c[2]),q=Math.cbrt(.0883024619*c[0]+.2817188376*c[1]+.6299787005*c[2]);
 const A=1.9779984951*l-2.4285922050*m+.4505937099*q,B=.0259040371*l+.7827717662*m-.8086757660*q;return{L:.2104542553*l+.793617785*m-.0040720468*q,C:Math.hypot(A,B),h:(Math.atan2(B,A)*180/Math.PI+360)%360}};
const LEVELS=['none','soft','medium','strong'];
// Windows and surfaces (owner 2026-12-22): the surface tint stays exactly as it was. Every surface token is the seed's hue
// with its chroma scaled by --tint-k (none 0, soft 1, medium 2.4, strong 5.5), light and dark, and nothing else.
{const roles=['page','chrome','chrome-2','surface','surface-2','surface-3','border','border-strong'];
 for(const role of roles){const found=sys.match(new RegExp('\\n\\s*--'+role+':([^;]*);','g'))||[];checks++;
  assert.equal(found.length,2,role+': one light and one dark token');
  for(const f of found)assert(/oklch\(from var\(--seed\)/.test(f)&&/var\(--tint-k\)/.test(f)&&!/--tint-c|--tint-h|--tint-s/.test(f),role+': the seed\'s hue scaled by --tint-k, as before: '+f.trim())}
 // Colour at the strongest level moves the page by a clear amount (not a trace).
 const chroma=hex=>{const n=parseInt(hex.slice(1),16),c=[n>>16&255,n>>8&255,n&255];return Math.max(...c)-Math.min(...c)};
 const soft=chroma(T.pageColor({accent:'violet',tint:'soft'},false)),strong=chroma(T.pageColor({accent:'violet',tint:'strong'},false));
 assert(strong>=soft+5&&strong>=14,'strong tint visibly colours the page: soft '+soft+' strong '+strong);
 for(const dark of [false,true])assert(lchOf(T.pageColor({accent:'sunsetFire',tint:'none'},dark)).C<.003,'«none» windows are neutral');}

// The bars are never one flat colour (owner 2026-12-21): five points from the top of the window down at one lightness
// per point for every set, level and tone (top a little deeper); a clear lightness run from top to bottom at every level; the
// set's own colour even at «none»; chroma within the level's cap and inside sRGB; the bar icon ink >= 5.2:1 on every point;
// equal visible steps between the four levels.
{const lch=hex=>{const n=parseInt(hex.slice(1),16),c=[n>>16&255,n>>8&255,n&255].map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});
  const l=Math.cbrt(.4122214708*c[0]+.5363325363*c[1]+.0514459929*c[2]),m=Math.cbrt(.2119034982*c[0]+.6806995451*c[1]+.1073969566*c[2]),q=Math.cbrt(.0883024619*c[0]+.2817188376*c[1]+.6299787005*c[2]);
  const A=1.9779984951*l-2.4285922050*m+.4505937099*q,B=.0259040371*l+.7827717662*m-.8086757660*q;return{L:.2104542553*l+.793617785*m-.0040720468*q,C:Math.hypot(A,B),h:(Math.atan2(B,A)*180/Math.PI+360)%360}};
 let n=0;const cap=T.BAR_CAP,steps={};
 for(const dark of [false,true])for(const tone of dark?['standard','dim','gray']:['standard']){const byPoint=[[],[],[],[],[]];
  for(const id of T.colors)for(const tint of LEVELS){const look={accent:id,tint,darkTone:tone},bar=T.fabricStops(look,dark);
   assert.equal(bar.length,5,'five points');const a=lch(T.colorsOf({accent:id}).accent),lift={standard:0,dim:.065,gray:.13}[tone];
   const ink=dark?oklchHex(.84+lift*.6,Math.min(a.C*.3,.07),a.h):oklchHex(.42,Math.min(a.C*.45,.1),a.h);
   bar.forEach((hex,i)=>{const c=lch(hex);byPoint[i].push(c.L);n++;
    assert(T.contrast(hex,ink)>=5.2,id+' '+tint+' '+(dark?'dark '+tone:'light')+' point '+i+': bar icon ink '+T.contrast(hex,ink).toFixed(2)+' < 5.2');
    assert(c.C<=cap[dark?'dark':'light']*T.BAR_STEP[tint]+.003,id+' '+tint+' point '+i+': chroma '+c.C.toFixed(3)+' over the level cap');
    if(tint==='none'&&T.tintOf({accent:id}).bar>.39)assert(i>0||c.C>.008,id+' «none» top: the bars keep the set\'s colour ('+c.C.toFixed(3)+')');
    });
   const run=Math.abs(lch(bar[0]).L-lch(bar[4]).L);assert(run>=.03,id+' '+tint+' '+(dark?'dark':'light')+': the bars run '+run.toFixed(3)+' in lightness from top to bottom (never flat)');
   assert(new Set(bar).size>=4,id+' '+tint+': the bar points differ');
   (steps[(dark?tone:'light')+' '+id]??=[]).push(bar)}
  byPoint.forEach((Ls,i)=>assert(Math.max(...Ls)-Math.min(...Ls)<.006,(dark?'dark '+tone:'light')+' point '+i+': one lightness for every set and level ('+Math.min(...Ls).toFixed(3)+'..'+Math.max(...Ls).toFixed(3)+')'))}
 for(const tone of ['light','standard','dim','gray']){const m=[[],[],[]];
  for(const id of T.colors){if(T.tintOf({accent:id}).bar<.39)continue;const s=steps[tone+' '+id];
   for(let k=0;k<3;k++)m[k].push(s[k].reduce((x,h,i)=>x+de(h,s[k+1][i]),0)/5)}
  const mm=m.map(a=>a.reduce((x,y)=>x+y)/a.length);checks++;
  assert(Math.min(...mm)>=1.8&&Math.max(...mm)/Math.min(...mm)<1.15,tone+': equal visible steps between the four levels on the bars, ΔE '+mm.map(v=>v.toFixed(2)).join(' / '))}
 const z=read('theme-backdrop.css');assert(z.includes('--dusk-bar:var(--bar-low,var(--tint-bar))'),'the sky set\'s Home fade starts from the bars\' lower colour');
 checks+=n;}

// Muted wallpapers: a calm but clearly coloured solid (not a near-white wash).
for(const id of T.colors)assert(T.contrast(T.SETS[id].mute,'#ffffff')>=1.25||id==='pearl'&&T.contrast(T.SETS[id].mute,'#ffffff')>=1.2,'muted wallpaper of '+id+' is not a near-white: '+T.SETS[id].mute);
assert(T.contrast(T.gradientOf({accent:'custom',customGradient:['#c13a8c']}).mute,'#ffffff')>=1.5,'a custom gradient makes a clear calm solid');

// Home's backgrounds (sami, 2026-12-04): «Theme gradient» is the Settings page's own fabric, a solid colour follows the theme
// (mute) or keeps the picked one (custom); abstract art is gone and every retired kind opens as the theme gradient.
const H=require('../ui/home-appearance.js');
for(const old of [{mode:'abstract'},{mode:'abstract',art:'duskSky'},{mode:'auto'},{mode:'gradient',art:'sunsetFire'},{},undefined,{mode:'nope'}]){
 const n=H.normalize(old);assert.equal(n.mode,'gradient',JSON.stringify(old)+' opens as the theme gradient');assert.equal('art' in n,false,'no colour of its own')}
for(const id of T.colors)assert.equal(H.normalize({mode:'color',color:T.SETS[id].mute}).colorSource,'mute',id+': a ready calm colour follows the theme');
assert.equal(H.normalize({mode:'color',color:'#e9e6dc'}).colorSource,'mute','the old plain colour follows the theme');
assert.equal(H.normalize({mode:'color',color:'#336699'}).colorSource,'custom','a picked colour stays');
assert.equal(H.normalize({mode:'color',color:T.SETS.sunsetFire.mute,colorSource:'custom'}).colorSource,'custom','a saved source is kept');
assert.equal(H.solidColor(H.normalize({mode:'color',colorSource:'mute'}),{accent:'duskSky'}),T.SETS.duskSky.mute,'mute is resolved from the theme when painted');
for(const absent of [null,'','   ',false,[]]){
 const w=H.normalize({opacity:absent,blur:absent,dim:absent,overlay:absent});
 assert.deepEqual([w.opacity,w.blur,w.dim,w.overlay],[.95,0,.06,.06],'malformed or empty numeric fields use defaults');
}
assert.equal(H.normalize({opacity:0,dim:'0'}).opacity,0,'explicit zero opacity is preserved');
assert.equal(H.normalize({opacity:0,dim:'0'}).dim,0,'numeric preference strings still work');
assert.equal(H.normalize({mode:'gradient',off:true}).off,true);assert.equal(H.normalize({mode:'color',off:true}).off,false,'off only with the theme gradient');
const home=read('home-appearance.js');
assert(!/artA|artB|abstractArt|artFor|A_SHAPES|wallArt/.test(home),'no abstract art code is left');
assert(/document\.body\.dataset\.wallMode=mode/.test(home)&&!/wallMode=[^;]*'auto'/.test(home),'Home has no «auto» mode any more');
const zenAll=read('zen-sheet.css');
assert(/\[data-wall-mode="gradient"\] \.homeview \.background::before\{\s*background:linear-gradient\(var\(--wash-angle\),var\(--home-wash-stops,var\(--wash-stops,transparent,transparent\)\)\) fixed,var\(--sheet-fill\) fixed,var\(--page,var\(--surface\)\)!important;\s*inset:0!important;filter:none!important;opacity:1!important\}/.test(zenAll),
 'the theme gradient paints the colour\'s own gradient (--home-wash-stops) over the veil and the page, fixed, unfiltered');
assert(/\.homeview \.background:not\(#_\)::after\{[^}]*box-shadow:inset 0 0 0 1px color-mix\(in oklch,var\(--text\) 8%,transparent\)/.test(zenAll),'the page card has its hairline edge in every layout');
const ke=read('kinan-experience.js');
assert(ke.includes('data-kx-wall-set="grad"')&&!ke.includes('data-kx-wall-set="grad:')&&!ke.includes('data-kx-wall-set="abstract"')&&!ke.includes('"art:'),'the gradient tile applies directly; no abstract tile or per-colour gradient panel');
assert(!/#e9e6dc/.test(ke),'the wallpaper switch and «remove wallpaper» never leave a beige');
assert(!read('first-run.js').includes("'abstract'"),'first run offers no abstract art');
// Home's selected gradient survives no surface tint, without colouring Settings or other window surfaces.
for(const accent of T.colors)for(const dark of [false,true]){
 const look={accent,tint:'none'};
 assert(T.washColors(look,dark).every(stop=>stop.includes(' / 0)')),accent+': neutral surface wash');
 assert(T.washColors(look,dark,{home:true}).some(stop=>!stop.includes(' / 0)')),accent+': coloured Home wash');
}
assert(read('zen-sheet.css').includes('var(--home-wash-stops,var(--wash-stops,transparent,transparent))'),'the chosen Home gradient uses the independent stops');
// The sampler's ramp (washRamp, the real wash stops over the page and its veil, top to bottom): one of Home's two inks reads at
// AA on every stop and between them, for every ready and extreme custom colour, light and dark.
{const AA=4.5;let n=0;
 for(const [name,stops] of sets)for(const dark of [false,true]){
  const look=name.startsWith('custom')?{accent:'custom',customColor:stops[0],customGradient:stops}:{accent:name};
  const ramp=H.washRamp(look,{dark});assert(ramp.length>=2,name+': a ramp');
  assert.equal(ramp[0].at,0);assert.equal(ramp[ramp.length-1].at,1);
  for(let i=0;i<ramp.length-1;i++)for(let k=0;k<=4;k++){const c=mix(ramp[i].color,ramp[i+1].color,k/4);n++;
   const best=Math.max(T.contrast(c,'#141821'),T.contrast(c,'#fcfcf7'));assert(best>=AA,name+(dark?' dark':' light')+': Home ink on '+c+' = '+best.toFixed(2))}
  assert(/x1="0" y1="0" x2="0" y2="1"/.test(decodeURIComponent(H.gradientFor(look,{dark}))),name+': the wash runs top to bottom');
 }
 console.log('PASS theme gradient on Home: '+n+' ink checks over the real wash.');
}

// The shell recipe (zen-sheet.css, last).
const zen=read('zen-sheet.css'),tail=zen.slice(zen.indexOf('Polish round'));
assert(/body :is\(#browserChrome,#verticalTabs,#quickSidebar\)\{background-color:var\(--page,var\(--surface\)\)!important;\s*background-image:var\(--wash,[^;]*\),var\(--sheet-fill\)!important;background-attachment:fixed,fixed!important\}/.test(tail),'top bar, rail and side panel share one fixed surface recipe');
assert(/\nbody\{background-color:var\(--page,var\(--surface\)\);background-image:var\(--wash,[^;]*\),var\(--sheet-fill\);background-attachment:fixed,fixed\}/.test(tail),'the body paints the same layers (no pale gap above a side panel)');
assert(/:is\(#dialogRoot,#customizeModal,#confirmRoot\) \.shade\{background:transparent!important\}/.test(tail)&&/\.shade::before\{[^}]*inset:var\(--shell-height,130px\) var\(--dim-r\) 0 var\(--dim-l\)/.test(tail),'every dialog dims only the page rectangle, never the bars');
assert(/\.addon-tile\.is-on\{background:var\(--tile-loaded\)!important;box-shadow:inset 0 0 0 1px var\(--tile-edge\)!important\}/.test(tail)&&/\.addons-launcher \.addon-tile\.is-on \.addon-tile-icon\{color:var\(--accent-text\)\}/.test(tail)&&/\.addons-launcher \.addon-tile:not\(\.is-on\) \.addon-tile-icon\{color:var\(--icon-ink\)\}/.test(tail),'an active toggle is the same tile; only its icon takes the accent');
assert(!/\.addon-tile\.is-on\{[^}]*inset 0 0 0 2px var\(--accent\)/.test(zen.replace(/\n/g,' ').split('Polish round')[1]||''),'no accent outline on an active toggle');
// Soft buttons (owner decision 2026-12-05, scripts/ui-decisions-qa.js): the shell's gradient controls are inked by the accent's own ink.
assert(/--on-accent:contrast-color\(var\(--accent\)\);background-color:var\(--accent\);background-image:var\(--btn-soft\)/.test(tail),'gradient controls take the accent ink on the soft gradient');
// ---------- ي1: one colour source from the chosen points (1–3), checked on what apply() actually writes ----------
{
 const WHITE_INK='#ffffff',DARK_INK='#14181c';
 const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
 const toHex=c=>'#'+c.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
 const chroma=hex=>Math.max(...rgb(hex))-Math.min(...rgb(hex));
 const hue=hex=>{const [r,g,b]=rgb(hex),max=Math.max(r,g,b),d=max-Math.min(r,g,b);return d?((max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4)*60):0};
 const apart=(a,b)=>{const d=Math.abs(a-b)%360;return Math.min(d,360-d)};
 // «Not grey»: 24 of 255 between the channels; below that one 8-bit step already turns the hue by more than 2°.
 const sameHue=(label,got,point)=>{if(chroma(point)<24)return;if(chroma(point)>=60)assert(chroma(got)>=24,label+': '+got+' washed '+point+' out to grey');
  if(chroma(got)>=24)assert(apart(hue(got),hue(point))<=3,label+': '+got+' has hue '+hue(got).toFixed(1)+', its point '+point+' '+hue(point).toFixed(1))};
 // OKLCH of a hex, for the «opposite colours» rule below.
 const oklch=hex=>{const [r,g,b]=rgb(hex).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  const A=1.9779984951*l-2.4285922050*m+.4505937099*s,B=.0259040371*l+.7827717662*m-.8086757660*s;return{C:Math.hypot(A,B),h:(Math.atan2(B,A)*180/Math.PI+360)%360}};
 // The gradient as CSS draws it: «#rrggbb p%, …», interpolated in sRGB.
 const parse=css=>String(css||'').split(',').map(part=>{const m=part.trim().match(/^(#[0-9a-f]{6}) ([\d.]+)%$/);assert(m,'button gradient stop: '+part);return[m[1],Number(m[2])/100]});
 const sample=(list,at)=>{let i=1;while(i<list.length-1&&list[i][1]<at)i++;const [a,p]=list[i-1],[b,q]=list[i],t=(at-p)/(q-p);return toHex(rgb(a).map((v,k)=>v+(rgb(b)[k]-v)*t))};
 const element=()=>{const p={};return{p,style:{setProperty(k,v){p[k]=v},removeProperty(k){delete p[k]}},dataset:{}}};

 const required=[['#3f74d1'],['#9479ec','#9fd46e'],['#3f74d1','#ffc56a','#bf3060'],['#6797d6','#b0c1d6','#b0d6a3'],['#000000'],['#ffffff'],['#ffff00'],
  // focus review: opposite colours, and white with black
  ['#3f74d1','#ffc56a'],['#ffffff','#000000']];
 const looks=[...required.map(points=>[points.join(' '),{accent:'custom',customColor:points[0],customGradient:points},points]),
  ...T.colors.map(id=>[id,{accent:id},T.SETS[id].stops])];
 const modes=[['light','standard',false],['dark','dim',true],['midnight','standard',true]];
 let n=0;
 for(const [name,look,points] of looks)for(const [mode,darkTone,dark] of modes){
  const label=name+' '+mode,el=element();T.apply(el,{...look,darkTone},dark);
  const ink=el.p['--grad-ink'];assert([WHITE_INK,DARK_INK].includes(ink),label+': ink '+ink);
  const css=parse(el.p['--grad-btn']),button=T.buttonGradient(points);
  assert.equal(button.stops.length,points.length===1?2:points.length,label+': one stop per chosen point (two shades for one point)');
  assert.equal(button.ink,ink,label+': apply() writes the gradient of buttonGradient');
  button.stops.forEach((stop,i)=>{
   const at=i/(button.stops.length-1),drawn=css.find(([,p])=>Math.abs(p-at)<.001);
   assert(drawn&&drawn[0]===stop,label+': stop '+stop+' drawn at '+at);
   sameHue(label+' button stop '+i,stop,points[Math.min(i,points.length-1)]);
   n++;assert(T.contrast(stop,ink)>=4.5,label+': stop '+stop+' ink '+T.contrast(stop,ink).toFixed(2))});
  assert.equal(css[0][1],0);assert.equal(css[css.length-1][1],1);
  if(button.stops.length===2&&points.length===1)assert(T.contrast(button.stops[0],button.stops[1])>=1.15,label+': two visibly different shades '+button.stops.join(' '));
  assert.equal(el.p['--grad-a'],button.stops[0]);assert.equal(el.p['--grad-b'],button.stops[button.stops.length-1]);
  for(let k=0;k<=32;k++){const c=sample(css,k/32);n++;assert(T.contrast(c,ink)>=4.5,label+': at '+(k/32).toFixed(2)+' '+c+' ink '+T.contrast(c,ink).toFixed(2))}
  // Accent (icons, borders, selection, current tab): the first point's hue for a custom gradient; for a ready one the
  // stop the set names (its most colourful, theme-preferences.js SETS.accent). Only its brightness moved.
  const accents=look.accent==='custom'?['--accent-base','--accent-custom','--accent-custom-dark','--accent-text-custom','--accent-text-custom-dark']:['--accent-base'];
  for(const token of accents)sameHue(label+' '+token,el.p[token],look.accent==='custom'?points[0]:T.SETS[look.accent].accent);
  if(look.accent==='custom'){n++;assert(T.contrast(el.p['--accent-custom'])>=3&&T.contrast(el.p['--accent-text-custom'])>=4.5,label+': accent on light surfaces');
   assert(T.contrast(el.p['--accent-custom-dark'],'#404040')>=3&&T.contrast(el.p['--accent-text-custom-dark'],'#404040')>=4.5,label+': accent on dark surfaces')}
  else assert(T.contrast(el.p['--accent-base'])>=4.5,label+': preset accent readable on white');
 }

 // Focus review: opposite colours never cross a dull grey, and the blend takes no hue from outside the short way between them.
 for(const points of [['#3f74d1','#ffc56a'],['#3f74d1','#ffc56a','#bf3060'],['#9479ec','#9fd46e']]){
  const css=parse(T.buttonGradient(points).ramp),stops=T.buttonGradient(points).stops;
  for(let s=0;s+1<stops.length;s++){const a=oklch(stops[s]),b=oklch(stops[s+1]),turn=((b.h-a.h+540)%360)-180,floor=.4*Math.min(a.C,b.C);
   for(let k=1;k<32;k++){const at=(s+k/32)/(stops.length-1),m=oklch(sample(css,at));n++;
    assert(m.C>=floor,points.join(' ')+' at '+at.toFixed(2)+': dull grey, chroma '+m.C.toFixed(3)+' < '+floor.toFixed(3));
    const along=(((m.h-a.h)*Math.sign(turn))%360+360)%360;
    assert(along<=Math.abs(turn)+8||along>=352,points.join(' ')+' at '+at.toFixed(2)+': hue '+Math.round(m.h)+' is outside '+Math.round(a.h)+' → '+Math.round(b.h))}}
 }
 // White with black: no ink reaches 4.5:1 on both as picked, so brightness moves and the two stay apart.
 {const b=T.buttonGradient(['#ffffff','#000000']);assert(T.contrast(b.stops[0],b.stops[1])>=1.5,'white and black stay two colours: '+b.stops.join(' '));
  for(const ink of [WHITE_INK,DARK_INK])assert(Math.min(T.contrast('#ffffff',ink),T.contrast('#000000',ink))<4.5)}

 // One source: colorsOf, gradientOf and the buttons read the chosen points; the accent is the first one. The old picker's
 // saved «deepest» accent (a repeat of one of the points) is dropped; a theme pack's own second accent stays.
 const picked=['#3f74d1','#ffc56a','#bf3060'];
 assert.deepEqual([...T.uiColors({accent:'custom',customGradient:picked,customAccent:'#bf3060'}).points],picked);
 assert.equal(T.colorsOf({accent:'custom',customGradient:picked,customAccent:'#bf3060'}).accent,'#3f74d1');
 assert.equal(T.colorsOf({accent:'custom',customGradient:picked,customAccent:'#18879a'}).accent,'#18879a');
 assert.equal(T.uiColors({accent:'firstLight'}).points.length,4);assert.equal(T.uiColors({accent:'steelSky'}).points.length,5);
 assert(!/look\.customAccent=deepest/.test(read('kinan-experience.js')),'the picker no longer makes the deepest point the accent');

 // The sheets: the buttons, switches and checks draw every point; hairlines take the accent.
 assert(!read('design-settings.css').includes('--grad-btn'),'no competing full-spectrum button gradient');
 assert(/--sheet-line:color-mix\(in oklch,var\(--accent\)/.test(read('zen-sheet.css')),'hairlines take the accent');
 // One button recipe from shared variables; no window forces its primary button flat.
 const recipe=read('zen-sheet.css').slice(read('zen-sheet.css').indexOf('One button recipe'));
 for(const name of ['--btn-r','--btn-h','--btn-quiet','--btn-quiet-line','--btn-hover','--btn-press','--btn-off','--btn-danger'])
  assert(new RegExp(name+':').test(recipe)&&recipe.includes('var('+name+')'),'the button recipe defines and uses '+name);
 assert(!/\.kx-translate-hint [^{]*button\.primary\{[^}]*background-image:none/.test(read('zen-sheet.css')),'no window forces its primary button flat');
 console.log('PASS ي1 colour rule: '+n+' checks over '+looks.length+' colour sets x light, dark and midnight.');
}
console.log('PASS gradient controls: '+checks+' contrast checks (button ink >= 4.5:1 on both ends, one fabric: chosen points only, washed bar ink >= 5:1 along it at four tint levels, 16 ready gradients + customs, light and dark), four tint levels (windows as before, bars always coloured in equal visible steps), calm coloured muted wallpapers, shell recipe.');
