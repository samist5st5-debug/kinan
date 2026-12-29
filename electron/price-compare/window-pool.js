'use strict';
// Hidden compare windows: a store that refuses plain requests is read the way the user would see it, in an offscreen
// window on the user's own connection. Windows are made only when needed, at most two at a time, each given 20 seconds,
// and destroyed as soon as the page is read. They share one partition (persist:kinan-compare), never the user's
// browsing profile, carry a normal Chrome user agent and Arabic (Saudi) language, open no popups and get no permission.
const {scannerFactory}=require('./scan.js');
const {UA}=require('./stores/common.js');
const PARTITION='persist:kinan-compare';
const MAX_WINDOWS=2;
const TIMEOUT=20000;
const SETTLE=1200;
const BLOCKED_TYPES=new Set(['image','media','font']);
const BLOCKED='/^(access denied|request blocked|pardon our interruption|robot check|403 forbidden|forbidden|blocked)/i';

function createComparePool({BrowserWindow,session,max=MAX_WINDOWS,timeout=TIMEOUT}){
 let active=0,prepared=false;
 const waiting=[];
 const acquire=()=>active<max?(active++,Promise.resolve()):new Promise(resolve=>waiting.push(resolve));
 const release=()=>{const next=waiting.shift();if(next)next();else active--};
 const prepare=()=>{
  if(prepared)return;
  prepared=true;
  const ses=session.fromPartition(PARTITION);
  ses.setUserAgent(UA,'ar-SA,ar,en');
  ses.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  ses.setPermissionCheckHandler?.(()=>false);
  // A search page is read for its data and its drawn cards, never looked at: pictures, fonts and video are not loaded,
  // which makes a heavy store page ready seconds sooner (an image's address stays in the page for the listing).
  ses.webRequest?.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,done)=>done({cancel:BLOCKED_TYPES.has(details.resourceType)}));
 };
 // Opens url, then runs script until probe(result) says the page is ready or the time is up; answers the last result.
 async function run(url,script,probe){
  await acquire();
  let win=null;
  try{
   prepare();
   win=new BrowserWindow({show:false,width:1280,height:900,
    webPreferences:{partition:PARTITION,offscreen:true,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,spellcheck:false}});
   const wc=win.webContents;
   wc.setAudioMuted(true);
   wc.setWindowOpenHandler(()=>({action:'deny'}));
   wc.on('will-prevent-unload',event=>event.preventDefault());
   const deadline=Date.now()+timeout;
   const loaded=new Promise(resolve=>{wc.once('did-finish-load',resolve);wc.once('did-fail-load',resolve);wc.once('dom-ready',()=>setTimeout(resolve,SETTLE))});
   wc.loadURL(url,{userAgent:UA,extraHeaders:'Accept-Language: ar-SA,ar;q=0.9,en;q=0.8\n'}).catch(()=>{});
   await Promise.race([loaded,new Promise(resolve=>setTimeout(resolve,timeout))]);
   let result=null;
   while(Date.now()<deadline&&!win.isDestroyed()){
    await new Promise(resolve=>setTimeout(resolve,SETTLE));
    try{result=await Promise.race([wc.executeJavaScript(script,false),new Promise(resolve=>setTimeout(()=>resolve(null),Math.max(500,deadline-Date.now())))])}catch{result=null}
    if(probe(result))break;
   }
   return result;
  }finally{
   try{if(win&&!win.isDestroyed())win.destroy()}catch{}
   release();
  }
 }
 // A store's search page: every listing the page carries (its data, else its drawn product cards). A hard block page
 // (Access Denied, a robot check, a page still blank after ten seconds) ends the read as a failure, so the store cools
 // down instead of waiting.
 async function page(url,options={}){
  const link=typeof options.link==='function'?options.link.toString():'null';
  const script='(function(){var blocked='+BLOCKED+'.test(document.title||"")||!!document.querySelector(\'#px-captcha,form#challenge-form,iframe[src*="captcha"]\')||'+
   '(performance.now()>10000&&!(document.body&&document.body.innerText.trim()));'+
   'return{blocked:blocked,items:blocked?[]:('+scannerFactory.toString()+')().fromDocument({link:'+link+'})}})()';
  const started=Date.now();
  const found=await run(url,script,value=>!!value&&(value.blocked||value.items?.length>=3||(value.items?.length>=1&&Date.now()-started>8000)));
  if(found?.blocked)throw Error('blocked');
  return Array.isArray(found?.items)?found.items:[];
 }
 // A product page: the price the page shows (the watcher's own reader, electron/price-watch.js EXTRACT); a shop whose
 // page carries no structured price at all (Tamimi) gives the first price drawn after the product's heading.
 async function product(url,script){
  const wrapped='(function(){var found='+script+';if(found&&found.price==null&&found.available!==false){'+
   'var shown=('+scannerFactory.toString()+')().shownPrice();if(shown){found.price=shown.price;found.currency=found.currency||shown.currency;found.ok=true}}return found})()';
  const found=await run(url,wrapped,value=>!!value&&(value.price!=null||value.available===false));
  return found&&typeof found==='object'?found:null;
 }
 return{page,product,get active(){return active}};
}
module.exports={createComparePool,PARTITION,MAX_WINDOWS,TIMEOUT};
