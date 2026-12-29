'use strict';
const {contextBridge, ipcRenderer}=require('electron');
const methods=[
  'quick-peek-action','canvas-state','canvas-save','canvas-snapshot','canvas-group',
  'canvas-open-group','canvas-open-tabs','canvas-close-tabs','canvas-save-session','canvas-export',
  'wallpaper-folder-state','wallpaper-folder-choose','wallpaper-folder-clear','wallpaper-folder-image',
  'wallpaper-online-photo','update-feed-state','update-feed-check','update-feed-download',
  'update-feed-cancel','update-feed-install','diagnostics-export','network-diagnostics',
  'feedback-email','field-history-sites','field-history-clear','autofill-never-list',
  'autofill-never-remove','site-permissions-list','site-permissions-reset','backup-export',
  'backup-import','translate-page','translate-hint','translate-hint-download','translate-hint-cancel',
  'translate-hint-never','translate-settings','translate-settings-set','translate-never-site-remove',
  'translate-packs-list','translate-packs-catalog','translate-packs-install','translate-packs-remove',
  'translate-packs-open-folder','note-get','note-set','notes-list','note-delete','notes-export',
  'site-style-state','site-style-get','site-style-list','site-style-save','site-style-enable',
  'site-style-delete','site-style-delete-all','site-style-pick','site-style-pick-cancel',
  'site-style-export','site-style-import','site-text-scale-set','reader-toggle','reader-prefs',
  'reader-prefs-set','reader-summarize','reader-summary-cancel','cookies-sites',
  'cookies-for-site','cookie-remove','cookies-remove-site','sessions-list','session-save',
  'session-update','session-rename','session-delete','session-open','adblock-report','adblock-site-off',
  'adblock-allowed-sites','adblock-allowed-remove','shortcut-run','shortcuts-set','group-action',
  'history-remove-selected','history-forget','download-source','app-icon-refresh','state','app-version',
  'new-tab','new-window','reorder-tab','duplicate-tab','reload-tab','pin-tab','mute-tab','close-tabs',
  'move-tab-window','group-tab','group-tabs','update-group','restore-tab','save-page','activate',
  'next-tab','previous-tab','close-tab','navigate','home','back','forward','reload','stop-loading',
  'private','bounds','bookmark-save','bookmark-folder-create','bookmark-folder-rename',
  'bookmark-folder-reorder','bookmark-folder-delete-tree','bookmark-update','bookmark-folder-delete',
  'bookmark-move','bookmark-remove','bookmark-export','bookmark-import','bookmark-bulk','bookmark-undo',
  'bookmark-copy-links','download-preference','download-control','download-open','download-retry',
  'download-folder-choose','history-query','history-remove','history-retention-get',
  'history-retention-set','private-site-cookies','private-suggest','site-permission-get','site-permission-set','page-behavior-set',
  'popup-allow-once','site-icon','site-icon-cached','add-app','launch-app','remove-app',
  'site-apps-list','site-apps-install-current','site-apps-install-url','site-apps-open',
  'site-apps-uninstall','clear-browsing-data','clear-on-exit-get','clear-on-exit-set','set-language',
  'ui-overlay','pass-click','prayer-timings','weather-data','weather-locate','weather-city-search',
  'weather-city-set','league-data','league-standings','league-teams','league-search','league-crest',
  'browser-preference','profile-update','system-info','system-default-apps','default-browser-state',
  'performance-preference','browser-settings-reset','ui-preferences','ui-preferences-set',
  'theme-import','theme-export','adblock-status','adblock-set-enabled','adblock-refresh',
  'show-ui-context-menu','themed-menu-pick','hint-view','side-peek','menu-surface','encrypted-status',
  'encrypted-select','encrypted-toggle','kinan-vpn-free-config','warp-status','warp-action',
  'warp-open-download','warp-open-client','kinan-vpn-state','kinan-vpn-import','kinan-vpn-action',
  'kinan-vpn-remove','vpn-profiles','vpn-action','vpn-open-settings','video-skip-settings',
  'video-skip-set','video-skip-current','video-skip-jump','video-subtitles-settings',
  'video-subtitles-set','video-subtitles-clear-cache','vault-password-action','sidebar-layout',
  'page-zoom','page-zoom-step','page-print','page-find','window-fullscreen',
  'window-exit-fullscreen','window-minimize','window-toggle-maximize','window-snap-layouts',
  'window-snap','window-close','vault-list','vault-save','vault-remove','vault-duplicates',
  'vault-remove-duplicates','vault-import-passwords','chrome-import-bookmarks','browser-import-sources',
  'browser-import-run','privacy-summary','clear-site-data','clear-all-site-data','autofill-settings',
  'login-session-preference','autofill-save-response','download-icon','download-open-file','download-edit-image',
  'download-remove','downloads-clear','multi-download-remove','browser-vpn-state','browser-vpn-reset',
  'adblock-set-cookies','hark-toggle','hark-state','accounts-list','account-create','account-rename',
  'account-recolor','account-clear','account-delete','account-menu','account-detach',
  'account-add-to-tab','close-site-group','floating-toggle','floating-open','capture-prefs',
  'capture-prefs-set','capture-folder-open','capture-edit-load','capture-edit-save',
  'capture-edit-export','capture-history','capture-pin','capture-ocr','capture-select-region',
  'capture-screenshot','capture-record-start','capture-record-cancel','capture-record-save',
  'site-dark-set','site-dark-mode','site-dark-sites','command-windows','command-move-tabs',
  'command-gather','command-close-window','command-aliases','command-alias-set','tab-preview',
  'split-view','sticky-notes-get','sticky-notes-set','clipboard-get','clipboard-paste','clipboard-pin',
  'clipboard-remove','clipboard-clear','clipboard-settings-set','price-watch-state','price-watch-add',
  'price-watch-remove','price-watch-settings','price-watch-check','price-watch-compare',
  'price-watch-offer','coupons-state','coupons-probe','coupons-try','coupons-settings','coupons-update',
  'pdf-editor-open','dns-state','dns-set','dns-test','vpn-split-state','vpn-split-set',
  'media-panel-list','media-panel-save','media-panel-save-zip',
  'media-panel-video-control','media-panel-clip','media-panel-clip-cancel','media-panel-clip-reveal','media-panel-clip-recover',
  'media-panel-image-data','media-panel-screenshot-data'
];
const api={};
api.bookmarkReorderSelected=(...args)=>ipcRenderer.invoke('kinan:bookmark-reorder-selected',...args);
// Synchronous on purpose: a closing window's last interface preferences must reach the profile before it unloads.
api.uiPreferencesFlush=value=>ipcRenderer.sendSync('kinan:ui-preferences-flush',value);
// Answers whether the drag started, so a list can say when the file was moved or deleted.
api.downloadDragStart=id=>ipcRenderer.invoke('kinan:download-drag',String(id));
api.uiStorageRecovery=()=>ipcRenderer.invoke('kinan:ui-storage-recovery');
for(const k of methods)api[k.replace(/-([a-z])/g,(_,a)=>a.toUpperCase())]=(...args)=>ipcRenderer.invoke('kinan:'+k,...args);
api.onWindowMaximized=fn=>{const cb=(_e,value)=>fn(value);ipcRenderer.on('kinan:window-maximized',cb);return()=>ipcRenderer.removeListener('kinan:window-maximized',cb)};
api.onWindowSnapped=fn=>{const cb=(_e,value)=>fn(!!value);ipcRenderer.on('kinan:window-snapped',cb);return()=>ipcRenderer.removeListener('kinan:window-snapped',cb)};
api.onSnapLayoutsClose=fn=>{const cb=()=>fn();ipcRenderer.on('kinan:snap-layouts-close',cb);return()=>ipcRenderer.removeListener('kinan:snap-layouts-close',cb)};
api.onUpdateFeedState=fn=>{const cb=(_e,state)=>fn(state||{});ipcRenderer.on('kinan:update-feed-state',cb);return()=>ipcRenderer.removeListener('kinan:update-feed-state',cb)};
api.onCommand=fn=>{const cb=(_e,id)=>fn(id);ipcRenderer.on('kinan:command',cb);return()=>ipcRenderer.removeListener('kinan:command',cb)};
api.onState=fn=>{const cb=(_e,state)=>fn(state);ipcRenderer.on('kinan:state',cb);return()=>ipcRenderer.removeListener('kinan:state',cb)};
api.onFocusAddress=fn=>{const cb=()=>fn();ipcRenderer.on('kinan:focus-address',cb);return()=>ipcRenderer.removeListener('kinan:focus-address',cb)};
api.onLanguageChanged=fn=>{const cb=(_e,lang)=>fn(lang);ipcRenderer.on('kinan:language-changed',cb);return()=>ipcRenderer.removeListener('kinan:language-changed',cb)};
api.onFloatingAction=fn=>{const cb=(_e,action)=>fn(action);ipcRenderer.on('kinan:floating-action',cb);return()=>ipcRenderer.removeListener('kinan:floating-action',cb)};
api.onPageZoom=fn=>{const cb=(_e,level)=>fn(level);ipcRenderer.on('kinan:page-zoom',cb);return()=>ipcRenderer.removeListener('kinan:page-zoom',cb)};
api.onPageZoomBubble=fn=>{const cb=(_e,level)=>fn(level);ipcRenderer.on('kinan:page-zoom-bubble',cb);return()=>ipcRenderer.removeListener('kinan:page-zoom-bubble',cb)};
api.onFindResult=fn=>{const cb=(_e,result)=>fn(result&&typeof result==='object'?result:{});ipcRenderer.on('kinan:find-result',cb);return()=>ipcRenderer.removeListener('kinan:find-result',cb)};

api.onReaderSummaryRequest=fn=>{const cb=(_e,value)=>fn(value||{});ipcRenderer.on('kinan:reader-summary-request',cb);return()=>ipcRenderer.removeListener('kinan:reader-summary-request',cb)};
api.onReaderSummaryProgress=fn=>{const cb=(_e,value)=>fn(value||{});ipcRenderer.on('kinan:reader-summary-progress',cb);return()=>ipcRenderer.removeListener('kinan:reader-summary-progress',cb)};
api.onTranslatePackProgress=fn=>{const cb=(_e,value)=>fn(value||{});ipcRenderer.on('kinan:translate-pack-progress',cb);return()=>ipcRenderer.removeListener('kinan:translate-pack-progress',cb)};
api.onVideoSkipState=fn=>{const cb=(_e,value)=>fn(value);ipcRenderer.on('kinan:video-skip-state',cb);return()=>ipcRenderer.removeListener('kinan:video-skip-state',cb)};
api.onDownloads=fn=>{const cb=(_e,list)=>fn(list);ipcRenderer.on('kinan:downloads',cb);return()=>ipcRenderer.removeListener('kinan:downloads',cb)};
api.onWebsiteFullscreen=fn=>{const cb=(_e,value)=>fn(!!value);ipcRenderer.on('kinan:website-fullscreen',cb);return()=>ipcRenderer.removeListener('kinan:website-fullscreen',cb)};
api.onQuickBookmark=fn=>{const cb=(_e,data)=>fn(data);ipcRenderer.on('kinan:quick-bookmark',cb);return()=>ipcRenderer.removeListener('kinan:quick-bookmark',cb)};
api.onSaveResult=fn=>{const cb=(_e,result)=>fn(result);ipcRenderer.on('kinan:save-result',cb);return()=>ipcRenderer.removeListener('kinan:save-result',cb)};
api.onExternalStoreRefused=fn=>{const cb=()=>fn();ipcRenderer.on('kinan:external-store-refused',cb);return()=>ipcRenderer.removeListener('kinan:external-store-refused',cb)};
api.onPersistenceError=fn=>{const cb=()=>fn();ipcRenderer.on('kinan:persistence-error',cb);return()=>ipcRenderer.removeListener('kinan:persistence-error',cb)};
api.onAutofillCandidate=fn=>{const cb=(_e,data)=>fn(data);ipcRenderer.on('kinan:autofill-save-candidate',cb);return()=>ipcRenderer.removeListener('kinan:autofill-save-candidate',cb)};
api.onBlockCount=fn=>{const cb=(_e,list)=>fn(Array.isArray(list)?list:[]);ipcRenderer.on('kinan:block-count',cb);return()=>ipcRenderer.removeListener('kinan:block-count',cb)};
api.onAutofillGeneratedSaved=fn=>{const cb=(_e,data)=>fn(data||{});ipcRenderer.on('kinan:autofill-generated-saved',cb);return()=>ipcRenderer.removeListener('kinan:autofill-generated-saved',cb)};
api.onHarkHole=fn=>{const cb=(_e,rect)=>fn(rect||null);ipcRenderer.on('kinan:hark-hole',cb);return()=>ipcRenderer.removeListener('kinan:hark-hole',cb)};
api.onPageFrame=fn=>{const cb=(_e,frame)=>fn(frame&&typeof frame==='object'?frame:null);ipcRenderer.on('kinan:page-frame',cb);return()=>ipcRenderer.removeListener('kinan:page-frame',cb)};
// «الشريط الجانبي» «عند المرور»: the pointer reached (true) or left (false) the page's outer edge (view-layout.js sidebarEdge).
api.onSidebarEdge=fn=>{const cb=(_e,value)=>fn(value===true);ipcRenderer.on('kinan:sidebar-edge',cb);return()=>ipcRenderer.removeListener('kinan:sidebar-edge',cb)};
api.onSidePeekEvent=fn=>{const cb=(_e,value)=>fn(value&&typeof value==='object'?{type:String(value.type||''),key:String(value.key||'')}:{type:'',key:''});ipcRenderer.on('kinan:side-peek-event',cb);return()=>ipcRenderer.removeListener('kinan:side-peek-event',cb)};
api.onHarkState=fn=>{const cb=(_e,open)=>fn(!!open);ipcRenderer.on('kinan:hark-state',cb);return()=>ipcRenderer.removeListener('kinan:hark-state',cb)};
api.onQuickPeek=fn=>{const cb=(_event,state)=>fn(state&&typeof state==='object'?state:{open:false});ipcRenderer.on('kinan:quick-peek',cb);return()=>ipcRenderer.removeListener('kinan:quick-peek',cb)};
api.onOpenImageEditor=fn=>{const cb=(_e,data)=>fn(data&&typeof data==='object'?data:{});ipcRenderer.on('kinan:open-image-editor',cb);return()=>ipcRenderer.removeListener('kinan:open-image-editor',cb)};
api.onMediaSaveError=fn=>{const cb=(_event,key,extra)=>fn(typeof key==='string'?key:'',{url:typeof extra?.url==='string'?extra.url.slice(0,4096):''});ipcRenderer.on('kinan:media-save-error',cb);return()=>ipcRenderer.removeListener('kinan:media-save-error',cb)};
api.onClipboardError=fn=>{const cb=()=>fn();ipcRenderer.on('kinan:clipboard-error',cb);return()=>ipcRenderer.removeListener('kinan:clipboard-error',cb)};
// «حفظ جزء من الفيديو»: how far the recording of the part is (electron/capture/media-clip-recorder.js, ui/media-clip-editor.js).
api.onMediaClipProgress=fn=>{const cb=(_event,data)=>fn(data&&typeof data==='object'?data:{});ipcRenderer.on('kinan:media-clip-progress',cb);return()=>ipcRenderer.removeListener('kinan:media-clip-progress',cb)};
// The page menu's «Decode QR code» hands the shell the picture to decode (ui/media-panel.js).
api.onMediaPanelQr=fn=>{const cb=(_event,data)=>fn(data&&typeof data==='object'?data:{});ipcRenderer.on('kinan:media-panel-qr',cb);return()=>ipcRenderer.removeListener('kinan:media-panel-qr',cb)};
// Site styles «مظهر الموقع»: the picker reports the element the person clicked (or that they pressed Esc).
api.onSiteStylePicked=fn=>{const cb=(_event,data)=>fn(data&&typeof data==='object'?data:{});ipcRenderer.on('kinan:site-style-picked',cb);return()=>ipcRenderer.removeListener('kinan:site-style-picked',cb)};
// KINAN's own message boxes (electron/kinan-dialog.js): shown in the shell, answered here.
// Acknowledge only after the shell successfully builds and wires the box. A failed renderer leaves the fallback armed.
api.onKinanDialog=fn=>{const cb=(_e,box)=>{let shown=false;try{shown=fn(box||{})===true}catch{}if(shown)ipcRenderer.send('kinan:dialog-ack',box?.id)};ipcRenderer.on('kinan:dialog',cb);return()=>ipcRenderer.removeListener('kinan:dialog',cb)};
api.onKinanDialogCancel=fn=>{const cb=(_e,id)=>fn(id);ipcRenderer.on('kinan:dialog-cancel',cb);return()=>ipcRenderer.removeListener('kinan:dialog-cancel',cb)};
api.kinanDialogAnswer=(id,response,checked,values)=>ipcRenderer.send('kinan:dialog-answer',id,response,!!checked,values&&typeof values==='object'?values:undefined);
contextBridge.exposeInMainWorld('kinan',Object.freeze(api));
