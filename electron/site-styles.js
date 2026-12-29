'use strict';
// Site styles «مظهر الموقع»: rules that change how one site looks (hide an element, another font size or colour,
// or the person's own CSS). Kept in the normal profile only, one entry per host, never in a private window.
// Pure data handling: no Electron, no windows, no disk. main.js owns storage, the page layer and the picker.
//
// A rule is
//   { host, subdomains, selector, css, options:{hide,fontSize,textScale,fontFamily,color,background,maxWidth,lineHeight},
//     enabled, createdAt, updatedAt }
// The CSS sent to a page is built from the options and then the person's own CSS (already checked by sanitizeCss).
// Beside the rules the store may hold defaultTextScale: the general text size for every site (0 = the site's own
// size). A rule's own textScale beats it, exactly as a site's dark choice beats the general dark mode.

const MAX_SITES=400;
const MAX_CSS=64*1024;
const MAX_TOTAL_CSS=8*1024*1024;
const MAX_DATA_URL=8*1024;
const MAX_SELECTOR=300;
const FONT_SIZES=[0,12,13,14,15,16,17,18,20,22,24,28,32,40,48];
const LINE_HEIGHTS=[0,1,1.2,1.4,1.5,1.6,1.8,2];
const MAX_WIDTHS=[0,560,640,720,800,900,1024,1200,1440];
// Text size as a percent of the site's own: 0 = no choice here (the general size, then the site's), 100 = an
// explicit choice of the site's own size that still beats a general size.
const TEXT_SCALE_MIN=80,TEXT_SCALE_MAX=150;
// Local fonts only: nothing is downloaded. A family the system does not have falls back to the next one.
const FONTS={
 '':null,
 system:"system-ui,-apple-system,'Segoe UI',Roboto,sans-serif",
 sans:"Arial,'Helvetica Neue',Helvetica,sans-serif",
 serif:"Georgia,'Times New Roman',Times,serif",
 mono:"'Courier New',Courier,monospace",
 tahoma:"Tahoma,'Segoe UI',sans-serif",
 verdana:"Verdana,Geneva,sans-serif",
 'noto-kufi':"'Noto Kufi Arabic','Segoe UI',sans-serif",
 'noto-naskh':"'Noto Naskh Arabic','Times New Roman',serif",
 amiri:"Amiri,'Noto Naskh Arabic',serif",
 cairo:"Cairo,'Noto Kufi Arabic',sans-serif"
};

function parse(url){try{const u=new URL(String(url||''));return u.protocol==='https:'||u.protocol==='http:'?u:null}catch{return null}}
// A host keeps its real name; "www." is the same site as without it.
const hostKey=url=>{const u=parse(url);return u?u.hostname.toLowerCase().replace(/^www\./,'').slice(0,253):''};
const isHostKey=value=>typeof value==='string'&&value.length>0&&value.length<=253&&/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(value)&&!value.includes('..');

// --- CSS checking ---------------------------------------------------------------------------------------------
// The page is never told a rule that could reach the network (a tracking beacon in url()), pull in another sheet
// (@import) or run old script hooks (expression, behavior, -moz-binding). Comments are removed first, and every
// candidate is read again with CSS escapes decoded, so @im\70 ort cannot slip through.
const FORBIDDEN_AT=/@(?:import|charset|namespace|font-face)\b/;
const FORBIDDEN_TOKEN=/(?:expression\s*\(|javascript\s*:|vbscript\s*:|-moz-binding|behavior\s*:|(?:^|[\s;{}])behavior\b)/i;
function stripComments(css){
 let out='',i=0;
 while(i<css.length){
  if(css[i]==='/'&&css[i+1]==='*'){
   const end=css.indexOf('*/',i+2);
   if(end<0)return null;          // an unfinished comment would swallow the rest of the sheet
   out+=' ';i=end+2;continue;
  }
  if(css[i]==='"'||css[i]==="'"){
   const quote=css[i];let j=i+1;
   while(j<css.length){if(css[j]==='\\'){j+=2;continue}if(css[j]===quote)break;if(css[j]==='\n')return null;j++}
   if(j>=css.length)return null;   // an unfinished string
   out+=css.slice(i,j+1);i=j+1;continue;
  }
  out+=css[i++];
 }
 return out;
}
// CSS escapes are how "@imp\6frt" or "u\72l(...)" hide from a plain text check.
function decodeEscapes(css){
 return String(css).replace(/\\([0-9a-fA-F]{1,6}\s?|.)/g,(all,body)=>{
  if(/^[0-9a-fA-F]/.test(body)){
   const hex=body.trim(),code=parseInt(hex,16);
   try{return code>0&&code<=0x10ffff?String.fromCodePoint(code):'\uFFFD'}catch{return '\uFFFD'}
  }
  return body;
 });
}
const isSafeUrl=target=>/^#/.test(target)||(/^data:/i.test(target)&&target.length<=MAX_DATA_URL);
function checkUrls(css){
 const re=/url\s*\(\s*("([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
 let m;
 while((m=re.exec(css))){
  const target=String(m[2]??m[3]??m[4]??'').trim();
  if(!isSafeUrl(target))return false;
 }
 return true;
}
// Returns {ok:true, css} or {ok:false, error} where error is a short code the interface translates:
// 'tooLarge' | 'comment' | 'import' | 'script' | 'externalUrl' | 'dataTooLarge' | 'empty'.
function sanitizeCss(input,{max=MAX_CSS}={}){
 const raw=typeof input==='string'?input:'';
 if(Buffer.byteLength(raw,'utf8')>max)return{ok:false,error:'tooLarge'};
 const stripped=stripComments(raw.replace(/\r\n?/g,'\n'));
 if(stripped===null)return{ok:false,error:'comment'};
 const probe=decodeEscapes(stripped);
 if(FORBIDDEN_AT.test(probe))return{ok:false,error:/@import/i.test(probe)?'import':'import'};
 if(FORBIDDEN_TOKEN.test(probe))return{ok:false,error:'script'};
 if(!checkUrls(probe)){
  const tooBig=/data:/i.test(probe);
  return{ok:false,error:tooBig?'dataTooLarge':'externalUrl'};
 }
 return{ok:true,css:stripped.trim()};
}
const clampInt=(value,list,fallback=0)=>{const n=Number(value);return list.includes(n)?n:fallback};
const normalizeTextScale=value=>{const n=Math.round(Number(value));return Number.isFinite(n)&&n>=TEXT_SCALE_MIN&&n<=TEXT_SCALE_MAX?n:0};
// The general size has no use for an explicit 100: it is stored as 0, so no sheet is made for it.
const normalizeDefaultTextScale=value=>{const n=normalizeTextScale(value);return n===100?0:n};
const defaultTextScaleOf=styles=>normalizeDefaultTextScale(styles&&typeof styles==='object'?styles.defaultTextScale:0);
function selectorOk(sel){
 if(typeof sel!=='string')return false;
 const value=sel.trim();
 if(!value||value.length>MAX_SELECTOR)return false;
 // The selector is placed before "{" in the sheet: anything that could close the rule and start another one is refused.
 return !/[{};@\\<\n\r]/.test(value)&&!/url\s*\(/i.test(value);
}
const COLOR_HEX=/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const cleanColor=value=>{const v=String(value||'').trim();return COLOR_HEX.test(v)?'#'+v.slice(1).toLowerCase():''};
function normalizeOptions(value){
 const raw=value&&typeof value==='object'?value:{};
 return{
  hide:raw.hide===true,
  disableBackdropBlur:raw.disableBackdropBlur===true?true:raw.disableBackdropBlur===false?false:null,
  fontSize:clampInt(raw.fontSize,FONT_SIZES,0),
  textScale:normalizeTextScale(raw.textScale),
  fontFamily:FONTS.hasOwnProperty(String(raw.fontFamily||''))?String(raw.fontFamily||''):'',
  color:cleanColor(raw.color),
  background:cleanColor(raw.background),
  maxWidth:clampInt(raw.maxWidth,MAX_WIDTHS,0),
  lineHeight:clampInt(raw.lineHeight,LINE_HEIGHTS,0)
 };
}
const hasOptions=o=>!!(o&&(o.hide||typeof o.disableBackdropBlur==='boolean'||o.fontSize||o.textScale||o.fontFamily||o.color||o.background||o.maxWidth||o.lineHeight));

// A site sets size and colour on the text itself, so a rule on the target alone changed nothing on most pages
// (body{font-size} on Wikipedia). The text options also name the text inside the target. Icon fonts keep theirs,
// and a new size leaves headings as the site drew them.
const TEXT='p,li,dd,dt,td,th,blockquote,figcaption,a,span,div,label,article,section,main';
// The containers a text size scales. font-size cannot do this alone: a fixed-pixel site keeps its pixels whatever
// the root says, and a relative size flattens the site's own sizes and compounds down the tree. zoom on the text
// containers keeps every size in proportion (headings too) and leaves pictures and layout boxes alone; a text
// container inside another (a paragraph in a list item) compounds once, and bare text in a div or span is left.
const SCALE_TEXT='p,li,dd,dt,td,th,blockquote,figcaption,label,pre,summary,caption,button,h1,h2,h3,h4,h5,h6';
const MORE_TEXT=TEXT+',h1,h2,h3,h4,h5,h6,b,strong,em,small';
const within=(target,tags)=>target+', :is('+target+') :is('+tags+'):not([class*="icon" i],[aria-hidden="true"])';
function cssFromOptions(selector,options){
 const o=normalizeOptions(options),target=selector||'body',decl=[];
 if(o.hide)return target+' { display: none !important; }';
 const sheet=[],text=(tags,line)=>sheet.push(within(target,tags)+' { '+line+' !important; }');
 if(o.fontSize)text(TEXT,'font-size: '+o.fontSize+'px');
 if(o.textScale&&o.textScale!==100)sheet.push(':is('+target+') :is('+SCALE_TEXT+'):not([class*="icon" i],[aria-hidden="true"]) { zoom: '+(o.textScale/100)+' !important; }');
 if(o.fontFamily&&FONTS[o.fontFamily])text(MORE_TEXT,'font-family: '+FONTS[o.fontFamily]);
 if(o.color)text(MORE_TEXT,'color: '+o.color);
 if(o.lineHeight)text(MORE_TEXT,'line-height: '+o.lineHeight);
 if(o.background)decl.push('background-color: '+o.background+' !important;');
 if(o.maxWidth)decl.push('max-width: '+o.maxWidth+'px !important;','margin-left: auto !important;','margin-right: auto !important;');
 if(decl.length)sheet.push(target+' { '+decl.join(' ')+' }');
 return sheet.join('\n');
}

// What a page should get for one address: {css, host, selector} or null. A site with no rule still gets the
// general text size; a rule that is switched off is the site's own choice and blocks the general size too.
function sheetFor(styles,url){
 const rule=ruleFor(styles,url);
 if(rule&&rule.enabled===false)return null;
 if(!rule){
  const scale=defaultTextScaleOf(styles),host=hostKey(url);
  if(!scale||!host)return null;
  return{css:'/* KINAN site text size */\n'+cssFromOptions('',{textScale:scale}),host,selector:'body'};
 }
 const css=cssFor(styles,url);
 return css?{css,host:rule.host,selector:rule.selector||'body'}:null;
}

// --- storage --------------------------------------------------------------------------------------------------
const cleanHost=value=>{const key=String(value||'').trim().toLowerCase().replace(/^\./,'').replace(/^www\./,'');return isHostKey(key)?key:''};
function normalizeRule(host,value,now=Date.now()){
 if(!isHostKey(host)||!value||typeof value!=='object'||Array.isArray(value))return null;
 const css=sanitizeCss(typeof value.css==='string'?value.css:'');
 if(!css.ok&&value.css)return null;                    // a rule saved before this check is dropped, never applied
 const selector=selectorOk(value.selector)?value.selector.trim():'';
 const options=normalizeOptions(value.options);
 if(!selector&&!hasOptions(options)&&!css.css)return null;
 const at=Number.isFinite(value.updatedAt)?value.updatedAt:now;
 const match=value.lastMatch&&Number.isFinite(value.lastMatch.count)
  ?{count:Math.max(0,Math.floor(value.lastMatch.count)),at:Number.isFinite(value.lastMatch.at)?value.lastMatch.at:at}:null;
 return{host,subdomains:value.subdomains===true,selector,css:css.ok?css.css:'',options,lastMatch:match,
  enabled:value.enabled!==false,createdAt:Number.isFinite(value.createdAt)?value.createdAt:at,updatedAt:at};
}
function normalizeStyles(value){
 const sites={},now=Date.now();
 const source=value&&typeof value==='object'&&!Array.isArray(value)?value.sites||value:null;
 const finish=()=>{const out={sites};const scale=defaultTextScaleOf(value);if(scale)out.defaultTextScale=scale;return out};
 if(!source||typeof source!=='object'||Array.isArray(source))return finish();
 let count=0,total=0;
 for(const [rawHost,rule] of Object.entries(source)){
  if(count>=MAX_SITES)break;
  const host=cleanHost(rawHost);if(!host||sites[host])continue;
  const clean=normalizeRule(host,rule,now);if(!clean)continue;
  total+=Buffer.byteLength(clean.css,'utf8');
  if(total>MAX_TOTAL_CSS)break;
  sites[host]=clean;count++;
 }
 return finish();
}
const totalCss=styles=>Object.values(styles?.sites||{}).reduce((sum,r)=>sum+Buffer.byteLength(r.css||'','utf8'),0);

// The rules map of a store value. The profile is normalized once when it is read and on every save, so the
// hot path (a page navigation) does not check every saved sheet again.
function sitesOf(styles){
 if(styles&&typeof styles==='object'&&styles.sites&&typeof styles.sites==='object'&&!Array.isArray(styles.sites))return styles.sites;
 return normalizeStyles(styles).sites;
}
// The rule that applies to an address: the exact host, else the nearest parent host saved for its subdomains.
function ruleFor(styles,url){
 const host=hostKey(url);if(!host)return null;
 const sites=sitesOf(styles);
 if(sites[host])return sites[host];
 const labels=host.split('.');
 for(let i=1;i<labels.length-1;i++){
  const parent=labels.slice(i).join('.');
  const rule=sites[parent];
  if(rule&&rule.subdomains)return rule;
 }
 return null;
}
function cssFor(styles,url){
 const rule=ruleFor(styles,url);
 if(!rule||rule.enabled===false)return'';
 const body=[];const options=rule.options||{};
 if(hasOptions(options))body.push(cssFromOptions(rule.selector,options));
 // The general text size is for the whole page: an element rule must not confine it to that element.
 const general=options.textScale?0:defaultTextScaleOf(styles);
 if(general)body.push(cssFromOptions('',{textScale:general}));
 if(rule.css)body.push(rule.css);
 // Whole-site rendering option, independent of the selected element.
 if(options.disableBackdropBlur===true)body.push('*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}');
 const parts=body.filter(Boolean);
 if(!parts.length)return'';
 return '/* KINAN site styles: '+rule.host+' */\n'+parts.join('\n');
}

// --- editing --------------------------------------------------------------------------------------------------
// Returns {ok:true, styles} or {ok:false, error}; main persists only on ok.
function saveRule(styles,{url,host,selector,css,options,subdomains,enabled,matched,now=Date.now()}={}){
 const current=normalizeStyles(styles);
 const key=cleanHost(host||hostKey(url));
 if(!key)return{ok:false,error:'host'};
 const checked=sanitizeCss(typeof css==='string'?css:'');
 if(!checked.ok)return{ok:false,error:checked.error};
 if(selector!==undefined&&selector!==''&&!selectorOk(selector))return{ok:false,error:'selector'};
 const cleanSelector=selector?String(selector).trim():'';
 const cleanOptions=normalizeOptions(options);
 if(!cleanSelector&&!hasOptions(cleanOptions)&&!checked.css)return{ok:false,error:'empty'};
 const before=current.sites[key];
 const nextCss=Buffer.byteLength(checked.css,'utf8');
 if(!before&&Object.keys(current.sites).length>=MAX_SITES)return{ok:false,error:'limit'};
 if(totalCss(current)-Buffer.byteLength(before?.css||'','utf8')+nextCss>MAX_TOTAL_CSS)return{ok:false,error:'tooLarge'};
 const lastMatch=Number.isFinite(matched)?{count:Math.max(0,Math.floor(matched)),at:now}:(before?before.lastMatch||null:null);
 const rule={host:key,subdomains:subdomains===true,selector:cleanSelector,css:checked.css,options:cleanOptions,lastMatch,
  enabled:enabled===undefined?(before?before.enabled!==false:true):enabled!==false,
  createdAt:before?before.createdAt:now,updatedAt:now};
 const sites={...current.sites,[key]:rule};
 const out={sites};if(current.defaultTextScale)out.defaultTextScale=current.defaultTextScale;
 return{ok:true,style:rule,styles:out};
}
function removeRule(styles,host){
 const current=normalizeStyles(styles),key=cleanHost(host);
 if(!key||!current.sites[key])return null;
 const sites={...current.sites};delete sites[key];
 const out={sites};if(current.defaultTextScale)out.defaultTextScale=current.defaultTextScale;
 return out;
}
function setEnabled(styles,host,on){
 const current=normalizeStyles(styles),key=cleanHost(host),rule=current.sites[key];
 if(!rule)return null;
 const out={sites:{...current.sites,[key]:{...rule,enabled:on!==false,updatedAt:Date.now()}}};
 if(current.defaultTextScale)out.defaultTextScale=current.defaultTextScale;
 return out;
}
// Deleting every rule keeps the general text size: it is a browser choice, not a rule.
function removeAll(styles){
 const out={sites:{}};const scale=defaultTextScaleOf(styles);if(scale)out.defaultTextScale=scale;
 return out;
}
function setDefaultTextScale(styles,value){
 const current=normalizeStyles(styles),scale=normalizeDefaultTextScale(value);
 if(scale)current.defaultTextScale=scale;else delete current.defaultTextScale;
 return current;
}
function countStyles(styles){return Object.keys(sitesOf(styles)).length}

function summary(rule){
 const options=rule.options||{};
 return{host:rule.host,subdomains:rule.subdomains,selector:rule.selector,enabled:rule.enabled!==false,lastMatch:rule.lastMatch||null,
  updatedAt:rule.updatedAt,createdAt:rule.createdAt,size:Buffer.byteLength(rule.css||'','utf8'),
  advanced:!!rule.css,options,
  hasStyle:!!rule.selector||hasOptions(options)||!!rule.css};
}
function listStyles(styles,query=''){
 const q=String(query||'').trim().toLowerCase();
 return Object.values(normalizeStyles(styles).sites).map(summary)
  .filter(item=>!q||item.host.includes(q)||item.selector.toLowerCase().includes(q))
  .sort((a,b)=>b.updatedAt-a.updatedAt);
}

// --- export and import ----------------------------------------------------------------------------------------
const FORMAT='kinan-site-styles',VERSION=1;
function exportStyles(styles,{now=Date.now()}={}){
 const current=normalizeStyles(styles);
 const out={format:FORMAT,version:VERSION,createdAt:new Date(now).toISOString(),sites:current.sites};
 if(current.defaultTextScale)out.defaultTextScale=current.defaultTextScale;
 return out;
}
// Restoring only adds or updates the hosts in the file; nothing is removed. Entries that fail the checks are
// counted, never applied: {ok, styles, added, updated, skipped} or {ok:false, error}.
function importStyles(styles,text,{now=Date.now()}={}){
 if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>MAX_TOTAL_CSS+1024*1024)return{ok:false,error:'tooLarge'};
 let data;try{data=JSON.parse(text)}catch{return{ok:false,error:'json'}}
 if(!data||data.format!==FORMAT||data.version!==VERSION||!data.sites||typeof data.sites!=='object'||Array.isArray(data.sites))
  return{ok:false,error:'format'};
 let current=normalizeStyles(styles);
 let added=0,updated=0,skipped=0;
 for(const [rawHost,value] of Object.entries(data.sites)){
  const host=cleanHost(rawHost);
  const clean=host?normalizeRule(host,value,now):null;
  if(!clean){skipped++;continue}
  const existed=!!current.sites[host];
  const saved=saveRule(current,{host,selector:clean.selector,css:clean.css,options:clean.options,
   subdomains:clean.subdomains,enabled:clean.enabled,now});
  if(!saved.ok){skipped++;continue}
  current=saved.styles;
  if(existed)updated++;else added++;
 }
 // A file that carries a general text size restores it with the rules; a file without one leaves it as it is.
 if(data.defaultTextScale!==undefined)current=setDefaultTextScale(current,data.defaultTextScale);
 return{ok:true,styles:current,added,updated,skipped};
}

module.exports={FONTS,hostKey,cleanHost,sanitizeCss,selectorOk,normalizeOptions,normalizeStyles,sitesOf,
 ruleFor,cssFromOptions,sheetFor,saveRule,removeRule,setEnabled,removeAll,normalizeTextScale,
 normalizeDefaultTextScale,defaultTextScaleOf,setDefaultTextScale,countStyles,summary,listStyles,exportStyles,importStyles,
 FORMAT,VERSION};
