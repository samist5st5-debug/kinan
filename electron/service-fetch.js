'use strict';
// Public KINAN services use Chromium's network implementation. Node's bundled
// fetch parser can throw outside the request promise on a closing socket.
// sessionFetch (session-fetch.js) also signs in to the in-browser VPN's proxy.
// Keep this session separate from website cookies and existing webRequest rules.
function createServiceFetch(sessions,ready=()=>{},sessionFetch=(ses,url,init)=>ses.fetch(url,init)){
 let isolated;
 return async function serviceFetch(input,init={}){
  const url=new URL(String(input));
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return Promise.reject(Error('invalid-service-url'));
  isolated=isolated||sessions.fromPartition('kinan-services');
  await ready(isolated);
  return sessionFetch(isolated,url.href,{...init,credentials:'omit'});
 };
}
module.exports={createServiceFetch};
