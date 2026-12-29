/* Local wallpaper/contrast pipeline. No image or browsing data leaves this renderer. */
(function(root){
 'use strict';
 const clamp=(v,min,max,fallback)=>{
  if(typeof v!=='number'&&(typeof v!=='string'||!v.trim()))return fallback;
  const n=Number(v);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;
 };
 // theme-preferences.js, in the window (KINAN_THEME) or under node (the checks).
 const THEME=()=>root.KINAN_THEME||(typeof require==='function'?(()=>{try{return require('./theme-preferences.js')}catch{return null}})():null);
 // The plain colour the wallpaper switch used to leave (retired 2026-12-04): like a ready colour's calm solid, it now follows the theme.
 const LEGACY_PLAIN='#e9e6dc';
 const isMute=hex=>{const h=String(hex||'').toLowerCase(),T=THEME();return h===LEGACY_PLAIN||Object.values(T?.SETS||{}).some(set=>String(set.mute).toLowerCase()===h)};
 function normalize(w={}){
  w=w&&typeof w==='object'?w:{};
  // Home's backgrounds (sami, 2026-12-04): the theme gradient (the default), a solid colour, your picture, a folder (the online gallery
  // saves its picture as «image»). The retired kinds open as the theme gradient: abstract art, KINAN's own wash (auto) and a gradient
  // of one named colour (art).
  const mode=['image','color','folder'].includes(w.mode)?w.mode:'gradient';
  const color=/^#[0-9a-f]{6}$/i.test(w.color||'')?w.color:LEGACY_PLAIN;
  return {mode,color,
   // A solid colour is the theme's calm colour (mute, resolved when painted, so it follows the theme) or one you picked (custom).
   // Older profiles have no source: a ready colour's calm solid or the old plain colour becomes mute, any other colour stays yours.
   colorSource:['mute','custom'].includes(w.colorSource)?w.colorSource:isMute(color)?'mute':'custom',
   // The «Wallpapers» switch turned off: Home shows the theme gradient and the tiles rest.
   off:mode==='gradient'&&w.off===true,
   opacity:clamp(w.opacity,0,1,.95),blur:clamp(w.blur,0,28,0),dim:clamp(w.dim,0,.8,.06),
   overlay:clamp(w.overlay,0,.8,.06),fit:['cover','contain'].includes(w.fit)?w.fit:'cover',
   position:['center center','top center','bottom center','left center','right center'].includes(w.position)?w.position:'center center',
   // Wallpaper folder: minutes between images (0 = a new image at each launch), the image shown and when it changed.
   every:[0,15,60,1440].includes(w.every)?w.every:60,folderIndex:Number.isInteger(w.folderIndex)&&w.folderIndex>=0?w.folderIndex:0,
   folderChanged:Number.isFinite(w.folderChanged)&&w.folderChanged>0?w.folderChanged:0};
 }
 let imageData='',folderData='',lastSignature='',lastSource='',generation=0;
 const DATA_IMAGE=/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
 const samples=new Map();
 function sample(src){
  if(samples.has(src))return samples.get(src);
  const result=new Promise(resolve=>{
   const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>resolve(null);image.src=src;
  });samples.set(src,result);return result;
 }
 // Rasterize the browser-owned CSS backdrop and fade at the contrast sampler resolution.
 // No desktop capture, website content, or user wallpaper goes into this image.
 function backdropSample(){
  if(document.body.dataset.lookBackdrop!=='true'||document.body.classList.contains('private-mode')||document.body.classList.contains('kx-high-contrast'))return null;
  const view=document.getElementById('homeView'),backdrop=view?.querySelector('.background');
  const rect=view?.getBoundingClientRect(),fadeRect=backdrop?.getBoundingClientRect();
  if(!rect?.width||!rect.height||!fadeRect||!innerWidth||!innerHeight)return null;
  const sky=getComputedStyle(backdrop,'::before').backgroundImage,fade=getComputedStyle(backdrop,'::after').backgroundImage;
  if(!sky.includes('gradient(')||!fade.includes('gradient(')||/url\(/i.test(sky+fade))return null;
  const xml=v=>v.replace(/[&<"]/g,c=>({'&':'&amp;','<':'&lt;','"':'&quot;'})[c]);
  const box=(x,y,w,h,css)=>'<div style="position:absolute;left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px;background-image:'+xml(css)+'"></div>';
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" preserveAspectRatio="none" viewBox="'+[rect.left,rect.top,rect.width,rect.height].join(' ')+'"><foreignObject width="'+innerWidth+'" height="'+innerHeight+'"><div xmlns="http://www.w3.org/1999/xhtml">'+
   box(0,0,innerWidth,innerHeight,sky)+box(fadeRect.left,fadeRect.top,fadeRect.width,fadeRect.height,fade)+'</div></foreignObject></svg>';
  return new Promise(resolve=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>resolve(null);img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)});
 }
 function luminance(rgb){
  return rgb.map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4)).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 }
 // WCAG 2.1 contrast between two relative luminances, and the AA bar for ordinary text.
 const ratio=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
 const AA=4.5;
 // The two inks the stylesheet puts over a wallpaper: #141821 and #fcfcf7.
 const INK_DARK=luminance([20/255,24/255,33/255]),INK_LIGHT=luminance([252/255,252/255,247/255]);
 function contrastRegions(image,w,home,look,backdrop){
  const view=document.getElementById('homeView');if(!view)return;
  const vr=view.getBoundingClientRect();if(!vr.width||!vr.height)return;
  const c=document.createElement('canvas');c.width=96;c.height=64;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#16252b';ctx.fillRect(0,0,96,64);
  if(backdrop&&image)ctx.drawImage(image,0,0,96,64);
  else if(image){
   const scale=w.fit==='contain'?Math.min(vr.width/image.width,vr.height/image.height):Math.max(vr.width/image.width,vr.height/image.height);
   const iw=image.width*scale,ih=image.height*scale;
   const px=w.position.startsWith('left')?0:w.position.startsWith('right')?1:.5;
   const py=w.position.startsWith('top')?0:w.position.startsWith('bottom')?1:.5;
   ctx.globalAlpha=w.opacity;ctx.drawImage(image,(vr.width-iw)*px/vr.width*96,(vr.height-ih)*py/vr.height*64,iw/vr.width*96,ih/vr.height*64);ctx.globalAlpha=1;
  }else if(w.mode==='color'){
   ctx.globalAlpha=w.opacity;ctx.fillStyle=w.color;ctx.fillRect(0,0,96,64);ctx.globalAlpha=1;
  }else{
   // The theme gradient is fixed to the window: its ramp runs from the top of the window to the bottom, so the card shows
   // the part of it that lies behind the card (vertical, the real wash stops).
   const ramp=washRamp(look),top=-vr.top/vr.height*64,bottom=(innerHeight-vr.top)/vr.height*64;
   if(ramp.length){const g=ctx.createLinearGradient(0,top,0,bottom>top?bottom:top+1);for(const s of ramp)g.addColorStop(Math.max(0,Math.min(1,s.at)),s.color);ctx.fillStyle=g;ctx.fillRect(0,0,96,64)}
  }
  ctx.fillStyle='rgba(0,0,0,'+(1-(1-w.dim)*(1-w.overlay))+')';ctx.fillRect(0,0,96,64);
  let pixels;try{pixels=ctx.getImageData(0,0,96,64).data}catch{return}
  const pick=rect=>{
   const left=Math.max(0,Math.min(95,Math.floor((rect.left-vr.left)/vr.width*96))),right=Math.max(left+1,Math.min(96,Math.ceil((rect.right-vr.left)/vr.width*96)));
   const top=Math.max(0,Math.min(63,Math.floor((rect.top-vr.top)/vr.height*64))),bottom=Math.max(top+1,Math.min(64,Math.ceil((rect.bottom-vr.top)/vr.height*64)));
   const values=[];
   for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const i=(y*96+x)*4;values.push(luminance([pixels[i]/255,pixels[i+1]/255,pixels[i+2]/255]));
   }
   if(!values.length)return{tone:'dark',mixed:false};
   values.sort((a,b)=>a-b);
   // Which ink to use is a contrast question, not a brightness one, but it has to be asked of the region's body and
   // not of its two most extreme pixels: almost every photo holds one near-black and one near-white pixel, so the
   // single darkest and brightest samples used to drag both inks under AA and fog the whole page. The 10th and 90th
   // percentiles describe what the text actually sits on; each ink is judged by the worse of the two (WCAG 2.1
   // ratio) and the one that still reads there wins. Only a region where even the winner falls under AA is marked,
   // and the stylesheet lays a scrim of its own ink's opposite behind just that region.
   const at=q=>values[Math.min(values.length-1,Math.max(0,Math.round(q*(values.length-1))))];
   const lowBody=at(.1),highBody=at(.9);
   const worst=ink=>Math.min(ratio(ink,lowBody),ratio(ink,highBody));
   const dark=worst(INK_DARK),light=worst(INK_LIGHT);
   const chosen=dark>=light?'dark':'light';
   return{tone:chosen,mixed:(chosen==='dark'?dark:light)<AA};
  };
  document.body.dataset.homeTone=pick(vr).tone;
  // The right-rail cards share one tone so they always look like one set.
  const cards=[...view.querySelectorAll('.home-right-rail')].map(node=>[node,node.getBoundingClientRect()]).filter(([,r])=>r.width&&r.height);
  // Themed cards use the theme's ink; floating cards sample the underlying wallpaper.
  const themed=document.body.dataset.kxCard!=='floating';
  const cardState=themed?{tone:document.body.classList.contains('dark')?'light':'dark',mixed:false}:cards.length?pick(cards.reduce((a,[,r])=>({left:Math.min(a.left,r.left),top:Math.min(a.top,r.top),right:Math.max(a.right,r.right),bottom:Math.max(a.bottom,r.bottom)}),{left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity})):null;
  for(const node of view.querySelectorAll('.home-daily,.home-weather,.home-top-sites,.home-right-rail,.home-customize-floating')){
   const rect=node.getBoundingClientRect();if(!rect.width||!rect.height)continue;
   const state=cards.some(([card])=>card===node)?cardState:pick(rect);node.dataset.wallTone=state.tone;node.classList.toggle('home-mixed-region',state.mixed);
  }
 }
 // ---------- The theme gradient (sami, 2026-12-04) ----------
 // Home's «Theme gradient» is not a picture: zen-sheet.css paints the card with the very layers of the Settings page and the bars
 // (var(--wash) fixed, var(--sheet-fill) fixed, var(--page)), so it is the same fabric in window coordinates and follows every
 // colour, the picker's custom gradient included, by itself. washRamp() is the same recipe as opaque colours, for the contrast
 // sampler and the checks: the page under its tinted veil (theme-preferences.js washColors uses the same base), then each wash
 // stop at its own opacity, from the top of the window down.
 const hexMix=(a,b,t)=>'#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)+(parseInt(b.slice(i,i+2),16)-parseInt(a.slice(i,i+2),16))*t).toString(16).padStart(2,'0')).join('');
 function washRamp(look,{dark=typeof document!=='undefined'&&document.body.classList.contains('dark')}={}){
  const T=THEME();if(!T?.washColors||!T.pageColor)return [];
  const base=hexMix(T.pageColor(look,dark),'#ffffff',dark?.08:.66);
  return T.washColors(look,dark,{home:true}).map(stop=>{
   const m=/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\) ([\d.]+)%$/.exec(stop);if(!m)return null;
   const hex='#'+[m[1],m[2],m[3]].map(v=>Number(v).toString(16).padStart(2,'0')).join('');
   return{color:hexMix(base,hex,Number(m[4])),at:Number(m[5])/100};
  }).filter(Boolean);
 }
 // The same wash as one vertical SVG (top of the window to the bottom): what the Customize tile and the checks read.
 function gradientFor(look,options={}){
  const ramp=washRamp(look,options);if(!ramp.length)return '';
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">'+
   ramp.map(s=>'<stop offset="'+s.at+'" stop-color="'+s.color+'"/>').join('')+'</linearGradient></defs><rect width="100" height="100" fill="url(#g)"/></svg>';
  return 'data:image/svg+xml;utf8,'+encodeURIComponent(svg);
 }
 // The solid colour Home paints: the theme's calm colour (resolved now, so it follows a theme change) or the one picked.
 function solidColor(w,look){const T=THEME();return w.colorSource==='mute'&&T?.gradientOf?T.gradientOf(look).mute:w.color}
 function apply(pref){
  // «My colour on Home» paints the theme gradient over the saved wallpaper without touching it; never in high contrast or a private window.
  const mine=!!pref.look?.homeGradient&&!pref.highContrast&&!document.body.classList.contains('private-mode');
  const w=normalize(mine?{mode:'gradient'}:pref.wallpaper),home=pref.home||{},el=document.documentElement.style;
  const src=w.mode==='image'&&imageData?imageData:w.mode==='folder'&&folderData?folderData:'';
  // A picture that is not there (yet) shows the theme gradient, never an empty card.
  const mode=src?w.mode:w.mode==='color'?'color':'gradient',color=mode==='color'?solidColor(w,pref.look):'';
  // A wallpaper image is a data URL of several MB: set it only when it changed.
  const source=src?'url("'+src+'")':mode==='color'?color:'none';
  if(source!==lastSource){lastSource=source;el.setProperty('--wall-source',source)}
  document.body.dataset.wallMode=mode;
  // The theme gradient is always the exact fabric of the bars (no dim, overlay, blur or opacity); a solid colour is the exact
  // colour while its dim, overlay and opacity are the untouched defaults (6%, 6%, 95%).
  const untouched=w.dim===.06&&w.overlay===.06&&w.opacity===.95,clean=mode==='gradient'||mode==='color'&&untouched;
  const shown={...w,mode,color,opacity:clean?1:w.opacity,dim:clean?0:w.dim,overlay:clean?0:w.overlay,blur:mode==='gradient'?0:w.blur};
  if(clean)document.body.dataset.wallClean='true';else delete document.body.dataset.wallClean;
  el.setProperty('--wall-opacity',shown.opacity);el.setProperty('--wall-blur',shown.blur+'px');
  el.setProperty('--wall-position',w.position);el.setProperty('--wall-fit',w.fit);
  el.setProperty('--wall-dim',shown.dim);el.setProperty('--wall-overlay',shown.overlay);
  const l=pref.look||{},signature=JSON.stringify([src?src.length+':'+src.slice(-64):'',shown,home,innerWidth,innerHeight,pref.sites?.length,pref.theme,pref.cardMode,document.body.classList.contains('dark'),
   l.accent,l.customGradient,l.customColor,l.tint,l.darkTone]);
  if(signature===lastSignature)return;
  lastSignature=signature;const token=++generation;
  const backdrop=mode==='gradient'?backdropSample():null;
  (backdrop||(src?sample(src):Promise.resolve(null))).then(image=>{if(token===generation)contrastRegions(image,shown,home,pref.look,!!backdrop)});
 }
 function setImage(data){
  imageData=typeof data==='string'&&DATA_IMAGE.test(data)?data:'';
  if(typeof document!=='undefined')document.documentElement.style.setProperty('--user-wallpaper',imageData?'url("'+imageData+'")':'none');
  lastSignature='';samples.clear();
 }
 // The current image of the wallpaper folder (read and scaled by the main process).
 function setFolderImage(data){folderData=typeof data==='string'&&DATA_IMAGE.test(data)?data:'';lastSignature='';samples.clear()} // the folder rotates: never keep old images
 const api={apply,normalize,setImage,setFolderImage,gradientFor,washRamp,solidColor,backdropSample};root.KINAN_HOME_APPEARANCE=api;
 if(typeof module!=='undefined'&&module.exports)module.exports={normalize,gradientFor,washRamp,solidColor};
})(typeof window==='undefined'?globalThis:window);
