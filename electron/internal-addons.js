'use strict';
(function(root,factory){
'use strict';
const api=factory();
if(typeof module==='object'&&module.exports)module.exports=api;
if(typeof window!=='undefined'&&root===window)root.KINAN_ADDONS=api;
})(typeof window!=='undefined'?window:globalThis,function(){
'use strict';
// The one list of KINAN's eight built-in add-ons (split plan phase 5, 2026-12-14). Every add-on is compiled with
// KINAN: do not load user-provided manifests, paths, archives or remote scripts. External add-ons were removed
// (Sami, 2026-11-14), so "add-ons" means these eight only.
// Loaded by the main process (require) and by the shell UI (ui/index.html loads ../electron/internal-addons.js before
// kinan-experience.js and app.js; scripts/build-web-preview.js copies it), so it uses no Node or DOM API.
// Each add-on:
//  id           its service id (the service manager registers kinan.adblock, kinan.vpn and kinan.video-skip by it)
//  name         its i18n key (ui/i18n.js, ar and en): the title of its Settings card
//  icon         its icon in ui/kinan-icons.js: the icon of its Settings card
//  settingsKey  its key in the settings and on the toolbar (pref.<key>, toolbarItems, data-kx-pref ...)
//  files        the files that hold it (repository paths; a folder ends with /)
//  page         the Settings page its card sits on ('extensions' = Settings > Add-ons)
//  card         its card id on that page (data-kx-addon)
//  toolbar      true when it has a toolbar icon: its icon starts in the add-ons launcher (side 'pack')
// The order is the order of the cards on Settings > Add-ons (ui/settings/12-core-settings.js, built into
// ui/kinan-experience.js); the sticky notes card heads a page of its own. The launcher's tiles follow the user's toolbar order. scripts/addons-registry-qa.js (npm run
// check) fails when a launcher or Settings list repeats these instead of reading them here.
const files=list=>Object.freeze(list);
const ADDONS=Object.freeze([
  Object.freeze({id:'kinan.capture',name:'screenshotTitle',icon:'screenshot',settingsKey:'screenshot',page:'extensions',card:'screenshot',toolbar:true,
    files:files(['electron/capture/capture-ipc.js','electron/capture/capture-overlay.js','electron/capture/capture-plan.js','electron/capture/capture-extras.js','electron/capture/media-clip-recorder.js','electron/capture/webp-encode.js','electron/capture/raster-export.js','ui/capture-toast.js','ui/capture-toast.css'])}),
  Object.freeze({id:'kinan.vpn',name:'kxVpn',icon:'vpn',settingsKey:'vpn',page:'extensions',card:'vpn',toolbar:true,
    files:files(['electron/vpn/vpn-service.js','electron/vpn/vpn-ipc.js','electron/vpn/vpn-broker.js','electron/vpn/vpn-split.js','electron/vpn/kinan-vpn.js','electron/vpn/browser-vpn.js','electron/vpn/browser-tunnel.js','electron/vpn/browser-vpn-setup.js','electron/vpn/cloudflare-warp.js','electron/vpn/windows-vpn.js','electron/vpn/warp-registration.js'])}),
  Object.freeze({id:'kinan.adblock',name:'adBlocker',icon:'ad-blocker',settingsKey:'adblock',page:'extensions',card:'adblock',toolbar:true,
    files:files(['electron/adblock/adblock-service.js','electron/adblock/adblock-engine.js','electron/adblock/adblock-ipc.js','electron/adblock/adblock-compile-worker.js','electron/adblock/ad-blocker.js','electron/adblock/block-counts.js','electron/adblock/scriptlet-bundle.js','electron/adblock/block-report.js','assets/adblock/'])}),
  Object.freeze({id:'kinan.video-skip',name:'videoSkipTitle',icon:'video-skip',settingsKey:'videoSkip',page:'extensions',card:'video',toolbar:true,
    files:files(['electron/video-skip.js','electron/video-skip-ipc.js','electron/sponsorblock-service.js'])}),
  Object.freeze({id:'kinan.price-watch',name:'priceWatchTitle',icon:'price-watch',settingsKey:'priceWatch',page:'extensions',card:'priceWatch',toolbar:true,
    files:files(['electron/price-watch.js','electron/price-watch-page.js','electron/price-compare/','electron/coupons.js','electron/coupon-sources.js','ui/app-price-watch.js'])}),
  Object.freeze({id:'kinan.editor',name:'pdfEditorTitle',icon:'pdf-editor',settingsKey:'pdfEditor',page:'extensions',card:'pdfEditor',toolbar:true,
    files:files(['electron/pdf/pdf-editor.js','electron/pdf/pdf-editor-ipc.js','electron/pdf/pdf-editor-preload.js','electron/pdf/pdf-writer.js','electron/editor-files.js','ui/pdf-editor/','ui/editor.js','ui/editor-tools.js'])}),
  Object.freeze({id:'kinan.video-subtitles',name:'vsubTitle',icon:'subtitles',settingsKey:'videoSubtitles',page:'extensions',card:'videoSubtitles',toolbar:false,
    files:files(['electron/subtitles/video-subtitles.js','electron/subtitles/video-subtitles-ipc.js','electron/subtitles/video-subtitles-page.js','electron/subtitles/subtitle-core.js','electron/subtitles/subtitle-format.js','electron/subtitles/subtitle-providers.js','electron/subtitles/video-title.js','ui/app-video-subtitles.js'])}),
  Object.freeze({id:'kinan.sticky-notes',name:'knTitle',icon:'sticky-note',settingsKey:'stickyNotes',page:'stickyNotes',card:'stickyNotes',toolbar:false,
    files:files(['electron/sticky-notes-ipc.js','electron/site-notes.js','ui/sticky-notes-core.js','ui/app-sticky-notes.js','ui/sticky-notes.css'])})
]);
// An add-on by its id, settings key or card id.
function get(key){return ADDONS.find(a=>a.id===key||a.settingsKey===key||a.card===key)||null}
// The add-ons with a toolbar icon (their settings keys): by default their icons sit in the add-ons launcher.
function toolbarIds(){return ADDONS.filter(a=>a.toolbar).map(a=>a.settingsKey)}
// The add-ons whose card sits on one Settings page, in card order.
function onPage(page){return ADDONS.filter(a=>a.page===page)}
// Executable registrations for the service manager (electron/service-registry.js): only SponsorBlock so far.
const VIDEO_SKIP=get('videoSkip');
const REGISTRY=Object.freeze([
  Object.freeze({
    id:VIDEO_SKIP.id,
    name:'SponsorBlock',
    description:'KINAN built-in YouTube segment skipper',
    icon:VIDEO_SKIP.icon,
    version:'internal',
    settingsKey:VIDEO_SKIP.settingsKey,
    sites:Object.freeze(['youtube.com','www.youtube.com','m.youtube.com'])
  })
]);
function find(id){return REGISTRY.find(x=>x.id===id)||null}
return Object.freeze({list:ADDONS,get,toolbarIds,onPage,REGISTRY,find});
});
