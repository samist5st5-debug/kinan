'use strict';
function httpError(status,headers={}) {
 const error=new Error('download-http-'+status);error.status=status;
 error.retryAfter=String(headers['retry-after']||'');return error;
}
// A body cut short mid-file (Chromium: ERR_CONTENT_LENGTH_MISMATCH, ERR_INCOMPLETE_CHUNKED_ENCODING) is a dropped
// connection: retried, then the job stops resumable with the bytes already written (a segment counts only written bytes).
function isTransient(e) {
 if(!e||e.fatal||e.code==='ENOSPC')return false;
 return isNetworkError(e)||e.transient===true||[408,429].includes(e.status)||e.status>=500&&e.status<=599||
 ['ECONNRESET','ETIMEDOUT','EPIPE','ECONNABORTED'].includes(e.code)||
 /socket hang up|download-timeout|download-stream-ended|aborted|ERR_CONNECTION_RESET|ERR_TIMED_OUT|ERR_CONTENT_LENGTH_MISMATCH|ERR_INCOMPLETE_CHUNKED_ENCODING/.test(e.message||'');
}
// Lost connectivity rather than a server answer: refused, no DNS, unreachable, reset, timed out, Chromium's net::
// errors for a dropped or changed network. A job waits for the network on these instead of failing.
const NETWORK_CODES=['ECONNRESET','ETIMEDOUT','EPIPE','ECONNABORTED','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ENETUNREACH','EHOSTUNREACH','ENETDOWN','EHOSTDOWN'];
const NETWORK_MESSAGE=/socket hang up|download-timeout|download-stream-ended|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED|ERR_CONNECTION_(RESET|REFUSED|CLOSED|ABORTED|FAILED|TIMED_OUT)|ERR_ADDRESS_UNREACHABLE|ERR_TIMED_OUT|ERR_NETWORK_IO_SUSPENDED|ERR_PROXY_CONNECTION_FAILED|ERR_EMPTY_RESPONSE/;
function isNetworkError(e){return !!e&&!e.fatal&&!e.status&&(NETWORK_CODES.includes(e.code)||NETWORK_MESSAGE.test(e.message||''))}
function retryDelay(e,n,random=Math.random,base=500) {
 if(e.retryAfter){const seconds=Number(e.retryAfter);const ms=Number.isFinite(seconds)?seconds*1000:Date.parse(e.retryAfter)-Date.now();if(Number.isFinite(ms))return Math.min(60000,Math.max(0,ms))}
 return Math.min(30000,base*Math.pow(2,n)*(1+random()*0.25));
}
module.exports={httpError,isTransient,isNetworkError,retryDelay};
