'use strict';
// Prepare and fully validate here. Only the main process publishes the result.
const {parentPort,workerData}=require('node:worker_threads');
const {prepareFilters}=require('./adblock-engine.js');
prepareFilters(workerData,true).then(result=>{
 parentPort.postMessage({ok:true,...result},[result.bytes.buffer]);
},error=>parentPort.postMessage({ok:false,error:String(error?.message||error)}));
