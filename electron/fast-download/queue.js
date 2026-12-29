'use strict';
function createQueue(max=3){
 const cap=Math.max(1,Math.floor(max)),pending=[];let active=0;
 function pump(){while(active<cap&&pending.length){const next=pending.shift();active++;Promise.resolve().then(next.task).then(next.resolve,next.reject).finally(()=>{active--;pump()})}}
 return {run(task){return new Promise((resolve,reject)=>{pending.push({task,resolve,reject});pump()})},get busy(){return active},get waiting(){return pending.length}};
}
module.exports={createQueue};
