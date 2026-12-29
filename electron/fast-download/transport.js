'use strict';
// Transports for the fast download engine.
//
// The engine asks for a byte range and gets back a stream; how that request is
// made is the only part that differs between plain Node (tests) and Electron
// (the browser process, where cookies, proxy, VPN and TLS rules must be kept).

const { DEFAULTS } = require('./config.js');

// Plain Node transport: used by the tests and by any non-Electron caller.
function createNodeRequest() {
  const http = require('node:http');
  const https = require('node:https');
  return function request(url, { headers = {}, timeoutMs = DEFAULTS.timeoutMs, maxRedirects = DEFAULTS.maxRedirects } = {}) {
    let current = null;
    let settled = false;
    let rejectOnce = null;
    const promise = new Promise((resolve, reject) => {
      rejectOnce = reject;
      const open = (target, hops) => {
        let parsed = null;
        try {
          parsed = new URL(target);
        } catch (err) {
          settled = true;
          return reject(err);
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          settled = true;
          return reject(new Error('download-bad-protocol'));
        }
        const lib = parsed.protocol === 'https:' ? https : http;
        const req = lib.get(
          {
            protocol: parsed.protocol,
            hostname: parsed.hostname,
            port: parsed.port || undefined,
            path: parsed.pathname + parsed.search,
            headers: { 'accept-encoding': 'identity', ...headers },
            timeout: timeoutMs,
          },
          (res) => {
            const status = res.statusCode || 0;
            if (status >= 300 && status < 400 && res.headers.location && hops < maxRedirects) {
              res.resume();
              return open(new URL(res.headers.location, target).toString(), hops + 1);
            }
            if (settled) return;
            settled = true;
            resolve({
              status,
              headers: res.headers,
              stream: res,
              close() {
                try {
                  res.destroy();
                } catch {}
                try {
                  req.destroy();
                } catch {}
              },
            });
          }
        );
        current = req;
        req.on('timeout', () => req.destroy(new Error('download-timeout')));
        req.on('error', (err) => {
          if (settled) return;
          settled = true;
          reject(err);
        });
      };
      open(url, 0);
    });
    return {
      promise,
      abort() {
        try {
          if (current) current.destroy(new Error('download-aborted'));
        } catch {}
        if (!settled) {
          settled = true;
          rejectOnce(new Error('download-aborted'));
        }
      },
    };
  };
}

// Electron transport: keeps the session's cookie jar, proxy, VPN and TLS rules.
// A bare http request would 403 on most sign-in-gated download links.
function createElectronRequest(net, session) {
  return function request(url, { headers = {}, timeoutMs = DEFAULTS.timeoutMs } = {}) {
    let req = null,currentStream=null,currentResponse=null;
    let settled = false;
    let rejectOnce = null;
    const promise = new Promise((resolve, reject) => {
      rejectOnce = reject;
      try {
        req = net.request({ url, session, redirect: 'follow', useSessionCookies: true });
      } catch (err) {
        settled = true;
        return reject(err);
      }
      try {
        req.setHeader('Accept-Encoding', 'identity');
      } catch {}
      for (const [name, value] of Object.entries(headers)) {
        try {
          req.setHeader(name, value);
        } catch {}
      }
      const timer = setTimeout(() => {
        try {
          req.abort();
        } catch {}
        if (!settled) {
          settled = true;
          reject(new Error('download-timeout'));
        }
      }, timeoutMs);
      if (timer.unref) timer.unref();
      req.on('response', (res) => {
        clearTimeout(timer);
        if (settled) {
          try {
            res.destroy();
          } catch {}
          return;
        }
        settled = true;
        const stream=new (require('node:stream').PassThrough)();currentStream=stream;currentResponse=res;let bodyTimer,bodyEnded=false;
        const stop=()=>clearTimeout(bodyTimer);
        const refresh=()=>{stop();bodyTimer=setTimeout(()=>{const error=Object.assign(new Error('download-timeout'),{code:'ETIMEDOUT'});stream.destroy(error);try{req.abort()}catch{}},timeoutMs);if(bodyTimer.unref)bodyTimer.unref()};
        res.on('error',error=>stream.destroy(error));res.on('aborted',()=>stream.destroy(Object.assign(new Error('download-stream-ended'),{code:'ECONNRESET'})));
        res.on('end',()=>{bodyEnded=true;stop()});res.on('close',()=>{stop();if(!bodyEnded)stream.destroy(Object.assign(new Error('download-stream-ended'),{code:'ECONNRESET'}))});stream.on('close',stop);
        res.pipe(stream);res.on('data',refresh);refresh();
        resolve({
          status: res.statusCode || 0,
          headers: res.headers,
          stream,
          close() {
            stop();stream.destroy();
            try {
              res.destroy();
            } catch {}
            try {
              req.abort();
            } catch {}
          },
        });
      });
      req.on('error', (err) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        reject(err);
      });
      req.end();
    });
    return {
      promise,
      abort() {
        try {
          if(currentStream)currentStream.destroy();if(currentResponse)currentResponse.destroy();
          if (req) req.abort();
        } catch {}
        if (!settled) {
          settled = true;
          rejectOnce(new Error('download-aborted'));
        }
      },
    };
  };
}

// Shared budget so N downloads cannot open N x connections. A job only holds a
// slot while a request is actually open, so a finished segment frees it for
// another file instead of reserving it for the whole transfer.
// Page room: Chromium opens at most 6 HTTP/1.1 sockets per host and the page shares them with these requests (same
// session). yieldHost(host), called when a page of the session sends a request there, lowers that host's cap to
// 6 - pageReserve for yieldMs after the page's last request, and sheds the newest requests above it at once (each
// holder's shed() aborts its request; the engine keeps the bytes and asks for a slot again, no retry counted).
function createLimiter(max,{perHost=max,pageReserve=2,yieldMs=10000}={}) {
 const cap=Math.max(1,Math.floor(Number(max)||1)),hostCap=Math.max(1,Math.floor(Number(perHost)||1));
 const pageCap=Math.max(1,Math.min(hostCap,6-Math.max(0,Math.floor(Number(pageReserve)||0))));
 const hosts=new Map(),holders=new Map(),yielding=new Map(),queue=[];let used=0;
 const capOf=host=>{const until=yielding.get(host);if(until&&until>Date.now())return pageCap;if(until)yielding.delete(host);return hostCap};
 function pump(){while(used<cap){const index=queue.findIndex(x=>(hosts.get(x.host)||0)<capOf(x.host));if(index<0)return;const next=queue.splice(index,1)[0];used++;hosts.set(next.host,(hosts.get(next.host)||0)+1);const token={host:next.host,shed:next.shed};if(!holders.has(next.host))holders.set(next.host,[]);holders.get(next.host).push(token);next.resolve(token)}}
 function release(host='',token){
  const count=hosts.get(host)||0;if(!count)return;const list=holders.get(host)||[];const at=token?list.indexOf(token):0;
  if(token&&at<0)return;if(list.length)list.splice(at,1);if(!list.length)holders.delete(host);
  used--;if(count===1)hosts.delete(host);else hosts.set(host,count-1);pump();
 }
 function yieldHost(host=''){
  const was=yielding.get(host)||0,until=Date.now()+Math.max(0,yieldMs);yielding.set(host,until);
  if(!was||was<=Date.now()){const timer=setTimeout(function wake(){const left=(yielding.get(host)||0)-Date.now();if(left>0){const t=setTimeout(wake,left+1);if(t.unref)t.unref();return}yielding.delete(host);pump()},Math.max(0,yieldMs)+1);if(timer.unref)timer.unref()}
  const list=holders.get(host)||[];const sheddable=list.filter(x=>typeof x.shed==='function');let extra=(hosts.get(host)||0)-pageCap;
  for(let i=sheddable.length-1;i>=0&&extra>0;i--,extra--){const shed=sheddable[i].shed;sheddable[i].shed=null;try{shed()}catch{}}
 }
 return {acquire(host='',shed=null){return new Promise(resolve=>{queue.push({host,shed,resolve});pump()})},release,yieldHost,get busy(){return used},get perHost(){return hostCap}};
}

module.exports = { createNodeRequest, createElectronRequest, createLimiter };
