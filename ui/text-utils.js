/* Text helpers the shell scripts share: the page language, HTML escaping and a message with {name} values filled in
   (escaped). Loaded right after i18n.js. */
(function(root){
'use strict';
const lang=()=>document.documentElement.lang==='en'?'en':'ar';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function msg(key,values){
 let text=root.KINAN_I18N.t(lang(),key);
 for(const [name,value] of Object.entries(values||{}))text=text.split('{'+name+'}').join(esc(value));
 return text;
}
root.KINAN_TEXT={lang,esc,msg};
})(typeof window==='undefined'?globalThis:window);