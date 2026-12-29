'use strict';
// Tab sleeping (memory saver), on by default. A tab the user has not looked at for the chosen time is
// unloaded (its address, title and icon stay in the tab strip) and loads again when it is selected.
// Never: the active tab, pinned tabs, tabs loading or showing an error, reader pages, or (checked by
// main.js just before sleeping) tabs playing sound or holding text typed into a form.

const QUICK_MINUTES=5;
const CHOICES=[0,QUICK_MINUTES,30,60,180]; // minutes; 0 = off
// On by default: a background tab left alone for half an hour is unloaded (Chrome's memory saver).
// An explicit 0 — or any value that is not one of the choices — still turns it off.
const DEFAULT_MINUTES=30;
const normalizeMinutes=value=>value===undefined||value===null?DEFAULT_MINUTES:(CHOICES.includes(value)?value:0);

// "Sites that never sleep": host names the user listed (a www. prefix, scheme or path is dropped; a listed host keeps
// its subdomains awake too). At most 200, each a plain host name.
function normalizeHosts(list){
 const out=[];
 for(const raw of Array.isArray(list)?list:[]){
  let h=String(raw||'').trim().toLowerCase();
  try{if(/^[a-z][a-z0-9+.-]*:\/\//.test(h))h=new URL(h).hostname}catch{continue}
  h=h.replace(/[/?#].*$/,'').replace(/:\d+$/,'').replace(/^www\./,'').replace(/\.$/,'');
  if(h&&h.length<=253&&/^[a-z0-9.-]+$/.test(h)&&!h.startsWith('.')&&!out.includes(h))out.push(h);
  if(out.length>=200)break;
 }
 return out;
}
function neverSleeps(url,hosts){
 if(!hosts?.length)return false;
 let host='';try{host=new URL(url).hostname.toLowerCase().replace(/^www\./,'')}catch{return false}
 return hosts.some(h=>host===h||host.endsWith('.'+h));
}
// keepIds: tabs on screen besides the active one (the other pane of a split): a visible pane never sleeps (stress tabs).
function candidates(tabs,{activeId,now=Date.now(),minutes,keepIds=[],neverHosts=[]}){
 const limit=normalizeMinutes(minutes)*60000;if(!limit)return [];
 const keep=new Set(Array.isArray(keepIds)?keepIds:[]),never=normalizeHosts(neverHosts);
 return (Array.isArray(tabs)?tabs:[]).filter(t=>t&&t.id!==activeId&&!keep.has(t.id)&&!t.pinned&&t.view&&!t.sleeping&&!t.loading&&
  !t.showingError&&!t.reader&&!t.pdfEditor&&Number.isFinite(t.lastActiveAt)&&now-t.lastActiveAt>=limit&&!neverSleeps(t.url,never));
}
// Runs in the page's isolated world: text typed into a field that the page has not saved yet.
const UNSAVED_INPUT_CHECK='(()=>{try{for(const el of document.querySelectorAll("textarea,input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]),[contenteditable=\\"true\\"]")){'+
 'if(el.isContentEditable&&el.textContent.trim()&&document.activeElement===el)return true;if("value" in el&&el.value!==el.defaultValue&&el.value.trim())return true}return false}catch{return true}})()';

// Fast suspension also checks the page's live media/PiP, including muted players.
const QUICK_KEEP_CHECK='(()=>{try{if(document.pictureInPictureElement||Array.from(document.querySelectorAll("audio,video")).some(el=>!el.paused&&!el.ended))return true}catch{return true}return '+UNSAVED_INPUT_CHECK+'})()';
module.exports={QUICK_MINUTES,CHOICES,normalizeMinutes,normalizeHosts,neverSleeps,candidates,UNSAVED_INPUT_CHECK,QUICK_KEEP_CHECK};
