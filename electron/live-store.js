'use strict';
// The current profile data, read on every use: main replaces the store object on restore and reset, so a module
// must never keep the object it was given at registration. Shared by the channel modules and controllers.
function liveStore(getStore){
  return new Proxy({},{
    get:(_,key)=>getStore()[key],
    set:(_,key,value)=>{getStore()[key]=value;return true},
    deleteProperty:(_,key)=>{delete getStore()[key];return true},
    has:(_,key)=>key in getStore()
  });
}
module.exports={liveStore};
