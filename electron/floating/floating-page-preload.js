'use strict';
// Receive-only local status page. No API is exposed and no channel can be invoked.
const {ipcRenderer}=require('electron');
let pending=null;
function apply(){
 if(!pending||!document.getElementById('title'))return;
 document.documentElement.lang=pending.locale;document.documentElement.dir=pending.locale==='en'?'ltr':'rtl';
 for(const id of ['title','detail','code'])document.getElementById(id).textContent=String(pending[id]||'');
}
ipcRenderer.on('floating:page-state',(_event,value)=>{pending=value;apply()});
document.addEventListener('DOMContentLoaded',apply,{once:true});
