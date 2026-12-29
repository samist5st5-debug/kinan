'use strict';
// fetch() through a chosen Electron session that also signs in to the in-browser VPN's local proxy.
// session.fetch raises no 'login' event, and app 'login' only covers web pages, so behind the
// authenticated VPN proxy every request it made ended in HTTP 407 (skipper, home feeds, site icons,
// saving media). net.request does raise 'login': this gives it the fetch shape the callers use.
const {Readable}=require('node:stream');
const NULL_BODY=new Set([204,205,304]);
// undici's Response throws a RangeError for any status outside 200-599 (a 1xx that net.request surfaced as the
// final answer, a 0 from a broken proxy). Thrown inside a net.request event it was an uncaught exception in
// the main process, so such a status rejects the fetch like a network error instead.
function validStatus(status){return Number.isInteger(status)&&status>=200&&status<=599}
function crossOriginReferer(referer,target){try{const from=new URL(referer);return from.origin===new URL(String(target)).origin?referer:from.origin+'/'}catch{return referer}}
function badStatus(status){const error=new TypeError('fetch failed: unexpected HTTP status '+status);error.code='ERR_BAD_STATUS';return error}

// credentialsFor(authInfo) answers {username,password} for the VPN proxy and null for anything else.
function createSessionFetch({net,credentialsFor}){
 return function sessionFetch(ses,input,init={}){
  const signal=init.signal;
  if(signal?.aborted)return Promise.reject(signal.reason);
  const credentials=init.credentials==='omit'?'omit':'include';
  const request=net.request({url:String(input),method:String(init.method||'GET').toUpperCase(),session:ses,credentials,
   useSessionCookies:credentials==='include',redirect:['error','manual'].includes(init.redirect)?init.redirect:'follow',cache:init.cache||'default'});
  // A cross-origin Referer with a path breaks net's default referrer policy (strict-origin-when-cross-origin): the
  // request failed with ERR_BLOCKED_BY_CLIENT (saving an Instagram reel). Chrome sends only the origin there; so does this.
  for(const [name,value] of new Headers(init.headers||{}))request.setHeader(name,name==='referer'?crossOriginReferer(value,input):value);
  let url=String(input);
  request.on('login',(authInfo,callback)=>{
   const answer=authInfo?.isProxy?credentialsFor(authInfo):null;
   if(answer)callback(answer.username,answer.password);else callback();
  });
  return new Promise((resolve,reject)=>{
   let body=null;
   const onAbort=()=>{const error=signal.reason;try{request.abort()}catch{}body?.destroy(error);reject(error)};
   signal?.addEventListener('abort',onAbort,{once:true});
   const release=()=>signal?.removeEventListener('abort',onAbort);
   request.on('error',error=>{release();reject(error)});
   request.on('redirect',(status,_method,redirectURL,responseHeaders)=>{
    if(init.redirect!=='manual'){url=redirectURL;return}
    // redirect:'manual' hands the 3xx back with its Location, the way site-icons.js checks each hop itself
    // (session.fetch rejected these with "Redirect was cancelled").
    release();try{request.abort()}catch{}
    if(!validStatus(status)){reject(badStatus(status));return}
    try{
     const headers=new Headers();
     for(const [name,value] of Object.entries(responseHeaders||{}))for(const item of [].concat(value))headers.set(name,item);
     headers.set('location',redirectURL);
     const response=new Response(null,{status,headers});
     Object.defineProperty(response,'url',{value:url});
     resolve(response);
    }catch(error){reject(error)}
   });
   request.on('response',message=>{
    body=message;
    if(!validStatus(message.statusCode)){release();try{request.abort()}catch{}message.resume?.();reject(badStatus(message.statusCode));return}
    try{
    const headers=new Headers();
    for(const [name,value] of Object.entries(message.headers))for(const item of [].concat(value))headers.append(name,item);
    const stream=NULL_BODY.has(message.statusCode)?null:Readable.toWeb(message);
    message.on('end',release);message.on('error',release);
    if(!stream)message.resume();
    const response=new Response(stream,{status:message.statusCode,statusText:message.statusMessage||'',headers});
    Object.defineProperty(response,'url',{value:url});
    resolve(response);
    // Anything else Headers/Response refuse (an odd header value) rejects too: never throw inside the event.
    }catch(error){release();try{request.abort()}catch{}reject(error)}
   });
   if(init.body!=null)request.write(typeof init.body==='string'?init.body:Buffer.from(init.body));
   request.end();
  });
 };
}
module.exports={createSessionFetch,validStatus};
