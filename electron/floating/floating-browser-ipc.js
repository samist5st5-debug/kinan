'use strict';
// Floating chrome uses exact WebContents/main-frame identity; ordinary callers
// retain the existing shell and private-window guards.
function registerFloatingBrowserIpc({handle,getFeature}){
 handle('floating-toggle',(_p,enabled)=>getFeature()?.toggle(enabled)||false);
 // Always opens: switches the feature on when it is off, shows the bar and focuses its address field.
 handle('floating-open',p=>p?.private?false:getFeature()?.open()||false);
 handle('floating-navigate',(p,value)=>getFeature()?.navigate(value,p)||false);
 handle('floating-action',(p,value,data)=>getFeature()?.action(value,data,p)||false);
 handle('floating-collapse',p=>getFeature()?.collapse(p)||false);
}
module.exports={registerFloatingBrowserIpc};
