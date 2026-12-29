'use strict';
// KINAN photo gallery: Wikimedia Commons (MediaWiki, open source; every file carries a free licence). Only the curated
// «Featured pictures» categories below are used — landscapes, sunsets, mountains, forests, flowers, architecture — so the gallery
// has no portraits, people or adult material, and every picture is at least 1920px wide. The page never sees an address: KINAN fetches the
// catalogue from the fixed API host, then one image at a time from upload.wikimedia.org, and returns a re-encoded JPEG data
// URL. Nothing about the user is sent (no cookies, no identifiers, no search text; a generic client name only).
const API='https://commons.wikimedia.org/w/api.php';
const CATEGORIES=['Featured_pictures_of_landscapes','Featured_pictures_of_sunsets','Featured_pictures_of_mountains','Featured_pictures_of_forests','Featured_pictures_of_flowers','Featured_pictures_of_architecture'];
const PER_CATEGORY=150,MAX_BYTES=14*1024*1024,UA='KINANBrowser-WallpaperGallery/1.0';
const IMAGE_HOSTS=new Set(['upload.wikimedia.org','thumb.wikimedia.org']);

function registerWallpaperOnlineIpc({handle,serviceFetch,nativeImage}){
 let catalog=null,loading=null;const thumbs=new Map();
 async function get(url,asText){
  const u=new URL(url);if(u.protocol!=='https:'||(!IMAGE_HOSTS.has(u.hostname)&&u.hostname!=='commons.wikimedia.org'))throw Error('host');
  const res=await serviceFetch(u.href,{signal:AbortSignal.timeout(20000),headers:{'User-Agent':UA,'Accept':asText?'application/json':'image/*'}});
  if(!res.ok)throw Error('http-'+res.status);
  const buf=Buffer.from(await res.arrayBuffer());if(buf.length>MAX_BYTES)throw Error('too-large');
  return asText?buf.toString('utf8'):buf;
 }
 async function category(name){
  const url=API+'?action=query&format=json&generator=categorymembers&gcmtitle=Category:'+name+'&gcmtype=file&gcmlimit='+PER_CATEGORY+
   '&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1920';
  const json=JSON.parse(await get(url,true)),out=[];
  for(const page of Object.values(json?.query?.pages||{})){
   const info=page?.imageinfo?.[0];if(!info||info.mime!=='image/jpeg'||!info.thumburl)continue;
   const ratio=info.width/info.height;if(info.width<1920||info.height<1080||ratio<1.3||ratio>2.3)continue;
   let host='';try{host=new URL(info.thumburl).hostname}catch{continue}if(!IMAGE_HOSTS.has(host))continue;
   out.push({full:info.thumburl,title:String(page.title||'').replace(/^File:/,'').slice(0,120)});
  }
  return out.sort((a,b)=>a.title.localeCompare(b.title));
 }
 // Round-robin over the categories, so neighbouring pictures differ.
 async function load(){
  if(catalog)return catalog;
  if(!loading)loading=(async()=>{
   const lists=[];for(const name of CATEGORIES){try{lists.push(await category(name))}catch{lists.push([])}}
   const items=[];for(let i=0;lists.some(l=>i<l.length);i++)for(const l of lists)if(i<l.length)items.push(l[i]);
   if(items.length)catalog=items;return items;
  })().finally(()=>{loading=null});
  return loading;
 }
 // Re-encoding through nativeImage guarantees the page only ever gets a plain JPEG, whatever the host sent.
 function jpeg(buf,maxDataLength,maxWidth){
  let image=nativeImage.createFromBuffer(buf);if(image.isEmpty())return null;
  if(maxWidth){const {width,height}=image.getSize();if(width>maxWidth)image=image.resize({width:maxWidth,height:Math.max(1,Math.round(height*maxWidth/width)),quality:'good'})}
  for(let q=82;q>=40;q-=14){const data='data:image/jpeg;base64,'+image.toJPEG(q).toString('base64');if(data.length<=maxDataLength)return data}
  return null;
 }
 // photo(index, size): 'preview' is the small Home card picture; anything else is the wallpaper itself (never in a private window).
 handle('wallpaper-online-photo',async(p,index,size)=>{
  const thumb=size==='thumb',preview=size==='preview'||thumb;
  if(p.private&&!preview)return null;
  try{
   const items=await load();if(!items.length)return null;
   const at=((Number.isInteger(index)?index:0)%items.length+items.length)%items.length,item=items[at];
   // A picker thumbnail is cached in memory (a few KB each), so reopening the picker does not download the pictures again.
   if(thumb&&thumbs.has(at))return{index:at,count:items.length,title:item.title,data:thumbs.get(at)};
   const bytes=await get(item.full),data=thumb?jpeg(bytes,120000,360):preview?jpeg(bytes,500000,640):jpeg(bytes,2400000);
   if(thumb&&data){if(thumbs.size>=200)thumbs.delete(thumbs.keys().next().value);thumbs.set(at,data)}
   return data?{index:at,count:items.length,title:item.title,data}:null;
  }catch{return null}
 });
}
module.exports={registerWallpaperOnlineIpc};
