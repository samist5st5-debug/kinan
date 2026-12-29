'use strict';
// Video subtitles, naming what is playing: identifyVideo(document,href) reads the top page and returns
// {site,type:'movie'|'tv',title,show,season,episode,episodeTitle,year,imdbId} with what it could find (null fields
// otherwise). Site parsers first (Netflix, Shahid, YouTube, Prime Video, Disney+, OSN+), then the page's own
// structured data (JSON-LD Movie/TVEpisode/VideoObject, og:title/og:type) and finally document.title.
// It is self-contained like subtitle-core.js: video-subtitles-page.js injects identifyVideo.toString() into the page's
// isolated world, and scripts/video-subtitles-qa.js runs it on synthetic pages (linkedom), so it uses textContent and
// querySelector only (no innerText, no layout).

function identifyVideo(doc,href){
 const AR_DIGITS='٠١٢٣٤٥٦٧٨٩';
 const digits=s=>String(s==null?'':s).replace(/[٠-٩]/g,d=>String(AR_DIGITS.indexOf(d)));
 // "الموسم الثاني الحلقة الحادية والعشرون" -> "الموسم 2 الحلقة 21": ordinals 1..39 after الموسم / الحلقة.
 const UNITS={'اول':1,'اولي':1,'حادي':1,'حاديه':1,'ثاني':2,'ثانيه':2,'ثالث':3,'ثالثه':3,'رابع':4,'رابعه':4,'خامس':5,'خامسه':5,'سادس':6,'سادسه':6,'سابع':7,'سابعه':7,'ثامن':8,'ثامنه':8,'تاسع':9,'تاسعه':9,'عاشر':10,'عاشره':10};
 const TENS={'عشرون':20,'عشرين':20,'ثلاثون':30,'ثلاثين':30};
 const fold=w=>w.replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة$/,'ه').replace(/^ال/,'');
 function ordinals(s){
  return s.replace(/(الموسم|الحلقة)\s+(ال[\u0621-\u064A]+)(?:\s+(عشرة?(?![\u0621-\u064A])|و\s?ال(?:عشرون|عشرين|ثلاثون|ثلاثين)))?/g,(all,word,first,second)=>{
   const a=fold(first),unit=UNITS[a],tens=TENS[a];
   if(tens)return word+' '+tens;
   if(!unit)return all;
   if(!second)return a==='حادي'||a==='حاديه'?all:word+' '+unit;
   return word+' '+(unit+(/^عشرة?$/.test(second)?10:TENS[fold(second.replace(/^و\s?/,''))]));
  });
 }
 const clean=s=>{let v=ordinals(digits(s)).replace(/\s+/g,' ').trim();
  // A release name written with dots or underscores: "Show.Name.S01E02.720p".
  if(!/\s/.test(v)&&/[._].*(?:[Ss]\d{1,2}[Ee]\d{1,3}|(?:19|20)\d\d[._])/.test(v))v=v.replace(/[._]+/g,' ');return v};
 const text=sel=>{try{const el=doc.querySelector(sel);return el?clean(el.textContent):''}catch{return ''}};
 const meta=name=>{try{const el=doc.querySelector('meta[property="'+name+'"],meta[name="'+name+'"]');return el?clean(el.getAttribute('content')):''}catch{return ''}};
 let url;try{url=new URL(href)}catch{url=null}
 const host=url?url.hostname.replace(/^www\./,''):'';
 // Season/episode out of any label: S01E02, 1x02, "Season 1 Episode 2", "S1:E2", "S1 E2", "Season 1, Ep. 2",
 // Arabic "الموسم 1 الحلقة 2" / "م1:ح2", and a lone "Episode 2" / "الحلقة 2".
 function seasonEpisode(value){
  const s=clean(value);let m;
  if((m=/\bS(?:eason)?\s*(\d{1,2})\s*[:.,\-]?\s*E(?:p(?:isode)?\.?)?\s*(\d{1,3})\b/i.exec(s)))return {season:+m[1],episode:+m[2]};
  if((m=/\bSeason\s*(\d{1,2})\s*[,:\-]?\s*(?:Episode|Ep\.?)\s*(\d{1,3})/i.exec(s)))return {season:+m[1],episode:+m[2]};
  if((m=/(?:^|[^\d])(\d{1,2})x(\d{2,3})(?:[^\d]|$)/.exec(s)))return {season:+m[1],episode:+m[2]};
  if((m=/(?:الموسم|موسم|م)\s*(\d{1,2})\s*[:,،\-]?\s*(?:الحلقة|حلقة|ح)\s*(\d{1,3})/.exec(s)))return {season:+m[1],episode:+m[2]};
  if((m=/(?:\bEpisode|\bEp\.?|الحلقة|حلقة)\s*(\d{1,3})/i.exec(s))){
   const sm=/(?:\bSeason|الموسم|موسم)\s*(\d{1,2})/i.exec(s);
   return {season:sm?+sm[1]:null,episode:+m[1]};
  }
  return null;
 }
 // A show name with the episode label and site suffixes taken off.
 // Trailing " : Free Download, Borrow, and Streaming : Internet Archive", " | Watch online free" and the like.
 const AR_SITE=/ايجي بست|إيجي بست|ماي سيما|عرب سيد|اون لاين|أون لاين|شاهد|مترجم|egybest/i;
 const SITE_WORDS=/\b(?:free|download|borrow|stream(?:ing)?|watch|online|archive|official|full (?:movie|episode)|hd|tv|player)\b|\.(?:com|net|org|tv)\b/i;
 function dropSiteTail(value){
  let v=value;
  for(let i=0;i<4;i++){const m=/^(.*\S)\s+[|:\-–—]\s+([^|:\-–—]+)$/.exec(v);if(!m||!(SITE_WORDS.test(m[2])||AR_SITE.test(m[2]))||m[1].length<2)break;v=m[1]}
  return v;
 }
 // What sites add after a name: quality, subtitled/dubbed, "watch online". Taken off the end, one at a time.
 const JUNK=/[\s\-–—|:,]+(?:مترجمة?|مدبلجة?|اون ?لاين|أون ?لاين|كاملة?|بجودة(?: \S+)?|(?:و)?ال[أا]خيرة|HD|FHD|UHD|4K|(?:2160|1080|720|480)p|WEB-?DL|WEBRip|BluRay|BRRip|HDRip|x26[45]|Full (?:Movie|Episode)|(?:English|Eng|Arabic) (?:Sub(?:bed|title[sd]?)?|Dub(?:bed)?)|Subbed|Dubbed|(?:Watch )?Online Free|Free Online|Watch Online)$/i;
 function dropJunk(value){
  let v=value,cut=false;
  for(let i=0;i<10;i++){const next=v.replace(JUNK,'');if(next===v)break;v=next;cut=true}
  // A bare year at the end is part of some names ("Blade Runner 2049"): it is taken as the year only when it stood
  // before such words, or the page calls it a film in Arabic.
  const m=/^(.*\S)\s+((?:19[3-9]\d|20[0-4]\d))$/.exec(v);
  if(m&&(cut||/(?:^|\s)فيلم\s/.test(v))){bareYear=+m[2];v=m[1]}
  return v;
 }
 let bareYear=null;
 function stripTitle(value){
  return dropJunk(dropSiteTail(clean(value)).replace(/^(.*\((?:19|20)\d\d\))\s*[|\-–—:][^()]*$/,'$1'))
   .replace(/\s*[|\-–—]\s*(?:Netflix|YouTube|Prime Video|Amazon\.?\w*|Disney\+|Shahid|شاهد|OSN\+?|OSNplus|Vimeo|Watch.*)$/i,'').replace(/\s+on Vimeo$/i,'')
   .replace(/^(?:Watch|شاهد|مشاهدة|تحميل)\s+/i,'')
   .replace(/\b(?:S(?:eason)?\s*\d{1,2}\s*[:.,\-]?\s*E(?:p(?:isode)?\.?)?\s*\d{1,3}|Season\s*\d+.*|\d{1,2}x\d{2,3})\b.*$/i,'')
   .replace(/\s*(?:الموسم|موسم)\s*\d+.*$/,'').replace(/\s*(?:الحلقة|حلقة)\s*\d+.*$/,'')
   .replace(/\bEp(?:isode|\.)?\s*\d{1,3}\b.*$/i,'')
   .replace(/^(?:مسلسل|فيلم|انمي|أنمي)\s+/,'')
   .replace(/[\s:|\-–—,]+$/,'').trim();
 }
 const yearOf=s=>{const m=/\b(19[3-9]\d|20[0-4]\d)\b/.exec(digits(s||''));return m?+m[1]:null};
 const out={site:'generic',type:null,title:'',show:'',season:null,episode:null,episodeTitle:'',year:null,imdbId:null};
 function setEpisode(se){if(se){if(se.season!=null)out.season=se.season;out.episode=se.episode}}

 // Structured data first gathered (used by every parser as a fallback).
 const ld=[];
 try{for(const s of doc.querySelectorAll('script[type="application/ld+json"]')){
  try{const v=JSON.parse(s.textContent||'');const walk=n=>{if(!n||typeof n!=='object'||ld.length>40)return;if(Array.isArray(n)){n.forEach(walk);return}
   if(n['@type'])ld.push(n);if(n['@graph'])walk(n['@graph']);};walk(v)}catch{}
 }}catch{}
 const typeOf=n=>[].concat(n['@type']||[]).map(String);
 function fromLd(){
  const ep=ld.find(n=>typeOf(n).some(t=>/^(TVEpisode|Episode)$/.test(t)));
  if(ep){
   out.type='tv';
   const series=ep.partOfSeries||ep.partOfTVSeries||{};
   const season=ep.partOfSeason||{};
   out.show=out.show||clean(series.name||'');
   out.episodeTitle=out.episodeTitle||clean(ep.name||'');
   if(out.season==null&&season.seasonNumber!=null)out.season=+digits(season.seasonNumber)||null;
   if(out.episode==null&&ep.episodeNumber!=null)out.episode=+digits(ep.episodeNumber)||null;
   if(out.year==null)out.year=yearOf(ep.datePublished||ep.dateCreated||series.startDate||'');
   return true;
  }
  const movie=ld.find(n=>typeOf(n).some(t=>/^(Movie|VideoObject|TVSeries)$/.test(t)));
  if(movie){
   if(typeOf(movie).includes('TVSeries')){out.type='tv';out.show=out.show||clean(movie.name||'')}
   else{out.type=out.type||(typeOf(movie).includes('Movie')?'movie':null);out.title=out.title||clean(movie.name||'')}
   if(out.year==null)out.year=yearOf(movie.datePublished||movie.dateCreated||movie.uploadDate||movie.startDate||'');
   return true;
  }
  return false;
 }
 function imdb(){
  for(const n of ld){const same=[].concat(n.sameAs||[]).map(String).find(x=>/imdb\.com\/title\/tt\d+/.test(x));if(same)return /tt\d+/.exec(same)[0]}
  try{const a=doc.querySelector('a[href*="imdb.com/title/tt"]');if(a){const m=/tt\d{5,10}/.exec(a.getAttribute('href'));if(m)return m[0]}}catch{}
  return null;
 }

 if(/(^|\.)netflix\.com$/.test(host)){
  out.site='netflix';
  // Player title: <div data-uia="video-title"><h4>Show</h4><span>S1:E3</span><span>Episode name</span></div>.
  const box=doc.querySelector('[data-uia="video-title"]');
  if(box){
   const h=box.querySelector('h4,h3,h2');const spans=[...box.querySelectorAll('span')].map(s=>clean(s.textContent)).filter(Boolean);
   const head=h?clean(h.textContent):clean(box.textContent);
   const se=spans.map(seasonEpisode).find(Boolean);
   if(se){out.type='tv';out.show=head;setEpisode(se);out.episodeTitle=spans.find(s=>!seasonEpisode(s))||''}
   else{out.type='movie';out.title=head}
  }
  if(!out.title&&!out.show){const t=stripTitle(text('.watch-title,.ellipsize-text h4')||meta('og:title')||doc.title||'');if(t&&!/^netflix$/i.test(t))out.title=t}
 }else if(/(^|\.)shahid\.mbc\.net$/.test(host)){
  out.site='shahid';
  fromLd();
  const label=meta('og:title')||text('h1')||doc.title||'';
  const se=seasonEpisode(label)||seasonEpisode(decodeURIComponent(url?url.pathname:'').replace(/-/g,' '));
  if(se){out.type='tv';setEpisode(se);out.show=out.show||stripTitle(label)}
  else if(!out.title&&!out.show)out.title=stripTitle(label);
  // /ar/player/episodes/<Show-Name-season-1-episode-3>/id-123 : the slug names the show when nothing else does.
  if(!out.show&&!out.title&&url){const m=/\/(?:episodes|movies|series)\/([^/]+)\//.exec(decodeURIComponent(url.pathname));
   if(m)out.show=stripTitle(m[1].replace(/-/g,' ').replace(/\b(?:season|episode)\b.*$/i,''))}
 }else if(/(^|\.)youtube\.com$/.test(host)||host==='youtu.be'){
  out.site='youtube';
  const t=text('h1.ytd-watch-metadata yt-formatted-string')||text('h1.title')||meta('og:title')||meta('title')||clean(doc.title).replace(/\s*-\s*YouTube$/,'');
  const se=seasonEpisode(t);
  if(se){out.type='tv';setEpisode(se);out.show=stripTitle(t)}else{out.title=stripTitle(t)}
  out.year=yearOf(t);
 }else if(/(^|\.)primevideo\.com$/.test(host)||/(^|\.)amazon\.[a-z.]+$/.test(host)){
  out.site='prime';
  const head=text('.atvwebplayersdk-title-text')||text('[data-automation-id="title"]');
  const sub=text('.atvwebplayersdk-subtitle-text');
  const se=seasonEpisode(sub);
  if(se){out.type='tv';out.show=head;setEpisode(se);out.episodeTitle=clean(sub.replace(/^.*?(?:Ep\.?|Episode|E)\s*\d+\s*/i,''))}
  else if(head){out.type=sub?null:'movie';out.title=head}
  if(!head){fromLd();const t=meta('og:title')||doc.title||'';const s2=seasonEpisode(t);if(s2){out.type='tv';setEpisode(s2);out.show=out.show||stripTitle(t.replace(/^(?:Prime Video|Amazon\.\w+)\s*:\s*/i,''))}
   else if(!out.title&&!out.show)out.title=stripTitle(t.replace(/^(?:Prime Video|Amazon\.\w+)\s*:\s*/i,'').replace(/^Watch\s+/i,''))}
 }else if(/(^|\.)disneyplus\.com$/.test(host)){
  out.site='disney';
  const head=text('.title-field')||text('[data-testid="title-field"]')||text('[data-testid="playback-title"]');
  const sub=text('.subtitle-field')||text('[data-testid="subtitle-field"]');
  const se=seasonEpisode(sub);
  if(se){out.type='tv';out.show=head;setEpisode(se);out.episodeTitle=clean(sub.replace(/^.*?E(?:p(?:isode)?)?\.?\s*\d+\s*[:\-]?\s*/i,''))}
  else if(head){out.type='movie';out.title=head}
  if(!head){fromLd();if(!out.title&&!out.show)out.title=stripTitle(meta('og:title')||doc.title||'')}
 }else if(/(^|\.)osnplus\.com$/.test(host)||/(^|\.)osn\.com$/.test(host)){
  out.site='osn';
  fromLd();
  const label=text('[data-testid="player-title"]')||text('.player-title')||meta('og:title')||doc.title||'';
  const sub=text('[data-testid="player-subtitle"]')||text('.player-subtitle');
  const se=seasonEpisode(sub)||seasonEpisode(label);
  if(se){out.type='tv';setEpisode(se);out.show=out.show||stripTitle(label)}
  else if(!out.title&&!out.show){out.title=stripTitle(label)}
 }
 // Generic (and the fallback for a site parser that found nothing): JSON-LD, then og:, then the document title.
 if(!out.title&&!out.show){
  fromLd();
  if(!out.title&&!out.show){
   const t=meta('og:title')||clean(doc.title||'');
   const se=seasonEpisode(t);
   const ogType=meta('og:type');
   if(se||/episode/i.test(ogType)){out.type='tv';setEpisode(se);out.show=stripTitle(t)}
   else{out.title=stripTitle(t);if(/movie/i.test(ogType))out.type='movie'}
  }
 }
 // No episode yet: the tab's title (a single-page site often leaves og:title and its structured data on the show) or
 // the address (/season-2/episode-5, name-s02e05) may name it. Only a season with its episode, or "الحلقة", counts.
 if(out.episode==null){
  let path='';try{path=decodeURIComponent(url.pathname).replace(/[-_\/]+/g,' ')}catch{}
  for(const source of [clean(doc.title||''),out.title,path]){
   const se=seasonEpisode(source);
   if(!se||(se.season==null&&!/حلقة|الحلقة/.test(source)))continue;
   if(source===path&&!/\bS\d{1,2}\s?E\d{1,3}\b|\bseason \d{1,2} episode \d{1,3}\b|الحلقة/i.test(path))continue;
   setEpisode(se);out.type='tv';out.show=stripTitle(out.show||out.title);out.title='';break;
  }
 }
 // The site's own name is not a film ("Netflix" while the player's title is hidden).
 for(const field of ['title','show'])if(/^(?:netflix|youtube|shahid|شاهد|prime video|disney\+|osn\+?|vimeo)$/i.test(out[field]))out[field]='';
 // "Title (1968)": the year comes off the name.
 for(const field of ['title','show']){const m=/\s*\((19[3-9]\d|20[0-4]\d)\)\s*$/.exec(out[field]);if(m){if(out.year==null)out.year=+m[1];out[field]=out[field].slice(0,m.index).trim()}}
 if(out.type==null)out.type=out.episode!=null?'tv':(out.show?'tv':'movie');
 if(out.type==='tv'&&!out.show){out.show=out.title;out.title=''}
 if(out.year==null)out.year=bareYear;
 if(out.year==null)out.year=yearOf(meta('video:release_date')||meta('og:video:release_date')||'');
 out.imdbId=imdb();
 out.title=out.title.slice(0,200);out.show=out.show.slice(0,200);out.episodeTitle=out.episodeTitle.slice(0,200);
 return out;
}

// titleKey(info): one stable key per film or episode, for the cache and the remembered offset.
function titleKey(info){
 const name=String(info?.show||info?.title||'').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu,' ').trim().slice(0,120);
 if(!name)return '';
 // A series with no episode number would share one key (one cached file, one offset) across every episode.
 if(info.type==='tv')return info.episode==null?'':'tv:'+name+':s'+(info.season??0)+'e'+info.episode;
 return 'movie:'+name+(info.year?':'+info.year:'');
}

module.exports={identifyVideo,titleKey};
