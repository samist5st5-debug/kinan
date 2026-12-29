'use strict';
// Private settings live only as long as the shared temporary Session.
const BLOCK_REPORT=require('./block-report.js');
const states=new WeakMap();
function init(ses,enabled){if(ses&&!states.has(ses))states.set(ses,{enabled:enabled!==false,sites:[]});return states.get(ses)}
const state=ses=>ses&&states.get(ses);
function setEnabled(ses,value){const s=state(ses);if(!s||s.closed||typeof value!=='boolean')return false;s.enabled=value;return true}
function setSite(ses,url,off){const s=state(ses);if(!s||s.closed||typeof off!=='boolean'||!BLOCK_REPORT.siteKey(url))return false;s.sites=BLOCK_REPORT.setSiteAllowed(s.sites,url,off);return true}
module.exports={init,state,setEnabled,setSite,release:ses=>{if(ses)states.set(ses,{enabled:false,sites:[],closed:true})}};
