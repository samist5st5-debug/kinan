'use strict';
// Google Translate in a new tab, only for pages and selected text in languages the on-device models do not cover
// (page-translation.js translates Arabic and English locally). Nothing is sent anywhere until the user picks the menu item; pages that need a sign-in
// may not translate this way because Google opens them without the user's cookies.

// The language to translate into: the user's choice in Settings (translation-settings.js), Arabic when none is given.
const target=lang=>/^[a-z]{2,3}$/.test(String(lang||''))?lang:'ar';
function pageUrl(url,lang){
 let u;try{u=new URL(String(url||''))}catch{return ''}
 if(u.protocol!=='https:'&&u.protocol!=='http:')return '';
 return 'https://translate.google.com/translate?sl=auto&tl='+target(lang)+'&hl='+target(lang)+'&u='+encodeURIComponent(u.href);
}
function textUrl(text,lang){
 const value=String(text||'').trim();if(!value||value.length>5000)return '';
 return 'https://translate.google.com/?sl=auto&tl='+target(lang)+'&op=translate&text='+encodeURIComponent(value);
}
module.exports={pageUrl,textUrl};
