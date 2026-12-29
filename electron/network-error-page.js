'use strict';
const {escapeHtml}=require('./html-text.js');
// KINAN's own failure pages: a site that cannot be reached, a page whose process ended, and a server that answered
// with a bare "404 Not Found" style document (page-actions picks those up from the HTTP status).
//
// One self-contained document. The tab loads it as a data: URL, so the CSP below allows inline CSS only: no script,
// no stylesheet, no font and no request leaves this page. Icons are inline copies of the KINAN icon lines
// (ui/kinan-icons.js, 1.25px on a 24px grid, with the library's soft tone under the line) and the colours are KINAN's
// theme tokens baked per brightness, so the page looks like the browser it appears in instead of Chromium's default.
const HTTP_PAGE_STATUS=Object.freeze([403,404,410,500,502,503,504]);
const STATUS_REASON=Object.freeze({400:'Bad Request',401:'Unauthorized',403:'Forbidden',404:'Not Found',405:'Method Not Allowed',410:'Gone',451:'Unavailable For Legal Reasons',500:'Internal Server Error',502:'Bad Gateway',503:'Service Unavailable',504:'Gateway Timeout'});
const ERROR_CATEGORIES=Object.freeze({
 '-105':'networkErrorDns','-106':'networkErrorOffline','-7':'networkErrorTimeout',
 '-118':'networkErrorTimeout','-102':'networkErrorRefused','-101':'networkErrorRefused',
 '-100':'networkErrorRefused','-109':'networkErrorRefused','-107':'networkErrorTls',
 '-200':'networkErrorTls','-201':'networkErrorTls','-202':'networkErrorTls',
 '-113':'networkErrorTls','-20':'networkErrorBlocked','-22':'networkErrorBlocked'
});
function safeErrorCode(description){
 const code=String(description||'').toUpperCase();
 return /^ERR_[A-Z0-9_]{2,75}$/.test(code)?code:'ERR_FAILED';
}
function categoryForError(errorCode,description){
 const code=Number(errorCode);
 if(ERROR_CATEGORIES[code])return ERROR_CATEGORIES[code];
 const name=safeErrorCode(description);
 if(/CERT|SSL|TLS/.test(name))return 'networkErrorTls';
 if(/NAME_NOT_RESOLVED|DNS/.test(name))return 'networkErrorDns';
 if(/TIMED_OUT/.test(name))return 'networkErrorTimeout';
 if(/CONNECTION|EMPTY_RESPONSE/.test(name))return 'networkErrorRefused';
 if(/INTERNET_DISCONNECTED/.test(name))return 'networkErrorOffline';
 return 'networkErrorGeneric';
}

const isHex=value=>/^#[0-9a-f]{6}$/i.test(String(value||''));

// The line paths of the icons this page can show, copied from the library so the page needs nothing but itself:
// "line|tone", where the tone is the soft shape the library fills under the line.
const ICONS={
 search:'M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0M15.4 15.4 20.5 20.5|M6.3 10.5a4.2 4.2 0 1 0 8.4 0a4.2 4.2 0 1 0-8.4 0',
 lock:'M8 10.5V8a4 4 0 0 1 8 0v2.5M7 10.5h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM12 14.5v2|M8 12.5h8a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z',
 clock:'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M12 7.5V12l3 2|M6.8 12a5.2 5.2 0 1 0 10.4 0a5.2 5.2 0 1 0-10.4 0',
 alert:'M10.3 5.1a2 2 0 0 1 3.4 0l7 12.4a2 2 0 0 1-1.7 3H5a2 2 0 0 1-1.7-3zM12 10v4M12 17.2h.01|M12 10.2 15.6 16.8H8.4z',
 offline:'M2.5 9a15 15 0 0 1 3.8-2.4M10 5.1A15 15 0 0 1 21.5 9M5.3 12.6a10 10 0 0 1 4.3-2.1M15.8 11a10 10 0 0 1 2.9 1.6M8.5 16a5 5 0 0 1 4.4-1.3M12 19.5h.01M3 3l18 18|M7.2 13.9a7.2 7.2 0 0 1 9.6 0L12 19.5z'
};
function icon(name){
 const [line,tone]=ICONS[name].split('|');
 return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
  '<path d="'+line+'"/><path d="'+tone+'" fill="var(--art)" fill-opacity=".16" stroke="none"/></svg>';
}
const KINAN_MARK='<svg viewBox="0 0 120 120" fill="currentColor" aria-hidden="true"><path d="M16 36L38 10V110H16Z"/><path d="M48 60L90 10H116L74 60L116 110H90Z"/></svg>';
const GLOBE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5s1.1-6.1 3.4-8.5z"/></svg>';
const RELOAD='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3.8v4.6h-4.6"/></svg>';
const BACK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12H9M10.5 6 4.5 12l6 6"/></svg>';

// Colours: KINAN's light and dark tokens (ui/theme-system.css) baked, the same values the shell draws with. The
// accent comes from the interface (the chosen colour's accent), so the page follows Settings instead of a fixed blue.
// The two status tones are fixed: amber for "the site is busy", red for "this page stopped".
const LIGHT='--page:#f5f5fb;--surface:#fefeff;--surface-2:#f1f2f8;--border:#d7d8e0;--text:#1a1a1e;--muted:#595a61;--warn:#a95f08;--danger:#c03a52;--shadow:0 14px 34px -18px rgba(40,32,90,.32)';
const DARK='--page:#0e0e11;--surface:#1c1d22;--surface-2:#25262b;--border:#393a40;--text:#eeeef1;--muted:#b6b7bb;--warn:#eab268;--danger:#ff8fa2;--shadow:0 16px 40px -18px rgba(0,0,0,.7)';
// A page told its brightness by the shell (html[data-dark]) never asks the system; one without that attribute follows
// @media (prefers-color-scheme).
const THEME_CSS=`@media(prefers-color-scheme:dark){html:not([data-dark="0"]):not([data-dark="1"]){${DARK}}}
html[data-dark="1"]{${DARK}}`;
const STYLE=`*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
:root{${LIGHT}}
${THEME_CSS}
html{color-scheme:light}
html[data-dark="1"]{color-scheme:dark}
html[data-dark="0"]{color-scheme:light}
body{background:var(--page);color:var(--text);font-family:"Segoe UI Variable","Segoe UI",Tahoma,"Noto Sans Arabic",sans-serif;
 display:flex;align-items:center;justify-content:center;min-height:100vh;padding:clamp(22px,4.5vw,56px);line-height:1.6}
body[data-tone="accent"]{--st:var(--accent)}
body[data-tone="warn"]{--st:var(--warn)}
body[data-tone="danger"]{--st:var(--danger)}
body{--art:color-mix(in oklab,var(--st) 82%,var(--text))}
body::before{content:"";position:fixed;inset:0;pointer-events:none;
 background:radial-gradient(46% 56% at 18% 12%,color-mix(in oklab,var(--st) 15%,transparent),transparent 70%),
            radial-gradient(42% 50% at 88% 96%,color-mix(in oklab,var(--accent) 9%,transparent),transparent 72%)}
main{position:relative;width:min(100%,600px);margin-block:auto}
.kx{display:grid;grid-template-columns:auto minmax(0,1fr);gap:clamp(20px,3.4vw,40px);align-items:center}
.art{position:relative;justify-self:center}
.num{display:block;font-size:clamp(66px,11vw,104px);font-weight:600;line-height:.84;letter-spacing:-.06em;font-variant-numeric:tabular-nums;
 color:color-mix(in oklab,var(--art) 15%,transparent);-webkit-text-stroke:1.6px var(--art)}
.tile{width:86px;height:86px;border-radius:25px;display:grid;place-items:center;color:var(--art);
 border:1px solid color-mix(in oklab,var(--art) 26%,var(--border));background:color-mix(in oklab,var(--art) 10%,var(--surface))}
.tile svg{width:44px;height:44px}
.badge{position:absolute;inset-inline-end:-18px;bottom:-13px;width:40px;height:40px;border-radius:13px;display:grid;place-items:center;
 color:var(--art);background:var(--surface);border:1px solid var(--border);
 box-shadow:0 0 0 3px var(--page),var(--shadow)}
.badge svg{width:19px;height:19px}
.eyebrow{display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:11px;font-weight:600;letter-spacing:.03em;color:var(--muted)}
.eyebrow b{font:600 11px/1 ui-monospace,Consolas,monospace;color:var(--art);background:color-mix(in oklab,var(--art) 12%,transparent);border-radius:6px;padding:4px 7px;direction:ltr}
h1{margin:0 0 8px;font-size:clamp(20px,2.6vw,26px);font-weight:600;letter-spacing:-.02em;line-height:1.32}
.lead{margin:0 0 14px;font-size:14px;line-height:1.85;color:var(--muted);max-width:46ch}
.host{display:inline-flex;align-items:center;gap:7px;direction:ltr;unicode-bidi:isolate;max-width:100%;padding:6px 11px;border-radius:999px;
 background:var(--surface-2);border:1px solid var(--border);color:var(--text);font:600 11.5px/1 ui-monospace,Consolas,monospace;
 overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.host svg{width:12px;height:12px;flex:none;color:var(--muted)}
.actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:18px}
.btn{display:inline-flex;align-items:center;gap:7px;min-height:34px;padding:8px 16px;border-radius:9px;text-decoration:none;font-size:13px;font-weight:600;line-height:1;border:1px solid transparent}
.btn svg{width:15px;height:15px}
.btn.p{background:var(--accent);color:#fff;color:contrast-color(var(--accent));box-shadow:0 12px 24px -14px var(--accent)}
.btn.g{background:var(--surface);border-color:var(--border);color:var(--text)}
.btn:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.hint{margin:16px 0 0;padding-top:12px;border-top:1px solid color-mix(in oklab,var(--border) 75%,transparent);font-size:12px;line-height:1.8;color:var(--muted);max-width:52ch}
.hint b{display:block;margin-bottom:2px;color:var(--text);font-weight:600}
details{margin-top:10px;font-size:11.5px;color:var(--muted)}
summary{cursor:pointer;list-style:none;display:inline-flex;align-items:center;gap:6px;width:max-content}
summary::-webkit-details-marker{display:none}
summary::after{content:"";width:5px;height:5px;border-inline-end:1.25px solid currentColor;border-block-end:1.25px solid currentColor;transform:rotate(45deg) translateY(-1px)}
details[open] summary::after{transform:rotate(-135deg) translateY(-1px)}
details code{display:block;margin-top:7px;direction:ltr;text-align:start;font:11px/1.7 ui-monospace,Consolas,monospace;color:var(--text);opacity:.72;overflow-wrap:anywhere}
.mark{position:fixed;inset-block-end:16px;inset-inline-start:20px;display:flex;align-items:center;gap:5px;color:var(--muted);opacity:.55;font-size:10px;font-weight:700;letter-spacing:.1em}
.mark svg{width:10px;height:10px}
/* The shell's fabric and button recipe, from the variables pageLook() writes on <html> (absent in a private window and in
   high contrast): the same veil over the theme's page colour, and the ink washColors was measured with. */
html[data-wash]{--veil:rgb(255 255 255 / .66);--muted:#4d4a5e}
html[data-wash][data-dark="1"]{--veil:rgb(255 255 255 / .08);--muted:#c5cbd2}
html[data-wash] body{background:linear-gradient(180deg,var(--wash-stops)) fixed,linear-gradient(var(--veil),var(--veil)) fixed,var(--page)}
html[data-wash] body::before{display:none}
html[data-wash] .mark{opacity:1}
html[data-wash] .eyebrow b{background:var(--surface);color:color-mix(in oklab,var(--art) 55%,var(--text))}
/* The shell's soft button (zen-sheet.css, owner decision 2026-12-05): two stops of the accent, each 18% toward the colour's
   first / last point and 12% away from the ink; the ink is the accent's own. */
html[data-grad] .btn.p{--soft-away:contrast-color(contrast-color(var(--accent)));background:var(--accent) linear-gradient(var(--soft-angle,135deg),color-mix(in oklch,color-mix(in oklch,var(--accent) 82%,var(--hue-a)) 88%,var(--soft-away)),color-mix(in oklch,color-mix(in oklch,var(--accent) 82%,var(--hue-b)) 88%,var(--soft-away)));color:contrast-color(var(--accent));box-shadow:none}
html[dir="rtl"][data-grad] .btn.p{--soft-angle:225deg}
.btn:hover{filter:brightness(1.04)}
.btn:active{transform:translateY(1px)}
@media(max-width:560px){.kx{grid-template-columns:1fr;justify-items:start;gap:16px}.art{justify-self:start;margin-inline-start:4px}.badge{inset-inline-end:-20px;bottom:-11px;width:34px;height:34px}}
@media(prefers-reduced-motion:no-preference){main{animation:kx-in .45s ease both}@keyframes kx-in{from{opacity:0;transform:translateY(6px)}}}`;

// Which words and which icon a status uses. 410 is a page that is gone: the same words as a missing page.
function httpState(status){
 if(status===403)return {label:'errLabelForbidden',title:'errHttpForbidden',lead:'errHttpForbiddenLead',icon:'lock',tone:'accent'};
 if(status===404||status===410)return {label:'errLabelNotFound',title:'errHttpNotFound',lead:'errHttpNotFoundLead',icon:'search',tone:'accent'};
 if(status===500)return {label:'errLabelServerError',title:'errHttpServerError',lead:'errHttpServerErrorLead',icon:'alert',tone:'warn'};
 return {label:'errLabelUnavailable',title:'errHttpUnavailable',lead:'errHttpUnavailableLead',icon:'clock',tone:'warn'};
}

// The <html> attributes that carry the colours, also used to repaint an open page (page-actions). vars are the shell's
// own custom properties (--page, --wash-stops, --hue-a, --hue-b); anything that could leave a declaration is dropped.
function pageLook({accent='',vars={}}={}){
 const safe=Object.entries(vars).filter(([name,value])=>/^--[a-z-]+$/.test(name)&&/^[#a-z0-9 .,%\/()-]+$/i.test(String(value)));
 return {style:['--accent:'+(isHex(accent)?accent:'#5848e8'),...safe.map(([name,value])=>name+':'+value)].join(';'),
  wash:safe.some(([name])=>name==='--wash-stops'),grad:safe.some(([name])=>name==='--hue-a')&&safe.some(([name])=>name==='--hue-b')};
}

// kind: 'network' (default), 'crash' / 'oom' when the page's own process ended, 'http' with a status code.
// dark: true/false from the interface, or undefined to follow the system brightness. back: a URL that goes back.
function renderNetworkErrorPage({url,errorCode,errorDescription,lang='ar',translate,kind='network',status=0,accent='',vars,dark,back:backHref=''}={}){
 let address;
 try{address=new URL(url)}catch{throw Error('invalid-error-target')}
 if(!['http:','https:'].includes(address.protocol))throw Error('invalid-error-target');
 const t=typeof translate==='function'?translate:(_lang,key)=>key;
 const locale=lang==='en'?'en':'ar',dir=locale==='ar'?'rtl':'ltr';
 const text=key=>escapeHtml(t(locale,key));
 const host=escapeHtml(address.hostname),dest=escapeHtml(address.href),full=escapeHtml(address.href);
 const stopped=kind==='crash'||kind==='oom',isHttp=kind==='http'&&HTTP_PAGE_STATUS.includes(Number(status));
 const code=safeErrorCode(errorDescription);
 let lead,title,label,iconName,tone,numeral='',technical;
 if(isHttp){
  const state=httpState(Number(status));
  label=state.label;title=state.title;lead=state.lead;iconName=state.icon;tone=state.tone;numeral=String(Number(status));
  technical='HTTP '+Number(status)+' · '+(STATUS_REASON[Number(status)]||'Error')+' — '+full;
 }else if(stopped){
  label='errLabelStopped';title=stopped?'pageStoppedTitle':'networkErrorTitle';lead=kind==='oom'?'pageStoppedOom':'pageStoppedCrash';
  iconName='alert';tone='danger';technical=full;
 }else{
  const cause=categoryForError(errorCode,code);
  label='errLabelNetwork';title='networkErrorTitle';lead=cause;iconName='offline';tone='accent';
  technical=code+' ('+(Number.isInteger(Number(errorCode))?Number(errorCode):-2)+') — '+full;
 }
 const hint=isHttp?{head:'errSiteFault',body:''}:stopped?{head:'pageStoppedCheck',body:'pageStoppedHelp'}:{head:'networkErrorCheck',body:'networkErrorTroubleshoot'};
 const art=numeral
  ?'<span class="num">'+escapeHtml(numeral)+'</span><span class="badge">'+icon(iconName)+'</span>'
  :'<span class="tile">'+icon(iconName)+'</span>';
 const back=typeof backHref==='string'&&/^https?:\/\//.test(backHref)
  ?'<a class="btn g" href="'+escapeHtml(backHref)+'">'+BACK+'<span>'+text('secBackPlain')+'</span></a>'
  :'';
 const look=pageLook({accent,vars});
 return `<!doctype html><html lang="${locale}" dir="${dir}"${dark===true?' data-dark="1"':dark===false?' data-dark="0"':''}${look.wash?' data-wash':''}${look.grad?' data-grad':''} style="${escapeHtml(look.style)}"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; object-src 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${text(title)}</title>
<style>${STYLE}</style></head>
<body data-tone="${tone}"><main><div class="kx">
<div class="art">${art}</div>
<div class="copy">
<p class="eyebrow">${numeral?'<b>'+escapeHtml(numeral)+'</b>':''}${text(label)}</p>
<h1>${text(title)}</h1>
<p class="lead">${text(lead)}</p>
<span class="host">${GLOBE}${host}</span>
<div class="actions"><a class="btn p" href="${dest}">${RELOAD}<span>${text('networkErrorRetry')}</span></a>${back}</div>
<p class="hint"><b>${text(hint.head)}</b>${hint.body?text(hint.body):''}</p>
<details><summary>${text('errDetails')}</summary><code>${technical}</code></details>
</div>
</div></main>
<span class="mark">${KINAN_MARK}${text('appName')}</span>
</body></html>`;
}
module.exports={renderNetworkErrorPage,pageLook,categoryForError,safeErrorCode,HTTP_PAGE_STATUS};
