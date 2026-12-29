'use strict';
// Pure, local-only download metadata helpers. No network download service.
const fs=require('node:fs');
const path=require('node:path');
const {webOrigin}=require('./web-origin.js');
const MAX_NAME=180;
function safeDownloadFilename(input){
  let name=path.win32.basename(typeof input==='string'?input:'')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_')
    // Bidirectional controls (e.g. U+202E) make 'x\u202Efdp.exe' display as 'xexe.pdf': never keep them in a name.
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'')
    .replace(/[. ]+$/g,'');
  // A long name is shortened before its extension, never through it ('xxxx….exe' must stay an .exe).
  if(name.length>MAX_NAME){const ext=path.extname(name).slice(0,20);name=name.slice(0,MAX_NAME-ext.length).replace(/[. ]+$/g,'')+ext}
  if(!name||/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])\s*(?:\.|$)/i.test(name))name='download'+(path.extname(name)||'');
  return name;
}
// Pages that download a Blob without a filename yield Chromium's random
// GUID-style name with no extension, which Windows cannot open. Add the
// extension implied by the MIME type and prefer the page title over a GUID.
const MIME_EXT={'application/pdf':'.pdf','application/zip':'.zip','application/json':'.json','text/plain':'.txt','text/csv':'.csv','text/html':'.html',
 'image/jpeg':'.jpg','image/png':'.png','image/gif':'.gif','image/webp':'.webp','image/svg+xml':'.svg','image/avif':'.avif',
 'video/mp4':'.mp4','video/webm':'.webm','video/quicktime':'.mov','audio/mpeg':'.mp3','audio/mp4':'.m4a','audio/ogg':'.ogg','audio/wav':'.wav',
 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'.docx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'.xlsx',
 'application/vnd.openxmlformats-officedocument.presentationml.presentation':'.pptx','application/msword':'.doc','application/vnd.ms-excel':'.xls'};
const RANDOM_NAME=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Names that say nothing about the video (V11): a stream's generic file name, or an opaque CDN token such as
// Instagram's AQN…, are replaced by the page title the same way a blob's random name is.
const GENERIC_NAME=/^(?:hls|index|master|playlist|manifest|video|media|videoplayback|stream|file|download)$/i;
const opaqueName=stem=>RANDOM_NAME.test(stem)||GENERIC_NAME.test(stem)||/^[A-Za-z0-9_-]{24,}$/.test(stem)&&/\d/.test(stem)&&/[A-Za-z]/.test(stem);
// A page title without the site's name, unread-count prefix or quotes: "(3) Reel title • Instagram" -> "Reel title".
function cleanPageTitle(title){
  let t=String(title||'').replace(/^\(\d+\+?\)\s*/,'').trim();
  const post=/^(.+?)\s+on\s+(?:Instagram|Facebook|Threads|X)\s*:\s*["“«](.+?)["”»]?\s*$/i.exec(t);if(post)t=post[1].trim()+' - '+post[2].trim().slice(0,60);
  t=t.replace(/\s*(?:[•|·\-–—/:]|\bon\b)\s*(?:Instagram|X|Twitter|YouTube|TikTok|Facebook|Reddit|Vimeo|Telegram|WhatsApp|Snapchat|Dailymotion|Twitch)\b.*$/i,'').trim();
  return t.replace(/^["“”«»']+|["“”«»']+$/g,'').trim().slice(0,100);
}
function describedDownloadFilename(input,mimeType,pageTitle){
  let name=safeDownloadFilename(input);
  const mime=String(mimeType||'').split(';')[0].trim().toLowerCase();
  const typed=MIME_EXT[mime]||'';
  let ext=path.extname(name),stem=name.slice(0,name.length-ext.length);
  if(!/^\.[A-Za-z0-9]{1,8}$/.test(ext)){stem=name;ext=typed;}
  if(opaqueName(stem)){
    const title=safeDownloadFilename(cleanPageTitle(pageTitle));
    if(title&&title!=='download')stem=title.replace(/\.[A-Za-z0-9]{1,8}$/,'');
  }
  return safeDownloadFilename(stem+ext);
}
function uniqueDownloadDestination(folder,input,{exists=fs.existsSync,reserved=[]}={}){
  const name=safeDownloadFilename(input);
  const ext=path.extname(name),stem=name.slice(0,name.length-ext.length);
  const set=new Set(reserved.filter(v=>typeof v==='string').map(v=>path.resolve(v).toLowerCase()));
  for(let i=0;i<=1000;i++){
    const next=i?stem.slice(0,Math.max(1,MAX_NAME-ext.length-10))+' ('+i+')'+ext:name;
    const candidate=path.join(folder,next);
    if(!set.has(path.resolve(candidate).toLowerCase())&&!exists(candidate)&&!exists(candidate+'.kinanpart')&&!exists(candidate+'.kinanpart.json'))return candidate;
  }
  throw Error('download-destination-exhausted');
}
function normalizeFinishedDownload(d){
 if(!d||typeof d!=='object'||Array.isArray(d))return null;
 const status=['completed','cancelled','interrupted'].includes(d.status)?d.status:'interrupted';
 // "Resume" works only while the native Electron DownloadItem is still alive.
 // Never persist a false promise that an interrupted transfer can resume.
 const {canResume:_discard,...rest}=d;
 return {...rest,status,canResume:false};
}
function resumeAvailable(item,status){
 return !!item&&['paused','interrupted'].includes(status)&&
  typeof item.canResume==='function'&&item.canResume()===true;
}
// A web address's site (scheme and host); a blob: address gives the site that made it.
// The web origin a download came from; a page-made blob: counts as the page that made it (shared helper, web-origin.js).
function siteOf(url){return webOrigin(url,{blob:true})}
function sitesOf(d){return [d.site,siteOf(d.sourceUrl),siteOf(d.url)].filter(Boolean)}
// Two downloads are the same file when an address of one is in the other's redirect chain, or when they come from
// the same site with the same file name (as the site named it, before any " (1)") and, when both sizes are known,
// the same size: a sheet that changed since is a new file and is not asked about.
function sameDownload(earlier,record,chain){
  if(!earlier)return false;
  const urls=new Set([...chain,record.url,record.sourceUrl].filter(u=>u&&!/^blob:|^data:/i.test(u)));
  if((earlier.url&&urls.has(earlier.url))||(earlier.sourceUrl&&urls.has(earlier.sourceUrl)))return true;
  // Two different web addresses are two different files, whatever their name and size; only downloads that have no web address (blob:/data:, like WhatsApp Web or Google Sheets hand out) are matched by site and name.
  if((record.sourceUrl||record.url)||(earlier.sourceUrl||earlier.url))return false;
  const name=String(record.filename||'').toLowerCase();
  if(!name||String(earlier.filename||'').toLowerCase()!==name)return false;
  const mine=new Set(sitesOf(record));if(!sitesOf(earlier).some(site=>mine.has(site)))return false;
  return !(record.total>0&&earlier.total>0&&record.total!==earlier.total);
}
module.exports={cleanPageTitle,describedDownloadFilename,safeDownloadFilename,uniqueDownloadDestination,normalizeFinishedDownload,resumeAvailable,siteOf,sameDownload};
