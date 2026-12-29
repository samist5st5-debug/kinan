'use strict';
const {appSource}=require('./ui-source.js');
/* KINAN Browser QA. Runs with Node.js only; doesn't build an EXE or send data anywhere.
   Mandatory for EVERY future UI change: catalog key parity, script purity and RTL/LTR wiring. */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
execFileSync(process.execPath,[path.join(__dirname,'syntax-qa.js')],{stdio:'inherit'});
// ui/kinan-experience.js is generated from ui/settings/*.js: it must be exactly the parts (split plan phase 2, option B).
execFileSync(process.execPath,[path.join(__dirname,'build-settings.js'),'--check'],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'audit-build-tooling-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'adblock-bundle-generator-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'adblock-provenance-qa.js')],{stdio:'inherit'});
// The floating window's tab row draws with the main strip's own CSS (generated, floating tabs 2026-12-16): it must match the shell's.
execFileSync(process.execPath,[path.join(__dirname,'build-floating-tabs-css.js'),'--check'],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'windows-maintenance-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'min-text-size-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'filter-trust-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'page-windows-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'popup-window-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'print-preview-qa.js')],{stdio:'inherit'});
// No printers at all: Save as PDF is chosen and the button reads «حفظ», enabled (owner 2026-12-07).
execFileSync(process.execPath,[path.join(__dirname,'print-no-printers-qa.js')],{stdio:'inherit'});
// The docs reflect main and the accurate standalone docs are indexed (owner 2026-12-07).
execFileSync(process.execPath,[path.join(__dirname,'docs-index-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'print-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'printers-win-injection-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'address-input-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'home-tab-title-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'autofill-iframe-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'session-restore-active-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'print-preview-csp-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'login-session-safestorage-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'login-session-partial-restore-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'login-session-restore-order-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'login-session-compatible-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'login-session-progress-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'web-origin-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'pdf-viewer-print-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'printers-colour-capability-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'dependency-audit-result-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'prompt-display-host-qa.js')],{stdio:'inherit'});
// PDF editor writer: mixed Arabic/English/digits in bidi order with a device font, fields, marks, pages (owner 2026-12-08).
execFileSync(process.execPath,[path.join(__dirname,'pdf-editor-text-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'callout-shape-qa.js')],{stdio:'inherit'});
// «سماكة الخط: متوسط» is heavier than «عادي» with every font, Almarai, Tahoma and device fonts included (owner 2026-12-12).
execFileSync(process.execPath,[path.join(__dirname,'font-weight-medium-qa.js')],{stdio:'inherit'});
// Settings › Startup names the chosen search engine («صفحة بحث بينج»), ar+en (owner 2026-12-12).
execFileSync(process.execPath,[path.join(__dirname,'startup-engine-label-qa.js')],{stdio:'inherit'});
// Media panel «تنزيل الكل»: one save dialog, one .zip, read back by an independent unzip (owner 2026-12-12).
execFileSync(process.execPath,[path.join(__dirname,'media-zip-qa.js')],{stdio:'inherit'});
// No light flash on minimise: the minimise button's tip leaves before the window minimises (owner 2026-12-12).
execFileSync(process.execPath,[path.join(__dirname,'minimize-tip-qa.js')],{stdio:'inherit'});
// «محرر كنان» / "KINAN Editor": the editor's name and subtitle wherever the user reads it (owner 2026-12-11).
execFileSync(process.execPath,[path.join(__dirname,'kinan-editor-name-qa.js')],{stdio:'inherit'});
// One function, one icon: Settings pages and cards, bar buttons and editor tools (owner 2026-12-11).
execFileSync(process.execPath,[path.join(__dirname,'icon-uniqueness-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'pdf-editor-no-poppler-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'source-zip-qa.js')],{stdio:'inherit'});
// «أبرز الجمل» in reader mode: extractive engine, cancel, dead worker, model pipeline and wiring (owner 2026-12-11, item 16).
execFileSync(process.execPath,[path.join(__dirname,'summarize-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'summary-build-output-qa.js')],{stdio:'inherit'});
// PDF editor picture formats: kinds, the Windows WIC conversion script for TIFF/HEIC, messages (owner 2026-12-08 20:24).
execFileSync(process.execPath,[path.join(__dirname,'pdf-image-convert-qa.js')],{stdio:'inherit'});
// A-6.5 image ingress: header formats, low test thresholds, PDF picture gate, favicon/media-panel bounds, WIC budget.
execFileSync(process.execPath,[path.join(__dirname,'image-ingress-a65-qa.js')],{stdio:'inherit'});
// PDF editor scanner: the WIA PowerShell commands and one scan at a time (owner 2026-12-08, item 9).
execFileSync(process.execPath,[path.join(__dirname,'pdf-scanner-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'print-controls-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'adblock-worker-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'adblock-hosts-once-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'perf-adblock-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'perf-hosts-parse-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'perf-periodic-jank-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'city-search-rank-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'small-p2-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-sleep-split-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-cycle-collapsed-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-duplicate-mute-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-pin-split-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-move-keys-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-multi-actions-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-close-dupes-left-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-search-recent-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-sleep-never-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-saved-groups-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-vertical-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'rail-audio-one-form-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'rail-motion-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'media-save-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'media-integrity-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'media-save-log-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'video-media-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'quick-peek-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'quick-peek-menu-focus-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'spatial-canvas-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'audit-recovery-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'data-safety-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'data-safety-batch1-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'service-lifecycle-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'sponsorblock-lifecycle-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'hark-lifecycle-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'legacy-reminder-cleanup-qa.js')],{stdio:'inherit'});
// The AI background removal stays removed and its old downloaded model is cleaned up on start (owner 2026-12-14).
execFileSync(process.execPath,[path.join(__dirname,'legacy-bg-model-cleanup-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'theme-tokens-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'colour-literals-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'safe-storage-check-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'safe-crypto-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'gradient-contrast-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'theme-audit-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'theme-wording-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'i18n-duplicates-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'theme-pack-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'translation-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'vtabs-peek-flash-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'perf-translator-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'perf-translation-model-transfer-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'translate-offer-once-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'audit-ui-qa.js')],{stdio:'inherit'});
// UX audit fixes (owner 2026-12-11): the node half; the live half is npm run check:ux-fixes.
execFileSync(process.execPath,[path.join(__dirname,'ux-fixes-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-close-intent-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'toolbar-open-now-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tip-fit-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'i18n-dead-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'language-packs-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'hardware-acceleration-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'wallpaper-folder-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'home-wallpaper-card-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'update-manifest-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'update-service-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'service-functional-batch2-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'audit-update-launch-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'copy-image-bounds-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'editor-launch-timeout-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'update-installer-survives-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'update-progress-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'hint-over-page-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'motion-token-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'motion-system-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'addons-popover-handoff-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'diagnostics-qa.js')],{stdio:'inherit'});
// Speed & network (features 100 + 133): hover-prefetch eligibility/cancellation, diagnostics classification.
execFileSync(process.execPath,[path.join(__dirname,'speed-network-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'private-isolation-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'store-writer-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'capture-clipboard-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'editor-image-dimensions-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'html-text-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'media-clip-cleanup-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'media-clip-fix-ownership-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'orphan-recovery-journal-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'media-clip-start-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'clipboard-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'screenshot-editor-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'capture-pdf-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'capture-extras-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'webp-encode-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'channel-policy-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'channel-registry-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'preload-contract-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'permission-query-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,['--no-warnings',path.join(__dirname,'browser-import-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,['--no-warnings',path.join(__dirname,'tab-select-zoom-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'browser-zoom-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'browser-zoom-persist-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'internal-events-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'controller-contexts-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'vpn-lifecycle-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'dns-privacy-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'bounded-input-regression-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'external-links-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'browsing-errors-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'contracts','persistence-contract-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'contracts','private-contract-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'floating-browser-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'site-apps-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'snap-layouts-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'video-subtitles-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'browsing-weaknesses-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'favicon-shell-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'page-media-error-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'prayer-place-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'youtube-observer-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'youtube-interruptions-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'persist-background-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'history-retention-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'uncaught-recovery-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'lint-innerhtml-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'font-minimum-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'active-tab-contrast-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'sites-load-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'ui-audit-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'ui-decisions-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'window-close-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'audit-safe-mode-quit-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'tab-tones-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'rail-tiles-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'ui-tabs-polish-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'minimize-colour-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'check-docs.js')],{stdio:'inherit'});
// Node checks that existed but no gate ran (audit 2026-12-06): external file focus, login restart store, security pages, YouTube first run.
execFileSync(process.execPath,[path.join(__dirname,'external-file-focus-qa.js')],{stdio:'inherit'});
// Files opened with KINAN (Open with, default app, dropped on the icon): the launch's paths become file:// tabs (owner 2026-12-09).
execFileSync(process.execPath,[path.join(__dirname,'launch-targets-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'launch-queue-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'file-associations-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'login-session-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'security-pages-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(__dirname,'youtube-firstrun-qa.js')],{stdio:'inherit'});
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

for(const file of ['scripts/locale-mirror-runtime.js','electron/legacy-reminder-cleanup.js','scripts/hark-lifecycle-runtime.js','electron/hark-service.js','electron/service-lifecycle.js','electron/service-registry.js','electron/sponsorblock-service.js','electron/upgrade-snapshot.js','scripts/service-lifecycle-runtime.js','electron/chrome-input.js','scripts/popover-input-runtime.js','scripts/verify-reliability.js','electron/browsing-history.js','scripts/interaction-reliability-runtime.js','scripts/video-skip-runtime.js','scripts/service-fetch-runtime.js','electron/service-fetch.js','electron/adblock/adblock-engine.js','electron/video-skip.js','electron/media-download.js','electron/navigation.js','scripts/core-services-qa.js','scripts/core-services-runtime.js','electron/main.js','electron/preload.js','electron/page-state.js','electron/vault/autofill-policy.js','electron/vault/login-session-store.js','electron/vault/secure-vault.js','electron/chrome-import.js','electron/page-preload.js','electron/vpn/kinan-vpn.js','electron/update-manifest.js','electron/update-service.js','electron/update-feed-ipc.js','electron/diagnostics.js','electron/diagnostics-ipc.js','scripts/update-keygen.js','scripts/update-manifest.js','scripts/update-manifest-qa.js','scripts/update-service-qa.js','scripts/diagnostics-qa.js','scripts/generate-sbom.js','scripts/dependency-audit.js','ui/i18n.js','ui/prayer.js','ui/theme-packs.js','ui/widget-preferences.js','ui/app.js','ui/kinan-experience.js','electron/theme-ipc.js','scripts/theme-studio-runtime.js','scripts/make-icon.js','scripts/prayer-qa.js','scripts/kinan-vpn-qa.js','scripts/browser-regressions-qa.js','scripts/browser-regression-runtime.js','scripts/stress-runtime.js','electron/error-log.js','electron/browsing-data.js','scripts/update-bundled-adblock.js','scripts/installer-page-runtime-qa.js','scripts/installer-runtime-qa.js','scripts/installer-update-runtime-qa.js']){
  new Function(read(file));console.log('OK JavaScript syntax:',file);
}
const locales=require(path.join(root,'ui','i18n.js'));
assert.deepEqual([...locales.supported].sort(),['ar','en']);
assert.equal(locales.dir('ar'),'rtl');
assert.equal(locales.dir('en'),'ltr');
const keys=Object.keys(locales.translations.ar).sort();
assert.deepEqual(keys,Object.keys(locales.translations.en).sort(),'Both locale catalogs MUST have identical keys');
for(const key of keys){
  for(const language of locales.supported){
    const str=locales.t(language,key);
    assert(typeof str==='string'&&str.trim().length>0,'Empty translation: '+language+'.'+key);
    // Owner's request (sami): the names of the four screenshot file formats stay in Latin letters in Arabic too.
    // Only those four words, and only in screenshot strings (and «PDF» in the print preview's Save as PDF, as Chrome writes it).
    // The editor's start page names the picture formats it opens the same way (Sami 2026-12-12, pdfHomeFormats: PNG, JPG and WebP only).
    const allowed=key.startsWith('screenshot')||key==='kxPpSavePdfDest'?str.replace(/\b(?:PNG|JPG|WebP|PDF)\b/g,''):key==='pdfHomeFormats'?str.replace(/(?:PNG|JPG|WebP)/g,''):str;
    // A {placeholder} is filled before it shows: the Arabic string names it as the English one does (owner 2026-12-11,
    // scripts/toolbar-build-qa.js), so its Latin name is not a word of the Arabic UI.
    if(language==='ar')assert(!/[A-Za-z]{2,}/.test(allowed.replace(/\{[A-Za-z]\w{0,23}\}/g,'').replace(/\b(?:SubDL|OpenSubtitles)\b/g,'')),'English words leaked into Arabic UI: '+key);
    if(language==='en')assert(!/[\u0600-\u06ff]/.test(str),'Arabic words leaked into English UI: '+key);
  }
}
assert(keys.length>170,'Unexpectedly incomplete i18n catalog');
// Every literal key the settings pages hand to tr/t/group/note/hintMark/toggle must exist: one missing key throws
// while the page is drawn and leaves the whole page empty (Language and translation, 2026-11-13).
{
  const settingsSource=read('ui/kinan-experience.js'),missing=new Set();
  for(const m of settingsSource.matchAll(/(?<![.\w])(?:tr|t|group|note|hintMark)\('([A-Za-z]\w*)'[,)]/g))if(!keys.includes(m[1]))missing.add(m[1]);
  for(const m of settingsSource.matchAll(/(?<![.\w])toggle\('\w+','([A-Za-z]\w*)'/g))if(!keys.includes(m[1]))missing.add(m[1]);
  assert.deepEqual([...missing],[],'Settings use localization keys that do not exist');
  console.log('OK settings localization keys: every literal key in ui/kinan-experience.js exists in both languages');
}
const internalMain=read('electron/main.js')+require('./ipc-modules-source.js'),internalSettings=read('ui/kinan-experience.js');
assert(!internalMain.includes('loadExtension('),'External extensions must not be loaded at startup');
assert(!internalMain.includes('prepareExtensionPackage'),'Chrome package import must be removed from the application');
assert(!internalSettings.includes('kxStoreForm'),'External extension installation UI must not appear');
assert(internalMain.includes("handle('video-skip-current'")&&internalMain.includes("handle('video-skip-set'"),'Built-in video skip handlers required');
assert(appSource().includes("videoSkip:$('videoSkip')"),'Video skip must use standard toolbar customization');
const html=read('ui/index.html'),js=appSource();
for(const key of [...html.matchAll(/data-i18n(?:-(?:title|aria|placeholder))?="([^"]+)"/g)].map(m=>m[1])){
  assert(keys.includes(key),'HTML localization key missing: '+key);
}
for(const key of [...js.matchAll(/\bt\('([^']+)'\)/g)].map(m=>m[1])){
  assert(keys.includes(key),'JavaScript localization key missing: '+key);
}
for(const id of ['browserChrome','tabs','newtab','back','forward','reload','address','home','bookmark','mainmenu',
 'addons','adblock','vpn','homeView','grid','wallInput','dialogRoot','homeCustomizeFloating',
 'homeWeather','homeLeague']){
  assert(html.includes('id="'+id+'"'),'Missing UI element: '+id);
}
assert(html.includes('id="bookmarkBar"')&&html.indexOf('id="bookmarkBar"')>html.indexOf('class="navigation"'),
  'Requested bookmarks bar must exist directly below navigation');
assert(html.includes('src="i18n.js"')&&html.indexOf('src="i18n.js"')<html.indexOf('src="app.js"'),'Load locale catalog before dashboard');
assert(!html.includes('class="brand"'),'Tab-strip branding was explicitly removed');
const styles=read('ui/experience-v2.css');
assert(styles.includes('html[dir="rtl"]') && styles.includes('html[dir="ltr"]'),'Both layout directions required');
assert(styles.includes('.browser-chrome{')&&styles.includes('height:auto;')&&js.includes("setPx('--shell-height',y)")&&js.includes('const y=Math.floor(chrome.getBoundingClientRect().bottom)'),'Browser header must measure its actual height, including a hidden bookmarks bar');
assert(html.includes('experience-v2.css'),'Fresh experience stylesheet must be loaded');
for(const legacy of ['styles.css','design.css','bilingual.css','window-shell.css','kinan-experience.css','visual-redesign.css','home-compact.css']){
 assert(!html.includes('href="'+legacy+'"'),'Legacy visual layer must not be loaded: '+legacy);
}
assert(js.includes('api.onLanguageChanged(syncLanguage)'),'Language must synchronize across windows');
assert(js.includes('document.addEventListener(\'pointerdown\''),'Popovers must dismiss on outside clicks');
const navigationDismiss=js.slice(js.indexOf('if(lastActivePageKey!==null'),js.indexOf('if(tabContextId &&'));
const closeAll=js.slice(js.indexOf('function closeAllPopups('),js.indexOf('\n}',js.indexOf('function closeAllPopups(')));
assert(navigationDismiss.includes('closeAllPopups(false)')&&['hideMenu();','closeTabContext();','closeBookmarkBarMenu();','closeToolbarMore();','if(activeModal)closeDialog()'].every(action=>closeAll.includes(action)),
  'Browser menus, tab context and dialogs must dismiss on navigation');
const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),adblock=read('electron/adblock/ad-blocker.js');
new Function(adblock);
assert(main.includes("handle('ui-overlay'"),'Main process must handle browser view overlays');
// A kinanConfirm question lifts the shell over a web page like any dialog; outside hasOpenOverlay it was drawn behind the
// page while it held the keyboard (npm run check:dialogs checks it live).
assert(/function hasOpenOverlay\(\)\{[\s\S]{0,400}(?:\$\('confirmRoot'\)\?\.firstChild|confirmOpen\(\))/.test(js),'An open kinanConfirm must raise the shell above the page');
assert(/function passiveOverlayOnly\(\)\{[\s\S]{0,120}(?:\$\('confirmRoot'\)\?\.firstChild|confirmOpen\(\))/.test(js),'An open kinanConfirm is never a passive overlay');
assert(!preload.includes('onPageSnapshot')&&!main.includes('page-snapshot'),'Panels draw over the live page; page screenshots must not return');
assert(main.includes("handle('set-language'"),'Native window labels must update');
assert(main.includes("Menu.setApplicationMenu(null)"),'Native File/Edit/View menu must be removed');
assert(main.includes("win.setMenuBarVisibility(false)"),'Native menu bar must remain hidden');
assert(main.includes("win.maximize()"),'Window should open maximized on Windows');
assert(main.includes("titleBarStyle:'hidden'")&&main.includes('frame:false')&&html.includes('id="windowClose"')&&preload.includes("'window-minimize'"),'Left caption controls must have protected native handlers');
assert(!main.includes("set-chrome-theme")&&!preload.includes('set-chrome-theme'),'The old titlebar-theme IPC (a no-op) is gone; the frameless shell draws its own caption buttons');
assert(!html.includes('id="themePopover"')&&!html.includes('id="themeSwitcher"'),
  'Home markup must not duplicate the global theme selector owned by Settings > Appearance');
assert(styles.includes('-webkit-app-region:drag')&&styles.includes('-webkit-app-region:no-drag'),
  'Draggable titlebar needs safe no-drag interaction zones');
assert(styles.includes('.kinan-main-menu')&&styles.includes('#customizeModal .modal'),
  'Menu and customization surfaces must come from the fresh experience system');
assert(preload.includes('adblock-status')&&preload.includes('show-ui-context-menu')&&preload.includes('video-skip-set'),
  'Blocker/context/internal add-on APIs must stay behind context-isolated IPC');
assert(!preload.includes('chrome-extensions-list')&&!preload.includes('extension-add-chrome'),
  'Extension imports from Chrome were explicitly removed');
assert(main.includes("on('context-menu'")&&main.includes("handle('show-ui-context-menu'"),
  'Website and browser-chrome right-click menus must be native and wired');
assert(read('electron/adblock/adblock-ipc.js').includes("handle('adblock-set-enabled'")&&main.includes("registerAdBlock(services,")&&main.includes("defaultSession:session.defaultSession")&&main.includes("const adblockReady=services.start('kinan.adblock')"),
  'Built-in ad blocker must be a managed service attached to the real browsing session'); // adblock-service-qa checks that start attaches it
assert(!/ThemePopover|data-theme-choice|themeSwitcher/.test(js),'The old theme picker code is gone (themes live in Settings > Appearance)');
console.log('OK bilingual dictionary, RTL/LTR shell, navigation dismiss, menus and dashboard layout ('+keys.length+' translated labels)');
// UI preview must always come from the real KINAN source, without packaging Electron.
new Function(read('web-preview/preview-bridge.js'));
execFileSync(process.execPath,[path.join(root,'scripts/build-web-preview.js')],{stdio:'inherit'});
const previewHTML=fs.readFileSync(path.join(root,'web-preview','dist','index.html'),'utf8');
assert(previewHTML.includes('preview-bridge.js') && previewHTML.includes('previewContent'),
  'Web preview requires its safe mock IPC adapter and outside-site placeholder');
assert(previewHTML.includes('prayer.js') && previewHTML.includes('i18n.js'),
  'Web preview must share the current bilingual dashboard and prayer modules');
assert(!previewHTML.includes('../assets/'),'Web preview must not have broken desktop asset paths');
const previewEntries=fs.readdirSync(path.join(root,'web-preview','dist'));
assert(!previewEntries.includes('electron') && !previewEntries.includes('node_modules'),
  'Never expose application process code or local node dependencies in a public preview');
const pkg=require(path.join(root,'package.json'));
assert(pkg.scripts.dist.includes('--publish never'),'Local EXE must never publish artifacts');
// English mirrors Arabic: the real-Electron measurement runs as npm run check:mirror (and in CI next to the sidebar checks).
assert.equal(pkg.scripts['check:floating-links'],'electron scripts/floating-links-runtime.js','The floating browser links/app-links runtime check must stay runnable');
assert.ok(fs.existsSync(path.join(root,'scripts','floating-links-runtime.js')),'scripts/floating-links-runtime.js must exist');
assert.equal(pkg.scripts['check:floating-corners'],'electron scripts/floating-corners-runtime.js','The floating corners runtime check (every floating window follows the main corner setting, live) must stay runnable');
assert.equal(pkg.scripts['check:floating-tools'],'electron scripts/floating-tools-runtime.js','The floating tools runtime check (adblock/VPN/SponsorBlock/bookmark/downloads/persistent X close) must stay runnable');
assert.equal(pkg.scripts['check:floating-integration'],'electron scripts/floating-integration-runtime.js','The floating integration runtime check (real clicks on every bar tool, cards, reader in place, «…» last, no Acrylic) must stay runnable');
assert.equal(pkg.scripts['check:mirror'],'electron scripts/locale-mirror-runtime.js','The Arabic/English mirror check must stay runnable');
// Owner's Windows feedback on 0.9.166/0.9.167: real-Electron checks, need a display.
for(const [name,file] of [['check:pdf-editor','pdf-editor-runtime.js'],['check:kinan-editor-tools','kinan-editor-audit-runtime.js'],['check:pdf-pro-tools','pdf-editor-pro-tools-runtime.js'],['check:editor-open-with','editor-open-with-runtime.js'],['check:editor-resize-keys','editor-resize-modifiers-runtime.js'],['check:editor-modifiers','editor-modifiers-runtime.js'],['check:pdf-modifiers','pdf-modifiers-runtime.js'],['check:pdf-editor-features','pdf-editor-features-runtime.js'],['check:pdf-zoom-typing','pdf-zoom-typing-runtime.js'],['check:pdf-text-select','pdf-text-select-runtime.js'],['check:pdf-text-order','pdf-text-order-runtime.js'],['check:tap-targets','tap-target-runtime.js'],['check:tab-group-preview','tab-group-preview-runtime.js'],['check:tab-new-group','tab-new-group-runtime.js'],['check:canvas-opener','canvas-opener-runtime.js'],['check:canvas-chrome','canvas-chrome-runtime.js'],['check:button-shape','button-shape-runtime.js'],['check:shell-gap','shell-gap-runtime.js'],['check:context-menu-align','context-menu-align-runtime.js'],['check:tip-steady','tip-steady-runtime.js'],['check:tip-focus','tip-focus-runtime.js'],['check:seg-pill','seg-pill-runtime.js'],['check:tab-flip','tab-flip-runtime.js'],['check:popup-motion','popup-motion-runtime.js'],['check:dep-stagger','dep-stagger-runtime.js'],['check:tip-glide','tip-glide-runtime.js'],['check:history-drag','history-drag-runtime.js'],['check:popup-steady','popup-steady-runtime.js'],['check:window-background','window-background-runtime.js'],['check:window-backing','window-backing-runtime.js'],['check:popup-square-page','popup-square-page-runtime.js'],['check:sidebar-corner','sidebar-corner-runtime.js'],['check:page-corner-seal','page-corner-seal-runtime.js'],['check:side-peek-steady','side-peek-steady-runtime.js'],['check:side-peek-colors','side-peek-colors-runtime.js'],['check:vtabs-peek-smooth','vtabs-peek-smooth-runtime.js'],['check:vtabs-peek-push','vtabs-peek-push-runtime.js'],['check:vtabs-peek-size','vtabs-peek-size-runtime.js'],['check:vtabs-peek-reverse','vtabs-peek-reverse-runtime.js'],['check:vtabs-site-colour','vtabs-site-colour-runtime.js'],['check:home-suggest-close','home-suggest-close-runtime.js'],['check:page-menu-direction','page-menu-direction-runtime.js'],['check:audit-ui','audit-ui-runtime.js'],['check:ux-fixes','ux-fixes-runtime.js'],['check:rail-corner-controls','rail-corner-controls-runtime.js'],['check:resize-flash','resize-flash-runtime.js'],['check:esc-top-layer','esc-top-layer-runtime.js'],['check:icon-ink','icon-ink-runtime.js'],['check:save-video-path','save-video-path-runtime.js'],['check:zoom-steps','zoom-steps-runtime.js'],['check:zoom-reset-pill','zoom-reset-pill-runtime.js'],['check:print-open','print-open-runtime.js'],['check:canvas-board-menu','canvas-board-menu-runtime.js'],['check:page-zoom-only','page-zoom-only-runtime.js'],['check:settings-runtime','settings-runtime.js'],['check:tab-account-arcs','tab-account-arcs-runtime.js'],['check:site-app-button','site-app-button-runtime.js'],['check:address-bar-sides','address-bar-sides-runtime.js'],['check:coupons-stores','coupons-stores-runtime.js'],['check:coupons-real-dom','coupons-real-dom-runtime.js'],['check:coupon-sources','coupon-sources-runtime.js'],['check:media-clip','media-clip-runtime.js'],['check:media-clip-drag','media-clip-drag-runtime.js'],['check:media-save-stream','media-save-stream-runtime.js'],['check:media-panel-images','media-panel-images-runtime.js'],['check:fullscreen-esc','fullscreen-esc-runtime.js'],['check:find-bar-language','find-bar-language-runtime.js']]){
 assert.equal(pkg.scripts[name],'electron scripts/'+file,name+' must stay runnable');assert.ok(fs.existsSync(path.join(root,'scripts',file)),'scripts/'+file+' must exist');
}
// The «⋯» menu beside the address field names every tool in Arabic and English (Sami 2026-12-12: it showed the ids).
assert.equal(pkg.scripts['check:toolbar-more-labels'],'electron scripts/toolbar-more-labels-runtime.js','The «⋯» menu labels check must stay runnable');
{const app=fs.readFileSync(path.join(root,'ui','app.js'),'utf8'),I=require(path.join(root,'ui','i18n.js'));
 const ids=[...app.match(/const toolbarNodes=\(\)=>\(\{([^}]*)\}\)/)[1].matchAll(/(\w+):\$\(/g)].map(m=>m[1]).concat(['forward','reload']);
 const labels=Function('return '+app.match(/const TOOLBAR_MORE_LABELS=(\{[^}]*\})/)[1])();
 for(const id of ids){const k=labels[id];assert.ok(k&&I.translations.ar[k]&&I.translations.en[k],'the «⋯» menu has a name for «'+id+'» in Arabic and English');assert.ok(!/[A-Za-z]/.test(I.translations.ar[k]),'the Arabic name of «'+id+'» has no Latin: '+I.translations.ar[k])}
 assert.ok(!/\.title\|\|id\)/.test(app),'the «⋯» menu never falls back to a tool\'s title or id');}
// The PDF editor's three essentials, each through its labelled place (Sami 2026-12-12): fields (detect, tick, convert),
// text (extract, Copy, Ctrl+C on a selection, a text box typed/edited/saved/read back), translation (stubbed translator:
// the success path and the failure message). Live: npm run check:pdf-essentials (ar and en).
assert.equal(pkg.scripts['check:pdf-essentials'],'electron scripts/pdf-essentials-runtime.js','The PDF essentials check must stay runnable');
{const e=fs.readFileSync(path.join(root,'scripts','pdf-essentials-runtime.js'),'utf8');
 for(const act of ['detect-fields','convert-fields','copy-text','translate-all'])assert.ok(e.includes('[data-act="'+act+'"]'),'check:pdf-essentials presses «'+act+'»');
 for(const part of ['fields:','text: extracted','text: a word selected','text: a text box typed, edited and saved','translation: «translate the whole file»','translation: a failing translator'])assert.ok(e.includes("step('"+part),'check:pdf-essentials covers «'+part+'»');
 const p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 for(const act of ['detect-fields','convert-fields','copy-text','translate-all'])assert.ok(p.includes("'data-act':'"+act+"'"),'the PDF editor still has «'+act+'»');}
// PDF editor rail and options bar (Sami 2026-12-13): a floating pill moved only by its grip, PDF24's four-group rail.
assert.equal(pkg.scripts['check:pdf-floating-bars'],'electron scripts/pdf-floating-bars-runtime.js','The floating bars check must stay runnable');
{const e=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 assert.ok(/floatKit\(\{area:[^]*?prefix:'kpdf\.'/.test(e)&&/function placeFormatBar\(\)\{[^]*?floatSaved\('propsPos'\)/.test(e),'the options bar keeps its own place');
 assert.ok(!/is-flyout/.test(e),'the options bar is never anchored to the selection');
 assert.ok(e.includes("'data-act':'props-more'")&&e.includes("class:'kpdf-props-pop'"),'the options pill keeps its less-used options behind «⋯»');}
// PDF24's thumbnails (Sami 2026-12-13): page cards with their own rotate/delete, «+» spots between pages, mouse drag.
assert.equal(pkg.scripts['check:pdf-thumbs'],'electron scripts/pdf-thumbs-runtime.js','The thumbnails check must stay runnable');
{const e=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 for(const act of ['page-rotate-left','page-rotate-right','page-delete','gap-files','gap-blank','gap-scan'])assert.ok(e.includes("'"+act+"'"),'the thumbnails keep «'+act+'»');
 assert.ok(/function thumbDrag\(/.test(e)&&/class:'kpdf-thumb-gap'/.test(e),'the thumbnails keep the mouse drag and the «+» spots');}
// The picture editor uses the PDF editor's rail and floating options pill (Sami 2026-12-13, KinanEditorTools.floatKit).
assert.equal(pkg.scripts['check:picture-rail'],'electron scripts/picture-rail-runtime.js','The picture rail check must stay runnable');
{const h=fs.readFileSync(path.join(root,'ui','index.html'),'utf8'),e=fs.readFileSync(path.join(root,'ui','editor.js'),'utf8');
 assert.ok(/id="captureEditorRail"/.test(h)&&/class="[^"]*kx-rail[^"]*kx-float/.test(h)&&/class="[^"]*kx-pill[^"]*kx-float[^"]*" id="captureEditorOptions"/.test(h),'the picture editor keeps the shared rail and pill');
 assert.ok(/\.floatKit;[^]*?prefix:'kedit\.'/.test(e),'the picture editor moves its rail and pill with the shared floatKit');}
// «Insert image» lands under the zoom and the scroll (Sami 2026-12-13): the middle of what is seen in both editors.
assert.equal(pkg.scripts['check:insert-image-view'],'electron scripts/insert-image-view-runtime.js','The insert image view check must stay runnable');
{const e=fs.readFileSync(path.join(root,'ui','editor.js'),'utf8'),p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 assert.ok(/function seenBox\(/.test(e)&&/function placeImage\(src,at\)\{[^]*?seenBox\(\)/.test(e),'the picture editor places an inserted picture in what is seen');
 assert.ok(/function viewPoint\(/.test(p)&&p.includes('const at=viewPoint();if(at)void insertPicture(at.page,at.point,item.getAsFile())'),'the PDF editor places a pasted picture in what is seen');}
// The picture editor always has a tool (Sami 2026-12-13): it opens on «تحديد» and a second press goes back to it.
assert.equal(pkg.scripts['check:picture-controls'],'electron scripts/picture-controls-runtime.js','The picture controls check must stay runnable');
{const e=fs.readFileSync(path.join(root,'ui','editor.js'),'utf8');
 assert.ok(/tool='select',dragging=null/.test(e)&&e.includes("tool=tool===next?'select':next;")&&!/tool=''/.test(e),'the picture editor is never left without a tool');}
// The picture editor's zoom stays put when an icon is pressed (owner 2026-12-13: «every click zooms in, more and more»):
// the fitted size is measured against the panel's largest stage, never the stage the last picture already widened.
assert.equal(pkg.scripts['check:editor-zoom-steady'],'electron scripts/editor-zoom-steady-runtime.js','The editor zoom check must stay runnable');
{const e=fs.readFileSync(path.join(root,'ui','editor.js'),'utf8');
 assert.ok(/function pictureRoom\(/.test(e)&&e.includes('const room=pictureRoom();')&&!/stage\.clientWidth-24/.test(e),'the picture editor fits the picture to the panel\'s largest stage, not to the stage it widened');}
// The folded picture panel in a short window, the opening focus, the Arabic size line and the tile rows (owner 2026-12-13).
assert.equal(pkg.scripts['check:picture-panel-fit'],'electron scripts/picture-panel-fit-runtime.js','The picture panel fit check must stay runnable');
// The approved picture panel layout (owner 2026-12-13, «نفذ المقترح»): the modes in the header, six named tiles, insert
// picture in the rail, background removal after rotate and size, a one-row export bar with quality only for JPG/WebP.
assert.equal(pkg.scripts['check:picture-panel-layout'],'electron scripts/picture-panel-layout-runtime.js','The picture panel layout check must stay runnable');
{const h=fs.readFileSync(path.join(root,'ui','index.html'),'utf8'),e=fs.readFileSync(path.join(root,'ui','editor.js'),'utf8');
 const bar=h.slice(h.indexOf('<header class="capture-editor-bar">'),h.indexOf('</header>',h.indexOf('<header class="capture-editor-bar">')));
 assert.ok(/role="tablist"/.test(bar)&&bar.includes('id="captureEditorModeImage"')&&bar.includes('id="captureEditorModePdf"'),'the picture editor modes are a tab list in its header');
 assert.ok(!h.includes('captureEditorPropsTitle')&&!/class="kx-tile"[^>]*data-editor-tool="crop"/.test(h),'the picture panel has no title row and no second crop');
 assert.ok(h.indexOf('data-acc="bg"')<h.indexOf('data-acc="filters"'),'background removal comes before the filters');
 assert.ok(/id="captureEditorQualityRow"/.test(h)&&e.includes("qualityRow.hidden=exportFormat==='png'"),'quality is shown only for JPG and WebP');}
// PDF ↔ picture (Sami 2026-12-13): the picture goes to the PDF editor as a page, the current page to the picture editor.
assert.equal(pkg.scripts['check:pdf-picture-link'],'electron scripts/pdf-picture-link-runtime.js','The PDF and picture link check must stay runnable');
{const e=fs.readFileSync(path.join(root,'ui','editor.js'),'utf8'),p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8'),m=fs.readFileSync(path.join(root,'electron','pdf','pdf-editor.js'),'utf8');
 assert.ok(/pdfEditorOpen\?\.\(\{picture:/.test(e),'the picture editor takes its picture to the PDF editor');
 assert.ok(/async function currentPagePicture\(/.test(p)&&/function pictureToPdf\(/.test(p),'the PDF editor hands its page to the picture editor and turns a picture into a page');
 assert.ok(/function openPictureAsPdf\(/.test(m),'the main process opens a picture as a new PDF');}
// Full element control (owner 2026-12-13): 8 resize handles and a rotate handle, line ends, dragged across pages.
assert.equal(pkg.scripts['check:pdf-element-control'],'electron scripts/pdf-element-control-runtime.js','The PDF element control check must stay runnable');
{const p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 assert.ok(/const HANDLE_DIRS=\['se','e','s','sw','w','nw','n','ne'\]/.test(p)&&/function handlesOf\(/.test(p)&&/'data-handle':'rotate'/.test(p),'a selected item has 8 resize handles and a rotate handle');
 assert.ok(/function sheetAt\(/.test(p)&&/is-dragging-out/.test(p),'an item dragged to another page follows the pointer over it');}
// Rail additions (owner 2026-12-13): stamp, signature and QR code in the rail's fourth group, the grip's dock grid.
assert.equal(pkg.scripts['check:pdf-rail-tools'],'electron scripts/pdf-rail-tools-runtime.js','The PDF rail tools check must stay runnable');
{const p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 assert.ok(p.includes("['image','stamp','signature','qr','more']]")&&/async function stampDialog\(/.test(p)&&/async function qrDialog\(/.test(p),'the rail has the stamp, signature and QR code tools');
 assert.ok(/function dockMenu\(/.test(p)&&/kpdf\.railDock/.test(p),'the rail grip docks the rail at 8 places');
 assert.ok(fs.existsSync(path.join(root,'vendor','pdf','qrcode-generator.js'))&&fs.existsSync(path.join(root,'vendor','pdf','LICENSE-qrcode-generator.txt')),'the QR code writer is bundled with its licence');}
// The signature dialog (owner 2026-12-13, PDF24): «اختيار توقيع», a local list, «+ توقيع جديد», four tabs, offline handwriting fonts.
assert.equal(pkg.scripts['check:pdf-signature-dialog'],'electron scripts/pdf-signature-dialog-runtime.js','The PDF signature dialog check must stay runnable');
{const p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8'),dir=path.join(root,'vendor','pdf','signature-fonts');
 assert.ok(/const SIG_FONTS=\[/.test(p)&&p.includes("['type','pdfSignTabType'],['draw','pdfSignTabDraw'],['upload','pdfSignTabUpload'],['camera','pdfSignTabCamera']"),'the signature dialog has the four tabs and the handwriting fonts');
 const ttf=fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>/\.ttf$/.test(f)):[];assert.ok(ttf.length>=7&&ttf.every(f=>fs.existsSync(path.join(dir,f.replace(/(-Regular)?\.ttf$/,'')+'-OFL.txt'))),'every bundled signature font has its OFL licence: '+ttf.join(','));
 assert.ok(/getUserMedia\(\{video:/.test(p)&&!/getUserMedia\(\{[^}]*audio:true/.test(p),'the signature camera asks for video only');
 assert.ok(!/input[^\n]{0,40}type:'color'/.test(p),'no colour input in the PDF editor');}
// The contextual bar on the selected item (owner 2026-12-13, PDF24): follows the item; comment notes; underline and strikethrough.
assert.equal(pkg.scripts['check:pdf-context-bar'],'electron scripts/pdf-context-bar-runtime.js','The PDF context bar check must stay runnable');
{const p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8'),c=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-compose.js'),'utf8');
 assert.ok(/function refreshCtxBar\(/.test(p)&&/function placeCtxBar\(/.test(p)&&/requestAnimationFrame\(step\)/.test(p),'the contextual bar follows the selected item');
 assert.ok(/Subtype:'Text'/.test(c)&&/underline/.test(c)&&/strike/.test(c),'comments are saved as notes and underline/strikethrough are drawn');}
// Every control that opens a colour picker in the PDF editor shows the colour picker icon (owner 2026-12-13 15:04).
assert.equal(pkg.scripts['check:pdf-colour-triggers'],'electron scripts/pdf-colour-triggers-runtime.js','The PDF colour triggers check must stay runnable');
{const p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 assert.ok(!/icon:'customize'[^\r\n]{0,80}fill-pick/.test(p)&&!/fill-pick[^\r\n]{0,40}icon:'customize'/.test(p),'the fill colour control does not show the sliders');}
// «فتح ملف» in the PDF editor takes pictures and opens them as a one-page PDF fitted to the page (owner 2026-12-13 15:04).
assert.equal(pkg.scripts['check:pdf-open-pictures'],'electron scripts/pdf-open-pictures-runtime.js','The PDF open pictures check must stay runnable');
{const m=fs.readFileSync(path.join(root,'electron','pdf','pdf-editor.js'),'utf8'),p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 assert.ok(/extensions:\['pdf',\.\.\.IMAGES\.EXTENSIONS\]/.test(m),'the open dialog offers PDFs and pictures');
 assert.ok(/function fitPage\(/.test(p)&&/S\.fitPage\)fitPage\(\)/.test(p),'a document made from a picture opens fitted to the page');}
// The device's fonts in the PDF editor (owner 2026-12-13 15:04): variable TrueType fonts and Windows registry fonts listed;
// a font without Arabic letters for Arabic text says so; a font that cannot be read says so.
assert.equal(pkg.scripts['check:pdf-system-fonts'],'electron scripts/pdf-system-fonts-runtime.js','The PDF system fonts check must stay runnable');
{const F=require(path.join(root,'electron','pdf','pdf-fonts.js')),p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 const reg=F.parseRegistryFonts('HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts\r\n    Cairo (TrueType)    REG_SZ    C:\\Users\\sami\\AppData\\Local\\Microsoft\\Windows\\Fonts\\Cairo-VariableFont_slnt,wght.ttf\r\n    Arial (TrueType)    REG_SZ    arial.ttf\r\n    Tajawal Bold (TrueType)    REG_SZ    D:\\Fonts\\Tajawal-Bold.ttf\r\n');
 assert.deepEqual(reg,['C:\\Users\\sami\\AppData\\Local\\Microsoft\\Windows\\Fonts\\Cairo-VariableFont_slnt,wght.ttf','D:\\Fonts\\Tajawal-Bold.ttf'],'Windows registry fonts with a full path are read (CRLF output): '+JSON.stringify(reg));
 const v=F.readFontFile(path.join(root,'assets','fonts','Alexandria-Variable.ttf'))[0];assert.ok(v&&v.variable&&!v.cff2&&v.arabic,'a variable TrueType font is read with its Arabic letters');
 assert.ok(/face\.variable&&face\.cff2/.test(fs.readFileSync(path.join(root,'electron','pdf','pdf-fonts.js'),'utf8')),'only CFF2 variable fonts are left out of the list');
 assert.ok(/function noteFontScript\(/.test(p)&&/pdfFontNotEmbedded/.test(p),'the editor says when Arabic falls back or a font cannot be read');}
// The side panel's first tab «العناصر المُدرجة» (owner 2026-12-13, PDF24): by page, colour dot, delete, a press selects.
assert.equal(pkg.scripts['check:pdf-inserted-items'],'electron scripts/pdf-inserted-items-runtime.js','The PDF inserted items check must stay runnable');
{const p=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 assert.ok(/kpdf-object-dot/.test(p)&&/function pickObject\(/.test(p)&&/function syncObjects\(/.test(p),'inserted items: colour dot, pick on its page, follows the pages');
 assert.equal(locales.t('ar','pdfPanelObjects'),'العناصر المُدرجة');assert.equal(locales.t('en','pdfPanelObjects'),'Inserted items');}
// Recorder strip (Sami 2026-12-13): the strip left for the recorder's bar is painted by the shell.
assert.equal(pkg.scripts['check:record-strip'],'electron scripts/record-strip-runtime.js','The recorder strip check must stay runnable');
assert.ok(/body\.capture-recording::before/.test(fs.readFileSync(path.join(root,'ui','experience-v2.css'),'utf8')),'the recorder strip is painted');
// Toolbar hover flash (owner 2026-12-13): the window backing is never repainted for a tip or a small drift (on Windows each repaint erases the whole window).
assert.equal(pkg.scripts['check:toolbar-hover-no-flash'],'electron scripts/toolbar-hover-no-flash-runtime.js','The toolbar hover flash check must stay runnable');
{const b=fs.readFileSync(path.join(root,'electron','window-backing.js'),'utf8'),wc=fs.readFileSync(path.join(root,'electron','window-controller.js'),'utf8');
 assert.ok(/kinanTransient/.test(b)&&/REPAINT_STEP/.test(b),'tips stay out of the backing average and only a real change repaints it');
 assert.ok(/pointerOnTips/.test(wc),'the backing waits while the pointer is on the toolbar tips');}
// Spatial canvas in real Electron (needs a display: xvfb-run -a npm run check:canvas).
// A failed download keeps one row and Retry restarts it there (real Electron, needs a display: npm run check:download-failed-row).
assert.equal(pkg.scripts['check:download-failed-row'],'electron scripts/download-failed-row-runtime.js','The failed-download row check must stay runnable');assert.ok(fs.existsSync(path.join(root,'scripts','download-failed-row-runtime.js')),'download-failed-row-runtime.js exists');
// The downloads lists stay still on progress and say when a file cannot be opened (real Electron, needs a display: npm run check:download-open-drag).
assert.equal(pkg.scripts['check:download-open-drag'],'electron scripts/download-open-drag-runtime.js','The download list open/drag check must stay runnable');assert.ok(fs.existsSync(path.join(root,'scripts','download-open-drag-runtime.js')),'download-open-drag-runtime.js exists');
assert.equal(pkg.scripts['check:canvas'],'node scripts/spatial-canvas-check.js','The spatial canvas runtime check must stay runnable');
assert.equal(pkg.scripts['check:home-card-press'],'electron scripts/home-card-press-runtime.js','The Home card press/drag runtime check (owner O3/O4) must stay runnable');assert.ok(fs.existsSync(path.join(root,'scripts','home-card-press-runtime.js')),'scripts/home-card-press-runtime.js must exist');
assert.equal(pkg.scripts['check:home-sidebar-corner'],'electron scripts/home-sidebar-corner-runtime.js','The Home sidebar corner runtime check (owner O5) must stay runnable');assert.ok(fs.existsSync(path.join(root,'scripts','home-sidebar-corner-runtime.js')),'scripts/home-sidebar-corner-runtime.js must exist');
assert.equal(pkg.scripts['check:page-corners'],'electron scripts/page-corners-runtime.js','The page corners runtime check (Settings, Bookmarks, Home and a website share one corner, owner 2026-12-21) must stay runnable');assert.ok(fs.existsSync(path.join(root,'scripts','page-corners-runtime.js')),'scripts/page-corners-runtime.js must exist');
{const runner=fs.readFileSync(path.join(root,'scripts','spatial-canvas-check.js'),'utf8');
 for(const s of ['spatial-canvas-runtime.js','spatial-canvas-restart-runtime.js'])assert.ok(runner.includes(s)&&fs.existsSync(path.join(root,'scripts',s)),'check:canvas must run '+s);
 assert.ok(/KINAN_CANVAS_PHASE:'2'/.test(runner),'check:canvas must relaunch KINAN on the same profile (restart phase 2)')}
assert(pkg.build.win.icon==='build/icon.ico','EXE must have a KINAN icon');
assert(pkg.build.nsis.artifactName.includes('Setup'),'Setup EXE name missing');
assert(pkg.build.portable.artifactName.includes('Portable'),'Portable EXE name missing');
assert(fs.existsSync(path.join(root,'BUILD_EXE.cmd')) && fs.existsSync(path.join(root,'BUILD.bat')),'On-device build launchers missing');
execFileSync(process.execPath,[path.join(root,'scripts/make-icon.js')],{stdio:'inherit'});
const ico=fs.readFileSync(path.join(root,'build/icon.ico'));
assert(ico.readUInt16LE(2)===1&&ico.readUInt16LE(4)===7,'ICO header invalid');
assert(ico.subarray(ico.readUInt32LE(18),ico.readUInt32LE(18)+8).equals(Buffer.from([137,80,78,71,13,10,26,10])),'PNG within ICO is invalid');
console.log('OK Windows local-build configuration and generated ICO ('+ico.length+' bytes)');
execFileSync(process.execPath,[path.join(root,'scripts/prayer-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/hark-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/tab-lookup-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/command-parser-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/command-actions-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/first-run-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/engine-audit-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/window-theme-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/sticky-notes-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/sticky-notes-theme-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/price-watch-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/price-watch-coalesce-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/coupons-qa.js')],{stdio:'inherit'});
// Toolbar items known to Settings and Customize, Arabic placeholders named as in English, pages' files in the Windows build
// (owner's Windows test, 2026-12-11), and the media panel and unified editor checks that were not run here.
execFileSync(process.execPath,[path.join(root,'scripts/toolbar-build-qa.js')],{stdio:'inherit'});
// One add-ons registry (split plan phase 5, 2026-12-14): electron/internal-addons.js holds the eight add-ons and the
// launcher and Settings › Add-ons read it instead of repeating it.
execFileSync(process.execPath,[path.join(root,'scripts/addons-registry-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/media-panel-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/unified-editor-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/editor-modifiers-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/editor-runtime-startup-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-pins-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-row-drag-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/phone-offer-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/downloads-clear-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/widevine-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/startup-timing-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/startup-order-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/window-initial-shell-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/hark-load-warning-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-preview-qa.js')],{stdio:'inherit'});

execFileSync(process.execPath,[path.join(root,'scripts/browser-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/find-bar-lang-qa.js')],{stdio:'inherit'});

execFileSync(process.execPath,[path.join(root,'scripts/tab-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/icon-widget-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/home-compact-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/home-search-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/home-feeds-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/tab-group-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/bookmark-manager-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/bookmarks-explorer-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/block-report-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/bookmark-tools-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/saved-sessions-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/cookie-manager-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/accounts-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/tab-sites-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/reader-shortcuts-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/reader-mode-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/reader-toggle-race-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/site-notes-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/page-translate-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/tab-sleep-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/address-suggest-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/address-display-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/backup-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/settings-search-keys-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/naming-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/site-permissions-list-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/block-report-adblock-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/phase2-phase3-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vault-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/autofill-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/autofill-offer-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/autofill-signin-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/field-history-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/form-data-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/autofill-https-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/autofill-current-field-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/autofill-picker-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/portable-launcher-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/mark-of-web-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vault-list-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vault-password-action-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vault-display-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/windows-shell-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/fast-quit-pending-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/fast-quit-guard-review-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/autofill-login-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/chrome-csv-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/private-window-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/clear-data-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/menu-size-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/tab-fit-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/look-scope-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/legal-cards-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/css-duplicates-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/css-duplicates-discovery-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/hover-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/shell-csp-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/error-log-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/failure-page-warning-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/dialog-ack-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/pdf-geometry-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/pdf-jpx-offline-qa.mjs')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/pdf-jbig2-offline-qa.mjs')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/leave-page-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/settings-select-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/crash-recovery-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/stress-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/auth-regression-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-actions-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/kinan-experience-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/settings-completeness-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/layout-manager-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/browser-regressions-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/ui-preferences-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/widget-preferences-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/device-location-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/weather-service-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/home-widgets-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/profile-recovery-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/session-end-deadline-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/profile-explicit-recovery-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/profile-bounded-input-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-state-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-hold-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/held-download-integrity-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/held-save-new-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/held-replacement-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/held-occupied-policy-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/held-boundary-qa.js')],{stdio:'inherit'});
// A fast download that cannot start (no byte yet) continues in Chromium's own downloader in the same row (hark.com/windows).
assert.equal(pkg.scripts['check:download-fallback'],'node scripts/download-fast-fallback-qa.js','The fast-download fallback check must stay runnable');
execFileSync(process.execPath,[path.join(root,'scripts/download-fast-fallback-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-warning-qa.js')],{stdio:'inherit'});
// A download the network stopped waits for connection and resumes by itself (owner, Windows 0.9.166, bugs 1-2).
assert.equal(pkg.scripts['check:download-network'],'node scripts/download-network-resume-qa.js','The download network-resume check must stay runnable');
execFileSync(process.execPath,[path.join(root,'scripts/download-network-resume-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-no-range-drop-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-ux-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/corrupt-resume-fault-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/tunnel-process-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/browser-vpn-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/browser-vpn-lazy-reload-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vpn-split-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/network-routing-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/adblock-coverage-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/stability-build-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/windows-vpn-security-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/build-vpn-inputs-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/noor-batch2-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vpn-publication-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/audit-packaging-inventory-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/audit-sbom-runtime-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/audit-packaged-runtime-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/kinan-vpn-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/video-skip-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/interaction-reliability-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/audit-state-notify-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/chrome-input-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/wheel-scroll-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/sidebar-all-pages-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vtabs-bounds-coalesce-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vtabs-morph-bounds-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/hark-visual-compatibility-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/menu-surface-qa.js')],{stdio:'inherit'});


execFileSync(process.execPath,[path.join(root,'scripts/shortcuts-groups-qa.js')],{stdio:'inherit'});
// The owner's shortcut map (2026-12-12): every default, the fixed extra keys, saved keys kept, wiring.
execFileSync(process.execPath,[path.join(root,'scripts/shortcuts-map-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/favicon-discovery-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/page-wait-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/browser-management-qa.js')],{stdio:'inherit'});

execFileSync(process.execPath,[path.join(root,'scripts/icons-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/design-v2-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/league-card-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/home-flicker-fonts-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/my-clubs-service-qa.js')],{stdio:'inherit'});

execFileSync(process.execPath,[path.join(root,'scripts/core-services-qa.js')],{stdio:'inherit'});

execFileSync(process.execPath,[path.join(root,'scripts/installer-vpn-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/installer-design-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/ipc-surface-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/bookmark-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/sessions-notes-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/history-permissions-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/adblock-service-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/adblock-reenable-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/adblock-cosmetic-swap-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/accounts-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/cookies-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vault-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vault-queued-save-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/backup-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/block-counts-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/vpn-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/home-feeds-behaviour-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/page-channels-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/scriptlet-bundle-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/scriptlet-globals-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/module-names-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/account-tabs-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/account-expand-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/apps-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/browsing-data-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/window-tabs-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/tab-snapshots-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/perf-capture-backpressure-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/dependent-settings-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/settings-cards-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/site-styles-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/text-size-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/submenu-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/search-suggest-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/settings-alignment-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/home-data-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/app-preferences-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/default-browser-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/autofill-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/chrome-import-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/page-tools-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/settings-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/adblock-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/video-skip-ipc-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/site-dark-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/page-behavior-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/module-scope-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/local-gate-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/project-md-size-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/download-defender-realtime-qa.js')],{stdio:'inherit'});

require('node:child_process').execFileSync(process.execPath,[require('node:path').join(__dirname,'fast-download-restored-prepartition-qa.js')],{stdio:'inherit'});
require('node:child_process').execFileSync(process.execPath,[require('node:path').join(__dirname,'fast-download-publish-race-qa.js')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/publish-quit-boundaries-v2.cjs'),path.join(root,'electron')],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'scripts/final-checkpoint-fault-qa.cjs'),path.join(root,'electron')],{stdio:'inherit'});
for(const name of ['units','transfers','safety','retry','segments','browser','ui','resume','queue','windows','media','stealing','hostcap','outage','restart'])require('node:child_process').execFileSync(process.execPath,[require('node:path').join(__dirname,'test-fast-download-'+name+'.js')],{stdio:'inherit'});
// The live checks (each opens a real KINAN) are only checked for registration here; together they took 7 minutes on
// Linux under xvfb (npm run check itself about 4) and need a display, so `npm run check` does not run them: `npm run check:live` does (owner audit
// 2026-12-12, scripts/live-checks.js). Since the owner's editor work was integrated (2026-12-12) the picture editor's audit
// passes, so it is in that list with «Open with».
// Owner 2026-12-13 (hark.com's blue behind the vertical tab list and at the window edges): the window's backing is made
// from KINAN's own view (the shell) only, never from a website (scripts/vtabs-site-colour-runtime.js measures it).
{const wc=fs.readFileSync(path.join(root,'electron','window-controller.js'),'utf8'),wb=fs.readFileSync(path.join(root,'electron','window-backing.js'),'utf8');
 assert.ok(/own:view=>view===p\.ui/.test(wc),'the window backing is measured from the shell only (own:view=>view===p.ui)');
 assert.ok(/averageWindow\(win,fallback\(\),own\)/.test(wb)&&/\(!own\|\|own\(v\)\)/.test(wb),'window-backing.js keeps the average to the views own() accepts');
 // ...and while the shell lies under the page it paints every pixel (no clear hole a late frame shows black on Windows).
 const zs=fs.readFileSync(path.join(root,'ui','zen-sheet.css'),'utf8'),ap=fs.readFileSync(path.join(root,'ui','app.js'),'utf8');
 assert.ok(/html\.kx-shell-under body:not\(\.kx-sidebar-ghost\):not\(\.quick-peek-open\)>\.kx-page-frame\{-webkit-mask-image:none;mask-image:none\}/.test(zs)&&/html\.kx-shell-under\.site-live body\.site-live/.test(zs),'zen-sheet.css fills the shell under the page (kx-shell-under)');
 assert.ok(/function shellUnder\(/.test(ap)&&/under\(false\)/.test(ap),'ui/app.js clears the hole before it raises the shell');}
{const {LIVE}=require('./live-checks.js');
 assert.equal(pkg.scripts['check:live'],'node scripts/live-checks.js','check:live must stay runnable');
 for(const [name] of LIVE){assert.ok(pkg.scripts[name],'check:live runs '+name+', which must be in package.json');}
 for(const name of ['check:kinan-editor-tools','check:editor-open-with','check:editor-resize-keys','check:pdf-text-order','check:pdf-text-select'])assert.ok(LIVE.some(([n])=>n===name),'check:live runs '+name);
 console.log('\nNOTE npm run check passed without opening KINAN. Now run the '+LIVE.length+' live checks: npm run check:live');}
