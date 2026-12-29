'use strict';
// Second launches wait until the profile and first window are ready. Keep argv, data and cwd together.
const {fileErrorCode}=require('../error-log.js');
const MAX_PENDING_LAUNCHES=64;
function createLaunchQueue(warn){
 const pending=[];
 let reportedOverflow=false;
 function enqueue(argv,data,cwd){
  if(pending.length<MAX_PENDING_LAUNCHES){
   pending.push([argv,data,cwd]);
   return;
  }
  if(!reportedOverflow){
   reportedOverflow=true;
   warn('Startup launch queue is full; additional launches will not be opened.');
  }
 }
 function drain(open){
  for(const [argv,data,cwd] of pending.splice(0)){
   try{open(argv,data,cwd)}
   catch(error){warn('Second launch failed ('+fileErrorCode(error)+').')}
  }
 }
 return {enqueue,drain};
}
module.exports={createLaunchQueue};
