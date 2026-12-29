'use strict';
const theme=require('../ui/theme-preferences.js');

const {pathToFileURL}=require('node:url');
const path=require('node:path');
const floating=pathToFileURL(path.join(__dirname,'floating')+path.sep).href;
// Only packaged floating tools can opt into the shell's filled button treatment.
function isTool(url){
 return url?.protocol==='file:'&&url.href.startsWith(floating)&&/^floating-[a-z-]+\.html$/.test(url.href.slice(floating.length));
}
function buttonUrl(wc){
 try{const url=new URL(wc.getURL());if(isTool(url))return url}catch{}
 return null;
}
function popupButtonSheet(url,owner,prefs){
 if(!isTool(url)||owner?.p?.private||theme.highContrast(prefs))return null;
 const {look}=theme.saved(prefs);
 if(!look.accentGradient)return null;
 const {points}=theme.uiColors(look);
 const tint=(hex,amount)=>'color-mix(in srgb,'+hex+' '+amount+'%,transparent)';
 const fill=tint(points[0],12)+','+tint(points.at(-1),3);
 const target='button:is(.primary,.is-primary):not(.danger,[style*="background" i])';
 const rule=(dir,angle)=>target+':dir('+dir+'){background-image:linear-gradient('+angle+'deg,'+fill+')}';
 return {host:url.hostname,css:'@media (forced-colors:none){'+rule('ltr',135)+rule('rtl',225)+'}'};
}
module.exports={popupButtonSheet,buttonUrl};
