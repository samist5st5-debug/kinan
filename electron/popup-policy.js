'use strict';
// A page opened a window. With blocking on, it is allowed when the person just asked for it:
//  - they clicked a link whose address is the one being opened, or
//  - they clicked a real control (button, link, role=button), or an element that looks clickable (a card with its
//    own onclick or a pointer cursor), a moment ago. Sites open files and previews from the control's own code,
//    often after a short wait for the network, so the address cannot match the click.
//  - a click on plain page space (no control, nothing clickable) may only open the clicked site's own pages.
// The click may be inside an iframe (the page helper runs in every frame). Inside a third-party iframe (a video player,
// a payment sheet) a third site opens only from a real link to exactly that address, or from a real control the person
// pressed (a payment sheet's «Confirm and pay» opens the bank's own page in a window of its own): a click-catcher
// overlay, the way mixdrop-style players open ads, reports 'clickable' or 'plain' and is still refused. Chrome allows
// a gesture in any frame; refusing a control click here stopped the payment button from finishing a booking.
// No click at all never opens a window; known ad addresses ($popup and hosts lists) are refused earlier.
// Chrome keeps a click's permission ("transient activation") for 5 seconds. Pages that build a document
// themselves (a report as about:blank or a blob:) after a slow request keep it a little longer.
const CONTROL_WINDOW=5000,REPORT_WINDOW=10000;
// A page-made blob: address counts as the web page that made it (web-origin.js, shared with autofill and links).
const webOrigin=value=>require('./web-origin.js').webOrigin(value,{blob:true});
// The registrable part of a host ("site" in the browser sense): news.example.co.uk -> example.co.uk.
// A short built-in list of second-level suffixes is enough here: it is only used to compare two sites.
const SECOND_LEVEL=new Set(['com','net','org','gov','edu','co','ac','sch','med','ne','or','go','gob','nic','mil']);
function siteOf(value){
 let host='';
 try{const url=new URL(value);host=(url.protocol==='blob:'?new URL(url.pathname).hostname:url.hostname).toLowerCase().replace(/\.$/,'')}catch{return ''}
 if(!host)return '';
 if(/^[\d.]+$/.test(host)||host.startsWith('[')||!host.includes('.'))return host;
 const parts=host.split('.'),take=parts.length>2&&parts.at(-1).length===2&&SECOND_LEVEL.has(parts.at(-2))?3:2;
 return parts.slice(-take).join('.');
}
// These are page-created documents, not addresses accepted from the address bar,
// bookmarks, backups or IPC. Never broaden safeWebURL for those entry points.
function documentURLAllowed(target,source){
 try{const url=new URL(target);
  if(['http:','https:'].includes(url.protocol))return true;
  // A saved page on the computer may open the files next to it (a link, a frame), as in Chrome; a web page never can.
  if(url.protocol==='file:'){try{return new URL(source).protocol==='file:'}catch{return false}}
  const origin=webOrigin(source);if(!origin)return false;
  return (url.protocol==='about:'&&url.pathname==='blank')||
   (url.protocol==='blob:'&&url.origin===origin);
 }catch{return false}
}
const pageMade=(target,origin)=>String(target).startsWith('about:blank')||(String(target).startsWith('blob:')&&webOrigin(target)===origin);
// click: what the page helper reported for the last trusted click ({frame: origin of the clicked frame, top: true
// when it was the page itself, kind: 'control' | 'clickable' | 'plain'}). Missing details are the old report: a
// real control on the page itself.
function allowPopup({policy,blocking,intent,controlAt,click=null,target,sourceURL,now=Date.now()}){
 if(policy==='block')return false;
 if(policy==='allow'||!blocking)return true;
 const age=now-(controlAt||0),origin=webOrigin(sourceURL);
 const linked=!!intent&&now-intent.at>=0&&now-intent.at<1500&&intent.url===target;
 if(linked)return true;
 if(!controlAt||age<0)return false;
 const kind=click?.kind||'control',frameSite=siteOf(click?.frame||sourceURL),topSite=siteOf(sourceURL),targetSite=siteOf(target);
 const pageDocument=String(target).startsWith('about:blank')||String(target).startsWith('blob:');
 // A third-party iframe (another site than the page) opening a third site: a real link to that address, or a real
 // control the person pressed (a payment sheet's «Confirm and pay» opens the bank's page). A click-catcher reports
 // 'clickable' or 'plain' and stays refused.
 if(click&&click.top===false&&frameSite&&topSite&&frameSite!==topSite&&!pageDocument&&targetSite!==frameSite&&targetSite!==topSite&&kind!=='control')return false;
 // Plain page space: only the clicked site's own pages (or a document the page builds itself).
 if(kind==='plain'&&!pageDocument&&targetSite!==frameSite&&targetSite!==topSite)return false;
 if(age<CONTROL_WINDOW)return true;
 // A report may take longer to generate: extend only a recent real control gesture, and only for a document
 // the page builds itself (about:blank, its own blob:), never another address.
 return kind!=='plain'&&age<REPORT_WINDOW&&!!origin&&documentURLAllowed(target,sourceURL)&&pageMade(target,origin);
}
// window.open(url,name,features): a window with features (popup, width, height, left, top) is a small popup window
// as in Chrome; no features (or only noopener/noreferrer) is a plain tab/window. Returns {width,height,x,y} or null.
function popupBox(features){
 const map={};
 for(const part of String(features||'').split(/[,\s]+/)){const [k,v='']=part.split('=');if(k)map[k.trim().toLowerCase()]=v.trim().toLowerCase()}
 delete map.noopener;delete map.noreferrer;
 if(!Object.keys(map).length||['0','no','false'].includes(map.popup))return null;
 const num=(key,lo,hi)=>{const v=parseInt(map[key],10);return Number.isFinite(v)?Math.min(hi,Math.max(lo,v)):undefined};
 return {width:num('width',360,2400)??num('innerwidth',360,2400)??700,height:num('height',300,2000)??num('innerheight',300,2000)??700,x:num('left',-4000,8000),y:num('top',-4000,8000)};
}
// The requested width and height are the page area, as in Chrome: the popup's own bar (read-only address and window
// buttons) is added on top. POPUP_MIN is the smallest page area popupBox gives; the window takes it as its minimum
// before it is sized (a normal window's minimum clamped a 420-wide sign-in popup to 560). chrome: the bar's height in
// device pixels; the window opens with POPUP_CHROME_ESTIMATE and is fitted once the shell reports the real one.
const POPUP_MIN=Object.freeze({width:360,height:300}),POPUP_CHROME_ESTIMATE=41,POPUP_CHROME_MAX=120;
function popupWindowSize(box,chrome){
 const bar=Number.isFinite(chrome)&&chrome>0?Math.min(POPUP_CHROME_MAX,Math.ceil(chrome)):0;
 return {width:Math.round(box.width),height:Math.round(box.height)+bar};
}
module.exports={popupBox,allowPopup,webOrigin,documentURLAllowed,siteOf,CONTROL_WINDOW,POPUP_MIN,POPUP_CHROME_ESTIMATE,POPUP_CHROME_MAX,popupWindowSize};
