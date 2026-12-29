'use strict';
// A UI deadline does not cancel Chromium's capturePage request. Keep ownership
// until the native operation actually settles; a second overlapping capture
// remains available for the latest tab view, but more cannot pile up.
const pending=new WeakMap();
const MAX_PENDING=2;
function beginCapture(wc,timeoutMs){
 if(!wc||wc.isDestroyed?.()||(pending.get(wc)||0)>=MAX_PENDING)return null;
 pending.set(wc,(pending.get(wc)||0)+1);
 const release=()=>{const n=pending.get(wc)||0;if(n<=1)pending.delete(wc);else pending.set(wc,n-1)};
 let native;
 try{native=wc.capturePage()}catch{release();return null}
 const settled=Promise.resolve(native).then(image=>{release();return image},()=>{release();return null});
 let timer;
 return Promise.race([settled,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeoutMs)})]).finally(()=>clearTimeout(timer));
}
module.exports={beginCapture,MAX_PENDING};
