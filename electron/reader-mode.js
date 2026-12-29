'use strict';
// Reader mode. The article is extracted INSIDE the page, in an isolated world (page scripts cannot
// see or change it), with Mozilla Readability; the result passes a strict allowlist there, and is
// shown as a local page whose Content-Security-Policy forbids every script. Even if the allowlist
// missed something, nothing from the site can run in the reader page.
const fs=require('node:fs'),path=require('node:path');
const {escapeHtml}=require('./html-text.js');
require('../ui/kinan-icons.js');

const VENDOR=path.join(__dirname,'vendor','readability');
// The small detector doesn't need the larger extraction library. Share in-flight asset reads, retry on failure.
const sources=new Map();
function vendorSource(name){
 if(!sources.has(name))sources.set(name,fs.promises.readFile(path.join(VENDOR,name),'utf8').catch(error=>{
  sources.delete(name);throw error;
 }));
 return sources.get(name);
}

// Tags kept as they are; anything else is unwrapped (its text kept) or, for DROP, removed whole.
const KEEP=['p','br','hr','h1','h2','h3','h4','h5','h6','ul','ol','li','dl','dt','dd','blockquote','q','cite','pre','code','kbd','samp',
 'em','strong','b','i','u','s','small','sub','sup','mark','abbr','time','span','div','section','article','header','footer','aside',
 'figure','figcaption','img','picture','a','table','thead','tbody','tfoot','tr','th','td','caption','colgroup','col','details','summary'];
const DROP=['script','style','noscript','iframe','frame','frameset','object','embed','applet','form','input','button','select','textarea',
 'option','link','meta','base','svg','math','canvas','template','video','audio','source','track','portal','dialog','slot'];
const ATTRS={'*':['dir','lang','title'],a:['href'],img:['src','alt','width','height'],td:['colspan','rowspan'],th:['colspan','rowspan','scope'],
 col:['span'],colgroup:['span'],time:['datetime'],abbr:['title'],ol:['start','reversed'],li:['value']};

// Keep a DOM prefix rather than chopping serialized HTML inside a tag or entity.
// This runs only for oversized, already-cleaned reader articles.
function boundedReaderHtml(holder,max){
 const original=holder.innerHTML;if(original.length<=max)return original;
 const document=holder.ownerDocument,scratch=document.createElement('div');
 const escapedLength=value=>{scratch.textContent=value;return scratch.innerHTML.length};
 const walker=document.createTreeWalker(holder,5); // SHOW_ELEMENT | SHOW_TEXT
 let remaining=max;
 function removeFollowing(node){
  for(let current=node;current!==holder;current=current.parentNode){
   while(current.nextSibling)current.nextSibling.remove();
  }
 }
 for(let node=walker.nextNode();node;node=walker.nextNode()){
  if(node.nodeType===1){
   const cost=node.cloneNode(false).outerHTML.length; // charge both tags before visiting children
   if(cost<=remaining){remaining-=cost;continue}
   removeFollowing(node);node.remove();break;
  }
  const value=node.nodeValue||'',cost=escapedLength(value);
  if(cost<=remaining){remaining-=cost;continue}
  let low=0,high=Math.min(value.length,remaining);
  while(low<high){
   const middle=Math.ceil((low+high)/2);
   if(escapedLength(value.slice(0,middle))<=remaining)low=middle;else high=middle-1;
  }
  if(low&&/[\uD800-\uDBFF]/.test(value[low-1]))low--;
  node.nodeValue=value.slice(0,low);removeFollowing(node);break;
 }
 const html=holder.innerHTML;
 // Defensive fallback if browser-specific serialization adds bytes we did not count.
 return html.length<=max?html:'';
}

// Runs in the page's isolated world. Returns plain data only.
async function extractionScript(){
 const readability=await vendorSource('Readability.js');
 return '(()=>{'+readability+'\n'+`
 const boundedReaderHtml=${boundedReaderHtml.toString()};
 const KEEP=new Set(${JSON.stringify(KEEP)}),DROP=new Set(${JSON.stringify(DROP)}),ATTRS=${JSON.stringify(ATTRS)};
 const safeUrl=(value,images)=>{try{const u=new URL(value,document.baseURI);
  if(!images&&(u.protocol==='https:'||u.protocol==='http:'))return u.href;
  if(!images&&u.protocol==='mailto:')return u.href;
  if(images&&u.protocol==='data:'&&/^data:image\\/(png|jpe?g|gif|webp|avif);/i.test(value))return value;
 }catch{}return ''};
 function clean(node){for(const child of [...node.childNodes])handle(child)}
 function handle(child){
  if(child.nodeType===8){child.remove();return}
  if(child.nodeType!==1)return;
  const tag=child.localName;
  if(DROP.has(tag)){child.remove();return}
  // A <picture> becomes its <img>; its <source> choices are dropped.
  if(tag==='picture'){const img=child.querySelector('img');if(!img){child.remove();return}child.replaceWith(img);handle(img);return}
  if(!KEEP.has(tag)){clean(child);child.replaceWith(...child.childNodes);return}
  const allowed=new Set([...(ATTRS['*']||[]),...(ATTRS[tag]||[])]);
  for(const attr of [...child.attributes]){
   const name=attr.name.toLowerCase();
   if(!allowed.has(name)){child.removeAttribute(attr.name);continue}
   if(name==='href'||name==='src'){const v=safeUrl(attr.value,name==='src');if(v)child.setAttribute(name,v);else child.removeAttribute(attr.name)}
   else if(attr.value.length>500)child.removeAttribute(attr.name);
  }
  if(tag==='img'){
   if(!child.getAttribute('src')){const alt=(child.getAttribute('alt')||'').slice(0,500);if(alt)child.replaceWith(document.createTextNode(alt));else child.remove();return}
   child.setAttribute('loading','lazy');child.setAttribute('referrerpolicy','no-referrer');
  }
  if(tag==='a'&&child.hasAttribute('href'))child.setAttribute('rel','noopener noreferrer');
  clean(child);
 }
 try{
  const article=new Readability(document.cloneNode(true),{charThreshold:400,keepClasses:false}).parse();
  if(!article||!article.content)return null;
  const box=document.createElement('template');box.innerHTML=article.content;clean(box.content);
  const holder=document.createElement('div');holder.append(box.content.cloneNode(true));
  // Embedded photos can consume the whole navigation budget before the first paragraph.
  if(holder.innerHTML.length>250000){
   for(const image of holder.querySelectorAll('img[src^="data:" i]'))image.remove();
  }
  const html=boundedReaderHtml(holder,3000000),text=(holder.textContent||'').trim();
  if(!html||text.length<200&&!(text.length>=60&&document.querySelector('article')))return null;
  return{title:String(article.title||document.title||'').slice(0,300),byline:String(article.byline||'').slice(0,200),
   siteName:String(article.siteName||location.hostname||'').slice(0,120),excerpt:String(article.excerpt||'').slice(0,400),
   lang:String(article.lang||document.documentElement.lang||'').slice(0,20),dir:article.dir==='rtl'||article.dir==='ltr'?article.dir:'',
   words:text.split(/\\s+/).filter(Boolean).length,html};
 }catch(error){return null}
})()`;
}
// Runs in the isolated world after a page loads: is this an article?
async function readerableScript(){
 const readerable=await vendorSource('Readability-readerable.js');
 return '(()=>{'+readerable+'\ntry{if(isProbablyReaderable(document,{minContentLength:140,minScore:20}))return true;const articles=document.querySelectorAll("article");return articles.length===1&&articles[0].innerText.trim().length>=60}catch{return false}})()';
}

const THEMES={light:['#ffffff','#1d2129','#5b616b','#0b6e85','#e6e8ec'],sepia:['#f6efe1','#3b3024','#6f6150','#8a4b16','#e4d8c2'],dark:['#17191d','#e3e5e8','#9aa1ab','#6cc3d6','#2b2f36']};
const WIDTHS={narrow:'34em',normal:'40em',wide:'50em'};
function normalizePrefs(value){
 const v=value&&typeof value==='object'?value:{};
 return{size:Number.isInteger(v.size)&&v.size>=14&&v.size<=30?v.size:19,width:Object.hasOwn(WIDTHS,v.width)?v.width:'normal',
  theme:Object.hasOwn(THEMES,v.theme)?v.theme:'light',font:v.font==='serif'?'serif':'sans'};
}
// CSS variables for the chosen look; inserted again when the user changes a setting.
function prefsCss(prefs){
 const p=normalizePrefs(prefs),[bg,fg,muted,link,line]=THEMES[p.theme];
 return ':root{--rd-bg:'+bg+';--rd-fg:'+fg+';--rd-muted:'+muted+';--rd-link:'+link+';--rd-line:'+line+';--rd-size:'+p.size+'px;--rd-width:'+WIDTHS[p.width]+';'+
  '--rd-font:'+(p.font==='serif'?'"Amiri","Noto Naskh Arabic","Georgia","Times New Roman",serif':'"Segoe UI","Noto Sans Arabic","Tahoma",system-ui,sans-serif')+'}';
}
// The «أبرز الجمل» chip above the title (owner 2026-12-11) is a plain link to this reserved address (.invalid never
// resolves): the reader page runs no script, so the tab's will-navigate (tabs-controller.js) cancels the navigation
// and asks the window to run the summary. Nothing is loaded, the page does not move and its history is untouched.
const SUMMARY_URL='https://kinan-reader.invalid/summary';
const CSP="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";

// The reading time in the language's plural form (audit 2026-12-06): labels.minutes is {one,two,few,other} (Intl plural
// categories; Arabic: 1, 2, 3-10, and 11 and more in «other»), or one plain string; {n} / {العدد} is the number.
function minutesText(minutes,labels){
 const m=labels?.minutes,fill=text=>String(text||'{n}').replace(/\{(n|العدد)\}/g,String(minutes));
 if(!m||typeof m!=='object')return fill(m);
 let category='other';try{category=new Intl.PluralRules(labels.lang==='en'?'en':'ar').select(minutes)}catch{}
 return fill(m[category]||m.other);
}
function renderDocument({article,url,prefs,labels}){
 const a=article||{},minutes=Math.max(1,Math.round((Number(a.words)||0)/200));
 const dir=a.dir||(/^(ar|fa|ur|he|ps|ku)\b/i.test(a.lang||'')?'rtl':'ltr');
 let host='';try{host=new URL(url).hostname}catch{}
 return '<!doctype html><html lang="'+escapeHtml(a.lang||'')+'" dir="'+dir+'"><head><meta charset="utf-8">'+
  '<meta http-equiv="Content-Security-Policy" content="'+CSP+'"><meta name="referrer" content="no-referrer">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeHtml(a.title||host)+'</title>'+
  '<style id="kinan-reader-prefs">'+prefsCss(prefs)+'</style><style>'+
  'html{background:var(--rd-bg);color:var(--rd-fg)}body{margin:0;padding:48px 20px 96px;font:var(--rd-size)/1.85 var(--rd-font);'+
  'font-size:var(--rd-size);font-family:var(--rd-font);-webkit-font-smoothing:antialiased}'+
  'main{max-width:var(--rd-width);margin:0 auto}header{border-bottom:1px solid var(--rd-line);padding-bottom:18px;margin-bottom:28px}'+
  '.site{font-size:.72em;color:var(--rd-muted);letter-spacing:.02em}h1.title{font-size:1.75em;line-height:1.3;margin:.35em 0 .4em}'+
  '.meta{font-size:.72em;color:var(--rd-muted);display:flex;gap:.9em;flex-wrap:wrap}.meta a{color:var(--rd-link)}'+
  'article img{max-width:100%;height:auto;border-radius:6px;display:block;margin:1.2em auto}figure{margin:1.4em 0}figcaption{font-size:.75em;color:var(--rd-muted);text-align:center}'+
  'a{color:var(--rd-link)}a:not([href]){color:inherit;text-decoration:none}h2,h3,h4{line-height:1.35;margin:1.6em 0 .5em}p{margin:0 0 1.05em}blockquote{margin:1.2em 0;padding:.2em 1em;border-inline-start:3px solid var(--rd-line);color:var(--rd-muted)}'+
  'pre{overflow:auto;padding:12px;border-radius:8px;background:color-mix(in srgb,var(--rd-fg) 7%,transparent);font-size:.8em;direction:ltr;text-align:left}'+
  'code{font-size:.88em}table{border-collapse:collapse;max-width:100%;display:block;overflow:auto;font-size:.85em}td,th{border:1px solid var(--rd-line);padding:6px 8px}'+
  'hr{border:0;border-top:1px solid var(--rd-line);margin:2em 0}@media print{body{padding:0}html{background:#fff;color:#000}}'+
  // «أبرز الجمل» (owner 2026-12-11, item 16): the article's own sentences, picked on this device; filled by main
  // through summaryScript() in an isolated world (this page runs no script of its own).
  '.reader-summary{margin:0 0 28px;padding:16px 18px;border:1px solid var(--rd-line);border-radius:12px;background:color-mix(in srgb,var(--rd-fg) 4%,transparent)}'+
  '.reader-summary[hidden]{display:none}.reader-summary h2{font-size:.82em;margin:0 0 .3em}.reader-summary .rs-note{font-size:.68em;color:var(--rd-muted);margin:0 0 .7em}'+
  '.reader-summary ol{margin:0;padding-inline-start:1.3em}.reader-summary li{margin:0 0 .45em;font-size:.9em}.reader-summary .rs-state{font-size:.75em;color:var(--rd-muted);margin:0}'+
  // «أبرز الجمل» as a labelled chip above the title (owner 2026-12-11, the chip of mockup C), seen without opening Aa.
  // In the reader's own accent (its link colour), so it follows the light, sepia and dark looks with readable contrast.
  '.rd-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}'+
  '.rd-chip{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:34px;gap:7px;padding:6px 12px;border:1px solid color-mix(in srgb,var(--rd-link) 40%,transparent);border-radius:calc(9px * var(--r-k,1));'+
  'background:color-mix(in srgb,var(--rd-link) 10%,var(--rd-bg));color:var(--rd-link);font:600 13px/1.5 var(--rd-ui,"Segoe UI",Tahoma,sans-serif);text-decoration:none;cursor:pointer}'+
  '.rd-chip svg{flex:0 0 auto}.rd-chip .ki-tone{fill:currentColor;opacity:.35}.rd-chip:hover{background:color-mix(in srgb,var(--rd-link) 18%,var(--rd-bg))}'+
  '.rd-chip:focus-visible{outline:2px solid var(--rd-link);outline-offset:2px}@media print{.rd-chip{display:none}}'+
  '</style></head><body><main><header><div class="rd-top">'+
  (labels?.summarize?'<a class="rd-chip" href="'+SUMMARY_URL+'" data-reader-summary-chip>'+globalThis.KinanIcons.svg('summarize',{size:18})+escapeHtml(labels.summarize)+'</a>':'')+
  '<div class="site">'+escapeHtml(a.siteName||host)+'</div></div><h1 class="title">'+escapeHtml(a.title||host)+'</h1>'+
  '<div class="meta">'+(a.byline?'<span>'+escapeHtml(a.byline)+'</span>':'')+'<span>'+escapeHtml(minutesText(minutes,labels))+'</span>'+
  '<a href="'+escapeHtml(url)+'">'+escapeHtml(labels?.original||'Original page')+'</a></div></header>'+
  '<aside id="reader-summary" class="reader-summary" role="region" aria-live="polite" hidden><h2 class="rs-title"></h2><p class="rs-note"></p><p class="rs-state"></p><ol class="rs-list"></ol></aside>'+
  '<article>'+String(a.html||'')+'</article></main></body></html>';
}
// The reader page's summary panel as one state: {state:'running'|'done'|'message'|'hidden', title, note, text,
// sentences}. Text only (textContent), so nothing the article said can become markup here.
function summaryScript(view){
 return '(()=>{const v='+JSON.stringify(view||{})+';const box=document.getElementById("reader-summary");if(!box)return false;'+
  'if(v.state==="hidden"){box.hidden=true;return true}'+
  'box.querySelector(".rs-title").textContent=v.title||"";box.querySelector(".rs-note").textContent=v.note||"";'+
  'const st=box.querySelector(".rs-state"),list=box.querySelector(".rs-list");st.textContent=v.text||"";st.hidden=!v.text;list.replaceChildren();'+
  'for(const s of v.sentences||[]){const li=document.createElement("li");li.textContent=s;li.dir="auto";list.append(li)}list.hidden=!(v.sentences||[]).length;'+
  'box.dataset.state=v.state||"";box.hidden=false;if(v.state==="running"||v.reveal)box.scrollIntoView({block:"nearest"});return true})()';
}
// The article's text for the summarizer: the reader page's own article, read as plain text.
const ARTICLE_TEXT_SCRIPT='(()=>{const a=document.querySelector("main article");return a?String(a.innerText||""):""})()';

module.exports={SUMMARY_URL,extractionScript,readerableScript,renderDocument,summaryScript,ARTICLE_TEXT_SCRIPT,normalizePrefs,prefsCss,CSP,KEEP,DROP,ATTRS};
