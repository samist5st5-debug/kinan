'use strict';
// Only progressive HTTP files. No manifest parsing, segment joining or key handling.
function isDirectMedia({url,mime,kind='video',drm=false,encrypted=false}){
 if(drm||encrypted||kind!=='video'||!/^video\/(mp4|webm)(?:;|$)/i.test(String(mime||'')))return false;
 try{const u=new URL(url);if(!/^https?:$/.test(u.protocol)||/\.(?:m3u8|mpd|m4s|m4f|cmfv|cmfa|ts)$/i.test(u.pathname))return false;for(const key of ['range','bytestart','byteend'])if(u.searchParams.has(key))return false;return true}catch{return false}
}
module.exports={isDirectMedia};
