// Address shown in the field: Arabic host names and paths read as Arabic, for display only.
// The real address (what copy, drag and Enter use) never changes: an Arabic host name is shown
// from its punycode only when every label is Arabic script, digits or hyphens (no mixed scripts),
// and a %XX run is decoded only when it spells non-ASCII letters with no spaces, controls or
// direction marks. Anything else stays exactly as the page reported it.
(function(root){
 'use strict';
 const BASE=36,TMIN=1,TMAX=26,SKEW=38,DAMP=700,INITIAL_BIAS=72,INITIAL_N=128;
 function adapt(delta,points,first){
  delta=first?Math.floor(delta/DAMP):delta>>1;delta+=Math.floor(delta/points);let k=0;
  while(delta>((BASE-TMIN)*TMAX)>>1){delta=Math.floor(delta/(BASE-TMIN));k+=BASE}
  return k+Math.floor((BASE-TMIN+1)*delta/(delta+SKEW));
 }
 function digit(code){if(code>=48&&code<58)return code-22;if(code>=65&&code<91)return code-65;if(code>=97&&code<123)return code-97;return BASE}
 // RFC 3492 decode of one label body (after "xn--"); null when it is not valid punycode.
 function punyDecode(input){
  const out=[];let n=INITIAL_N,i=0,bias=INITIAL_BIAS;const basic=input.lastIndexOf('-');
  for(let j=0;j<Math.max(0,basic);j++){const c=input.charCodeAt(j);if(c>=128)return null;out.push(c)}
  for(let index=basic>0?basic+1:0;index<input.length;){
   const old=i;let w=1;
   for(let k=BASE;;k+=BASE){
    if(index>=input.length)return null;const d=digit(input.charCodeAt(index++));if(d>=BASE)return null;
    i+=d*w;if(i>0x7fffffff)return null;const t=k<=bias?TMIN:k>=bias+TMAX?TMAX:k-bias;if(d<t)break;w*=BASE-t;
   }
   bias=adapt(i-old,out.length+1,old===0);n+=Math.floor(i/(out.length+1));i%=out.length+1;
   if(n>0x10ffff)return null;out.splice(i++,0,n);
  }
  try{return String.fromCodePoint(...out)}catch{return null}
 }
 const ARABIC_LABEL=/^[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF0-9-]+$/u;
 const HAS_ARABIC=/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;
 const BIDI_OR_CONTROL=/[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u;
 function displayHost(host){
  const labels=host.split('.');let changed=false;
  const shown=labels.map(label=>{
   if(!/^xn--/i.test(label))return label;
   const decoded=punyDecode(label.slice(4).toLowerCase());
   if(!decoded||!ARABIC_LABEL.test(decoded)||!HAS_ARABIC.test(decoded))return null;
   changed=true;return decoded;
  });
  if(shown.includes(null))return host;
  return changed?shown.join('.'):host;
 }
 // Decode each run of %XX bytes on its own; keep the run encoded when it is not UTF-8,
 // is plain ASCII (%20, %2F, %3F keep their meaning), or holds a space, control or direction mark.
 function displayEncoded(text){
  return text.replace(/(?:%[0-9A-Fa-f]{2})+/g,run=>{
   let decoded;try{decoded=decodeURIComponent(run)}catch{return run}
   if(!/[^\x00-\x7F]/.test(decoded)||/\s/u.test(decoded)||BIDI_OR_CONTROL.test(decoded))return run;
   if(/[\x00-\x7F]/.test(decoded))return run;
   return decoded;
  });
 }
 function displayAddress(address){
  const text=String(address||'');
  const match=/^(https?:\/\/)([^/?#]*)(.*)$/i.exec(text);
  if(!match)return text;
  const [,scheme,authority,rest]=match;
  const at=authority.lastIndexOf('@');
  const userinfo=at>=0?authority.slice(0,at+1):'',hostPort=at>=0?authority.slice(at+1):authority;
  const port=/:\d*$/.exec(hostPort)?.[0]||'',host=port?hostPort.slice(0,-port.length):hostPort;
  return scheme+userinfo+displayHost(host)+port+displayEncoded(rest);
 }
 const api={displayAddress,displayHost,punyDecode};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.KinanAddressDisplay=api;
})(typeof window!=='undefined'?window:globalThis);
