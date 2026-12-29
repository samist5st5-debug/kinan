'use strict';
// Page behavior (owner 2026-12-11): two per-site choices beside the site permissions —
// autoplay of video/audio, and always allowing copy/right-click — plus one global
// autoplay choice. Pure settings logic only; enforcement lives in page-preload.js
// (isolated world, before the page's own scripts) and the channel in main.js.
//
// Defaults keep today's browser exactly: the global choice starts at 'default',
// which is KINAN's existing Chromium policy (document-user-activation-required:
// muted media may play, sound waits for the person's interaction). 'block' is the
// strict choice on top of it (even muted media waits until the person starts it),
// and a site's 'allow' only returns that site to the default policy — Electron
// fixes the autoplay policy when a view is created, so no per-site choice can
// honestly promise sound before any interaction. Copy/right-click is ON for
// every site by default (owner decision 2026-12-11): a global switch in Settings
// (allowCopy, missing = on, so profiles that never touched it are on too), and a
// site can turn it off (its own menus and editors then work as the site wrote them).
//
// Site keys follow the ad-blocker's allowed sites and the site styles: the host
// without a leading www., and a choice saved for a domain covers its subdomains
// (the most specific saved host wins). Private windows never read or write the
// per-site choices (like site styles); only the global autoplay choice, a plain
// browser preference, still applies there.
// Web apps with right-click menus of their own (owner 2026-12-11): with copy/right-click on for
// every site, KINAN's menu would hide theirs (a document's menu, a player's, a map's). Telling a
// site that only BLOCKS the right-click from one that shows its own menu cannot be done reliably
// from the isolated world (both cancel the event; a menu may open late, on mousedown, or in a
// canvas), so these well-known apps are not forced unless the person turns the switch on for one
// in its site information; the global default stays on. Nothing is forced there at all: these apps
// run copy and paste through the same copy/keydown events the forcing stops (Google Docs, Sheets,
// Notion and Figma copy only through them), and they never block copying. Shift+right-click
// always opens KINAN's menu, here and everywhere (page-preload.js). An entry covers its
// subdomains; one with a path covers that path on that host (and its subdomains).
const OWN_MENU_APPS=Object.freeze([
 'docs.google.com','drive.google.com','mail.google.com','maps.google.com','google.com/maps','google.com.sa/maps',
 'youtube.com','figma.com','notion.so','notion.site','canva.com','miro.com','excalidraw.com','photopea.com',
 'office.com','officeapps.live.com','onedrive.live.com','outlook.live.com','outlook.office.com','outlook.office365.com',
 'sharepoint.com','teams.microsoft.com','teams.live.com','vscode.dev','github.dev','codesandbox.io','stackblitz.com',
 'discord.com','app.slack.com','airtable.com','dropbox.com'
]);
const MAX_SITES=500;
const GLOBAL_MODES=['default','block'];
const SITE_MODES=['default','block','allow'];

function cleanHost(raw){
 if(typeof raw!=='string')return '';
 let host=raw.trim().toLowerCase();
 if(host.startsWith('www.'))host=host.slice(4);
 if(!host||host.length>253||/[\s/:@?#[\]\\]/.test(host))return '';
 if(host==='localhost')return host;
 // An IPv4/IPv6 literal is one exact host; it never covers or inherits.
 if(/^\d{1,3}(\.\d{1,3}){3}$/.test(host))return host.split('.').every(part=>Number(part)<=255)?host:'';
 if(host.includes(':'))return /^[0-9a-f:]+$/.test(host)?host:'';
 const labels=host.split('.');
 if(labels.length<2)return '';
 if(!labels.every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))return '';
 return host;
}
function hostOf(url){
 let parsed;
 try{parsed=new URL(String(url||''))}catch{return ''}
 if(parsed.protocol!=='http:'&&parsed.protocol!=='https:')return '';
 return cleanHost(parsed.hostname);
}
function normalize(raw){
 const out={autoplay:'default',allowCopy:true,sites:{}};
 if(!raw||typeof raw!=='object')return out;
 if(GLOBAL_MODES.includes(raw.autoplay))out.autoplay=raw.autoplay;
 if(raw.allowCopy===false)out.allowCopy=false;
 const sites=raw.sites&&typeof raw.sites==='object'?raw.sites:{};
 for(const [key,value] of Object.entries(sites)){
  if(Object.keys(out.sites).length>=MAX_SITES)break;
  const host=cleanHost(key);
  if(!host||!value||typeof value!=='object')continue;
  const entry={};
  if(value.autoplay==='block'||value.autoplay==='allow')entry.autoplay=value.autoplay;
  if(typeof value.allowCopy==='boolean')entry.allowCopy=value.allowCopy;
  if(Object.keys(entry).length)out.sites[host]=entry;
 }
 return out;
}
// The saved value that governs one choice for a host: the host itself first, then
// each parent domain (never a bare suffix, never past an IP/localhost exact match).
// Each choice is looked up on its own, so saving autoplay for a subdomain never
// shadows the copy choice it inherits from its parent, or the reverse.
function fieldFor(sites,host,field){
 if(!host)return null;
 let current=host;
 for(;;){
  const entry=sites[current];
  if(entry&&Object.hasOwn(entry,field))return{host:current,value:entry[field]};
  const labels=current.split('.');
  if(labels.length<=2||/^\d+$/.test(labels[0]))return null;
  current=labels.slice(1).join('.');
 }
}
// The built-in app entry that covers this address, or ''.
function ownMenuApp(url){
 let parsed;
 try{parsed=new URL(String(url||''))}catch{return ''}
 if(parsed.protocol!=='http:'&&parsed.protocol!=='https:')return '';
 const host=cleanHost(parsed.hostname);
 if(!host)return '';
 for(const entry of OWN_MENU_APPS){
  const cut=entry.indexOf('/');
  const appHost=cut<0?entry:entry.slice(0,cut),appPath=cut<0?'':entry.slice(cut);
  if(host!==appHost&&!host.endsWith('.'+appHost))continue;
  if(appPath&&parsed.pathname!==appPath&&!parsed.pathname.startsWith(appPath+'/'))continue;
  return entry;
 }
 return '';
}
// What a host gets when it has no saved choice of its own: a parent domain's saved choice, else
// off for a built-in app with its own menus, else the global switch.
function inheritedCopy(settings,url,host,skipOwn){
 const sites=skipOwn?Object.fromEntries(Object.entries(settings.sites).filter(([key])=>key!==host)):settings.sites;
 const parent=fieldFor(sites,host,'allowCopy');
 if(parent)return{value:parent.value===true,host:parent.host,app:''};
 const app=settings.allowCopy!==false?ownMenuApp(url):'';
 return{value:settings.allowCopy!==false&&!app,host:'',app};
}
function resolve(raw,url,options={}){
 const settings=options.normalized?raw:normalize(raw);
 const host=hostOf(url);
 const auto=options.private?null:fieldFor(settings.sites,host,'autoplay');
 const copy=options.private?null:fieldFor(settings.sites,host,'allowCopy');
 // A built-in app counts only when no saved choice covers the host (a private window reads none).
 const app=!copy&&settings.allowCopy!==false?ownMenuApp(url):'';
 const siteAutoplay=auto?.value||'default';
 const autoplay=siteAutoplay==='default'?settings.autoplay:siteAutoplay;
 return{
  host,
  globalAutoplay:settings.autoplay,
  siteAutoplay,
  // 'allow' and 'default' both mean the browser's own policy; only 'block'
  // asks the page layer to hold media back.
  autoplay:autoplay==='block'?'block':'default',
  // The site's own choice, else the global one (a private window reads the global one only).
  globalAllowCopy:settings.allowCopy,
  allowCopy:copy?copy.value===true:settings.allowCopy!==false&&!app,
  // Set when the switch is off only because the site is a built-in app with its own menus.
  ownMenus:!!app,
  inherited:!!((auto&&auto.host!==host)||(copy&&copy.host!==host)),
  savedHost:auto?.host||copy?.host||''
 };
}
function setGlobal(raw,mode){
 if(!GLOBAL_MODES.includes(mode))return null;
 const next=normalize(raw);
 next.autoplay=mode;
 return next;
}
function setGlobalCopy(raw,on){
 if(typeof on!=='boolean')return null;
 const next=normalize(raw);
 next.allowCopy=on;
 return next;
}
// patch: {autoplay:'default'|'block'|'allow'} and/or {allowCopy:boolean}.
// A choice is always written on the exact host the person is looking at, so a
// subdomain can differ from its parent; clearing it falls back to the parent.
function setSite(raw,url,patch){
 const host=hostOf(url);
 if(!host||!patch||typeof patch!=='object')return null;
 const next=normalize(raw);
 const entry={...(next.sites[host]||{})};
 if(Object.hasOwn(patch,'autoplay')){
  if(!SITE_MODES.includes(patch.autoplay))return null;
  if(patch.autoplay==='default')delete entry.autoplay;
  else entry.autoplay=patch.autoplay;
 }
 if(Object.hasOwn(patch,'allowCopy')){
  if(typeof patch.allowCopy!=='boolean')return null;
  // A choice equal to what the host would get anyway (a parent domain's, else off for
  // a built-in app with its own menus, else the global one) is cleared, leaving no entry behind; a different one is saved.
  const inherited=inheritedCopy(next,url,host,true).value;
  if(patch.allowCopy===inherited)delete entry.allowCopy;
  else entry.allowCopy=patch.allowCopy;
 }
 if(Object.keys(entry).length){
  if(!Object.hasOwn(next.sites,host)&&Object.keys(next.sites).length>=MAX_SITES)return null;
  next.sites[host]=entry;
 }else delete next.sites[host];
 return next;
}
module.exports={MAX_SITES,ownMenuApp,cleanHost,hostOf,normalize,resolve,setGlobal,setGlobalCopy,setSite};
