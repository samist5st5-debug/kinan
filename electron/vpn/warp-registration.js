'use strict';
/*
 * Free Cloudflare WARP account for the in-browser VPN, created only after the
 * user accepts Cloudflare's terms in KINAN. This uses the same public client
 * registration API as the open-source wgcf project; it is not an official
 * Cloudflare SDK and may change. The WireGuard private key is generated here
 * and never leaves the device; only the public key is sent.
 */
const crypto=require('node:crypto');

const API='https://api.cloudflareclient.com/v0a2158/reg';
const TERMS_URL='https://www.cloudflare.com/application/terms/';
const PORT=2408;
const BASE64_KEY=/^[A-Za-z0-9+/]{43}=$/;

function generateKeyPair(){
 const {privateKey,publicKey}=crypto.generateKeyPairSync('x25519');
 const raw=(key,field)=>Buffer.from(key.export({format:'jwk'})[field],'base64url').toString('base64');
 return {privateKey:raw(privateKey,'d'),publicKey:raw(publicKey,'x')};
}
function endpointFrom(peer){
 const ep=peer?.endpoint||{};
 // The API reports v4/v6 with port 0; WARP listens on 2408 (also 500/1701/4500).
 const v4=String(ep.v4||'').replace(/:\d+$/,'');
 if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(v4))return v4+':'+PORT;
 const host=String(ep.host||'').replace(/:\d+$/,'');
 if(/^[A-Za-z0-9.-]{3,253}$/.test(host))return host+':'+PORT;
 throw Error('warp-endpoint-missing');
}
function profileFrom(response,privateKey){
 const config=response?.config||{},peer=Array.isArray(config.peers)?config.peers[0]:null;
 const v4=config.interface?.addresses?.v4,v6=config.interface?.addresses?.v6;
 const addresses=[];
 if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(String(v4||'')))addresses.push(v4+'/32');
 if(/^[0-9A-Fa-f:]{2,45}$/.test(String(v6||'')))addresses.push(v6+'/128');
 if(!addresses.length||!BASE64_KEY.test(peer?.public_key||''))throw Error('warp-registration-incomplete');
 if(typeof response.id!=='string'||!/^[A-Za-z0-9-]{8,80}$/.test(response.id))throw Error('warp-registration-incomplete');
 return {provider:'warp',id:response.id,token:typeof response.token==='string'?response.token.slice(0,200):'',
  privateKey,peerPublicKey:peer.public_key,addresses,endpoint:endpointFrom(peer),dns:['1.1.1.1','1.0.0.1'],mtu:1280,
  createdAt:Date.now()};
}
async function registerWarp({fetchImpl,now=()=>new Date()}){
 if(typeof fetchImpl!=='function')throw Error('warp-fetch-missing');
 const keys=generateKeyPair();
 const response=await fetchImpl(API,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
  headers:{'Content-Type':'application/json; charset=UTF-8','User-Agent':'okhttp/3.12.1','CF-Client-Version':'a-6.30-3596'},
  body:JSON.stringify({key:keys.publicKey,install_id:'',fcm_token:'',tos:now().toISOString(),model:'PC',serial_number:'',locale:'en_US'})});
 if(!response.ok)throw Error('warp-registration-http-'+response.status);
 const text=await response.text();if(text.length>64*1024)throw Error('warp-registration-too-large');
 let data;try{data=JSON.parse(text)}catch{throw Error('warp-registration-invalid')}
 return profileFrom(data,keys.privateKey);
}
module.exports={registerWarp,profileFrom,endpointFrom,API,TERMS_URL};
