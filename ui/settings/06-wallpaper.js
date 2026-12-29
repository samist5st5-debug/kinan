 // Themes page, under the ready-made themes: «Wallpaper» (source, folder, the theme-wallpaper gallery, choose a picture,
 // your saved picture) and «Wallpaper adjustments» (gradients, colour, dim, position). Both fold, folded at first, so
 // the page stays short; nothing else in the window folds. The folder also feeds the Home wallpaper-preview card.
 // Online photo gallery (Lorem Picsum, open source): not a grid here. Choosing it turns on the Home wallpaper card, which then
 // shows the photos one by one (arrows); its picture is saved like a picture chosen from disk («image» mode).
 function setOnlineWallpaper(index){
  return Promise.resolve(api.wallpaperOnlinePhoto?.(index,'full')).then(r=>{
   if(typeof r?.data!=='string'||!r.data.startsWith('data:image/jpeg;base64,'))return false;
   try{localStorage.setItem('kinan-wallpaper-v1',r.data)}catch{return false}
   window.KINAN_HOME_APPEARANCE.setImage(r.data);p().wallpaper.mode='image';leaveHomeColour();save();appearance();
   if(studioRoot())redrawLook('background');
   return true;
  }).catch(()=>false);
 }
 window.KINAN_ONLINE_WALLPAPER_SET=setOnlineWallpaper;
 function showGalleryCard(){
  const x=ensure();if(p().wallpaper.mode==='folder')p().wallpaper.mode=localStorage.getItem('kinan-wallpaper-v1')?'image':'gradient';
  x.home.sections.wallpaperPreview=true;save();appearance();
  try{homeBoard.wallStart()}catch{}
  closeDialog();
 }
 // The two wallpapers of the theme: its gradient (the bars' own wash, painted by zen-sheet.css) and its calm solid colour.
 document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-kx-wall-set]');if(!b)return;
  e.preventDefault();const w=p().wallpaper;
  const kind=b.dataset.kxWallSet;
  // «Theme gradient» applies at once (it is the theme's own wash, there is nothing to choose). «Solid colour» applies the theme's
  // calm colour and opens the calm colours of the other themes; a press on one keeps that colour (custom).
  if(kind==='grad'){w.mode='gradient';w.off=false;wallBrowse=''}
  else if(kind==='mute'){
   if(w.mode==='color'&&w.colorSource==='mute'){wallBrowse=wallBrowseNow()==='mute'?'':'mute';redrawLook(custom);return}
   w.mode='color';w.colorSource='mute';w.off=false;wallBrowse='mute';
  }
  else if(kind.startsWith('mute:')){w.mode='color';w.colorSource='custom';w.color=kind.slice(5);w.off=false}
  else return;
  window.KINAN_HOME_APPEARANCE.setFolderImage('');leaveHomeColour();save();appearance();redrawLook(custom);
 });
 // Live thumbnails of the gallery (g<n>) and the wallpaper folder (f<n>): fetched three at a time by the main process (scaled to 360px),
 // kept in memory for the session and painted in place, so opening the picker never redraws the page when they arrive.
 const wallThumbs=new Map(),wallFailed=new Set(),wallShown={gallery:12,folder:12};
 let wallBrowse=null,wallGalleryCount=0,wallPrevMode='',wallHydrating=false;
 function wallBrowseNow(){const w=p().wallpaper;return wallBrowse!==null?wallBrowse:w.mode==='folder'?'folder':''}
 function wallResetFolderThumbs(){for(const k of [...wallThumbs.keys()])if(k[0]==='f')wallThumbs.delete(k);for(const k of [...wallFailed])if(k[0]==='f')wallFailed.delete(k);wallShown.folder=12}
 const wallThumbAttr=key=>' data-kx-thumb="'+key+'"'+(wallThumbs.has(key)?' style="background-image:url(\''+wallThumbs.get(key)+'\')"':'');
 function wallPaint(key){const d=wallThumbs.get(key);if(!d)return;for(const n of document.querySelectorAll('[data-kx-thumb="'+key+'"]'))n.style.backgroundImage="url('"+d+"')"}
 function wallFetch(key){
  const kind=key[0]==='g'?'gallery':'folder',index=Number(key.slice(1));
  return Promise.resolve(kind==='gallery'?api.wallpaperOnlinePhoto?.(index,'thumb'):api.wallpaperFolderImage?.(index,'thumb')).then(r=>{
   if(typeof r?.data==='string'&&r.data.startsWith('data:image/jpeg;base64,')){
    wallThumbs.set(key,r.data);wallPaint(key);
    if(kind==='gallery'&&!wallGalleryCount&&r.count){wallGalleryCount=r.count;if(wallBrowseNow()==='gallery'&&studioRoot())redrawLook('background')}
   }else wallFailed.add(key);
  }).catch(()=>{wallFailed.add(key)});
 }
 function wallHydrate(){
  if(wallHydrating)return;wallHydrating=true;
  const next=()=>[...new Set([...document.querySelectorAll('[data-kx-thumb]')].filter(n=>!n.style.backgroundImage).map(n=>n.dataset.kxThumb))].filter(k=>!wallThumbs.has(k)&&!wallFailed.has(k));
  (async()=>{for(let q=next();q.length;q=next())await Promise.all(q.slice(0,3).map(wallFetch))})().finally(()=>{wallHydrating=false});
 }
 function wallThumbGrid(kind,count,selected){
  const shown=Math.min(count,wallShown[kind]),mark=kind==='gallery'?'g':'f';let html='<div class="kx-wall-thumbs">';
  for(let i=0;i<shown;i++)html+='<button type="button" class="kx-wall-pic'+(selected===i?' selected':'')+'" data-kx-wall-pick="'+kind+':'+i+'"'+wallThumbAttr(mark+i)+' aria-label="'+tr(kind==='gallery'?'hxOnlineGallery':'kxWallFolder')+' '+(i+1)+'"></button>';
  return html+'</div>'+(count>shown?'<button type="button" class="kx-text-action" data-kx-wall-more="'+kind+'">'+tr('kxWallMore')+'</button>':'');
 }
 document.addEventListener('click',e=>{
  const t=e.target.closest?.('[data-kx-wall-browse],[data-kx-wall-pick],[data-kx-wall-more]');if(!t)return;
  e.preventDefault();
  if(t.dataset.kxWallBrowse!==undefined){wallBrowse=wallBrowseNow()===t.dataset.kxWallBrowse?'':t.dataset.kxWallBrowse;redrawLook(custom);return}
  if(t.dataset.kxWallMore!==undefined){wallShown[t.dataset.kxWallMore]+=12;redrawLook(custom);return}
  const [kind,index]=t.dataset.kxWallPick.split(':');
  Promise.resolve(kind==='gallery'?setOnlineWallpaper(Number(index)):setFolderWallpaper(Number(index))).then(ok=>{if(!ok)h.notify('kxOperationFailed')});
 });
 function wallpaperGroups(){
  const w=p().wallpaper;
  const positions=[['center center','kxWallpaperCenter'],['top center','kxWallpaperTop'],['bottom center','kxWallpaperBottom'],['left center','kxWallpaperLeft'],['right center','kxWallpaperRight']];
  const info=folderInfo,every=[[0,'kxWallEveryLaunch'],[15,'kxWallEvery15'],[60,'kxWallEveryHour'],[1440,'kxWallEveryDay']];
  const folder=wallBrowseNow()!=='folder'?'':
   '<div class="kx-folder-row"><strong>'+(!info?tr('loading'):info.chosen?esc(info.name)+' · '+info.count+' '+tr('kxWallFolderImages'):tr('kxWallFolderNone'))+'</strong>'+
   '<button type="button" data-kx-action="wallpaper-folder-choose">'+tr('kxWallFolderChoose')+'</button>'+
   (info?.chosen?'<button type="button" data-kx-action="wallpaper-folder-next" '+(info.count?'':'disabled')+'>'+tr('kxWallFolderNext')+'</button><button type="button" data-kx-action="wallpaper-folder-clear">'+tr('kxWallFolderRemove')+'</button>':'')+'</div>'+
   (info?.chosen&&!info.count?'<p class="kx-note kx-warning">'+tr('kxWallFolderEmpty')+'</p>':'')+
   '<label class="kx-select"><span>'+tr('kxWallFolderEvery')+'</span><select data-kx-wall-every>'+every.map(([v,key])=>'<option value="'+v+'" '+(w.every===v?'selected':'')+'>'+tr(key)+'</option>').join('')+'</select></label>';
  // Zen-style picker (sami, 2026-11-25): a «Wallpapers» switch, then one grid of picture tiles with the name under each. The gallery,
  // the folder and your saved picture show a LIVE thumbnail of a real image; the tile you open (gallery, folder, solid colour) lists
  // the real pictures below it, and a press on one makes it the wallpaper.
  const T=window.KINAN_THEME;
  // Off: Home shows the theme gradient and the tiles rest (home-appearance.js normalize keeps w.off only with the gradient).
  const browse=wallBrowseNow(),mute=T.gradientOf(ensure().look).mute,on=!w.off,count=info?.chosen?info.count:0;
  const muteOn=w.mode==='color'&&w.colorSource==='mute',solid=window.KINAN_HOME_APPEARANCE.solidColor(w,ensure().look);
  const wtile=(attrs,label,art,sel,extra)=>'<button type="button" class="kx-wall-tile'+(sel?' selected':'')+(extra||'')+'" '+attrs+' aria-pressed="'+(!!sel)+'"><span class="kx-wall-art">'+art+'</span><strong>'+tr(label)+'</strong></button>';
  const live=(extra,key)=>'<span class="kx-wall-live '+extra+'"'+(key?wallThumbAttr(key):'')+'></span>';
  const folderArt=count?live('','f'+(w.folderIndex%count)):'<span class="kx-wall-live kx-wall-ph">'+KinanIcons.svg('folder')+'</span>';
  const tiles=wtile('data-kx-action="choose-wallpaper"','kxWallAddImage','<span class="kx-wall-add">'+KinanIcons.svg('plus')+'</span>',false,' is-add')+
   // Opens the folder's pictures like the gallery; only a press on a picture makes the folder the wallpaper (sami, 2026-11-25).
   wtile('data-kx-wall-browse="folder"','kxWallFolder',folderArt,w.mode==='folder'||browse==='folder')+
   wtile('data-kx-wall-browse="gallery"','hxOnlineGallery',live('','g0'),browse==='gallery')+
   (localStorage.getItem('kinan-wallpaper-v1')?wtile('data-wall-image','hxYourImage',live('kx-wall-current'),w.mode==='image'):'')+
   // The tile shows the very layers Home paints (the theme's wash over its veil and page), not a picture of them.
   wtile('data-kx-wall-set="grad"','kxWallGradient','<span class="kx-wall-live kx-wall-theme" style="background:var(--home-sky,var(--wash,linear-gradient(transparent,transparent))),var(--sheet-fill),var(--page,var(--surface))"></span>',w.mode==='gradient')+
   wtile('data-kx-wall-set="mute"','kxWallMute','<span class="kx-wall-live" style="background-color:'+esc(w.mode==='color'?solid:mute)+'"></span>',w.mode==='color');
  const panel=browse==='gallery'?'<div class="kx-wall-panel">'+wallThumbGrid('gallery',wallGalleryCount||12,-1)+'<button type="button" class="kx-text-action" data-kx-action="wall-gallery">'+tr('kxWallGalleryHome')+'</button></div>':
   browse==='folder'?'<div class="kx-wall-panel">'+folder+(count?wallThumbGrid('folder',count,w.mode==='folder'?w.folderIndex:-1):'')+'</div>':
   // The theme's calm colour first (it follows the theme), then every ready colour's calm solid (kept as picked).
   browse==='mute'?'<div class="kx-wall-panel"><div class="kx-wall-thumbs"><button type="button" class="kx-wall-pic'+(muteOn?' selected':'')+'" data-kx-wall-set="mute" title="'+tr('kxWallMute')+'" aria-label="'+tr('kxWallMute')+'" style="background-color:'+esc(mute)+'"></button>'+T.colors.map(id=>'<button type="button" class="kx-wall-pic'+(w.mode==='color'&&!muteOn&&w.color===T.SETS[id].mute?' selected':'')+'" data-kx-wall-set="mute:'+T.SETS[id].mute+'" title="'+tr('kxLookAccent_'+id)+'" aria-label="'+tr('kxLookAccent_'+id)+'" style="background-color:'+T.SETS[id].mute+'"></button>').join('')+'</div></div>':'';
  setTimeout(wallHydrate,60);
  return group('kxWallSource',homeColourToggle()+'<label class="kx-toggle kx-wall-head"><span>'+tr('kxWallpapers')+'</span><input data-kx-wall-on type="checkbox" role="switch" '+(on?'checked':'')+'></label>'+
    '<div class="kx-wall-grid'+(on?'':' is-off')+'"'+(on?'':' inert')+'>'+tiles+'</div>'+(on?panel:''))+
   group('kxWallAdjust','<div class="kx-wall-controls">'+range('dim','hxDimming',Math.round(w.dim*100),80)+range('blur','wallBlur',w.blur,28)+range('overlay','hxOverlay',Math.round(w.overlay*100),80)+range('opacity','wallOpacity',Math.round(w.opacity*100))+
    '<label class="kx-select"><span>'+tr('kxWallpaperPosition')+'</span><select data-kx-position>'+positions.map(([v,key])=>'<option value="'+v+'" '+(w.position===v?'selected':'')+'>'+tr(key)+'</option>').join('')+'</select></label>'+
    '<label class="kx-select"><span>'+tr('hxImageFit')+'</span><select data-wall-fit><option value="cover" '+(w.fit==='cover'?'selected':'')+'>'+tr('hxCover')+'</option><option value="contain" '+(w.fit==='contain'?'selected':'')+'>'+tr('hxContain')+'</option></select></label></div>'+
    '<button type="button" class="kx-text-action danger" data-kx-action="remove-wallpaper">'+tr('removeWallpaper')+'</button>',{fold:true});
 }
