# B-M6: Windows QA export inventory

Original inventory and consumer evidence from local 830b79b0. Line references and scanner counts below refer to its source snapshot, not current integration line numbers. The previous safeEntryName export removal came from e625cfa0. No declarations or live object properties were removed.

## B-┘à6 | Remaining Electron exports closure at a2f75b4d

### Provenance and reconciliation

No standalone saved 73-key list was found. The search covered tracked and untracked files, docs history, refs and unreachable commits, stashes, worktrees, temporary QA/profile artifacts, and session logs available to this worktree. The earlier section at d2eb9191 records the scan method and count (953), and docs/audit-bm6-startup-sessions-tabs.md is the settled 43-export inventory. Applying the d2eb9191 skip rules to the tracked tree at a2f75b4d reconstructs the 73 unique identifier keys: 51 keys in 39 path-filtered modules (/ipc|preload|permission|session|startup|page-actions/i, excluding the five explicit modules) and 22 keys in the five explicit modules page-behavior.js (9), pdf/pdf-fonts.js (3), capture/capture-overlay.js (1), cookie-manager.js (8), and page-actions.js (1), across 44 distinct modules.

The Acorn inventory of all 278 tracked electron/**/*.js files at a2f75b4d found 253 top-level module.exports object assignments with 1070 properties (1068 noncomputed identifier keys and 2 spreads), 7 non-object exports (3 identifiers, 3 arrays, 1 function), and 18 modules without exports. The 1068 keys reconcile as 952 in the 192 modules of the earlier scan (the old count 953 included safeEntryName, removed at e625cfa0), 43 settled exports in 17 modules, and these 73. There were no computed or literal keys, getter/method export properties, ESM exports, secondary module.exports assignments, or parse failures. The settled 43 were not reopened, and the other 952 keys were not rescanned.

Consumers were traced over tracked JS/CJS/MJS files with Acorn (literal requires, destructuring, aliases, direct property reads, and whole-module handoffs), then whole-module handoffs and path.join requires were checked manually. Every retained row has a tracked reader outside the defining module. readFontFile is retained through scripts/qa.js:419-423. Only seven keys had no external reader and no dynamic or reflection path found in the tracked tree; only those seven export keys were removed. Internal declarations/usages remain, and the ASKABLE contract stays on the object returned by createPermissionPrompt. After the five edits the inventory is 253 object-export modules, 1061 identifier keys, 2 spreads, 7 non-object exports, and 18 modules without exports.

### Coverage of the 73 reconstructed identifiers

Lines in the export column are the defining module's export/member line; for the seven removed keys, it is the module.exports line where the key stood at a2f75b4d. path-filtered and excluded-5 are the two skip-rule groups above. Consumer references are representative tracked readers; whole-module handoffs were checked for the listed modules (clipboard-ipc.js, cookie-manager.js, page-behavior.js, and pdf-fonts.js).

| # | Group | Module | Export (line) | External consumer evidence | Decision |
| --- | --- | --- | --- | --- | --- |
| 1 | path-filtered | electron/accounts-ipc.js | registerAccountsIpc (45) | electron/main.js:247,1677; scripts/accounts-ipc-qa.js:6,13 | Retain |
| 2 | path-filtered | electron/adblock/adblock-ipc.js | registerAdblockIpc (57) | electron/main.js:312,1721; scripts/adblock-ipc-qa.js:6,14 | Retain |
| 3 | path-filtered | electron/app-preferences-ipc.js | registerAppPreferencesIpc (102) | electron/main.js:288,1806; scripts/app-preferences-ipc-qa.js:5,9 | Retain |
| 4 | path-filtered | electron/apps-ipc.js | registerAppsIpc (57) | electron/main.js:274,1853; scripts/apps-ipc-qa.js:5,11 | Retain |
| 5 | path-filtered | electron/backup-ipc.js | registerBackupIpc (53) | electron/main.js:250,1718; scripts/backup-ipc-qa.js:5,10; scripts/data-safety-qa.js:32 | Retain |
| 6 | path-filtered | electron/bookmark-ipc.js | registerBookmarkIpc (237) | electron/main.js:243,1852; scripts/bookmark-ipc-qa.js:5,9 | Retain |
| 7 | path-filtered | electron/bookmark-ipc.js | sanitizeBookmarkName (237) | electron/main.js:243,1715; scripts/bookmark-ipc-qa.js:5,97 | Retain |
| 8 | path-filtered | electron/browsing-data-ipc.js | registerBrowsingDataIpc (33) | electron/main.js:272,1676; scripts/browsing-data-ipc-qa.js:5,9; scripts/clear-data-qa.js:56 | Retain |
| 9 | path-filtered | electron/canvas-ipc.js | registerCanvasIpc (126) | electron/main.js:283,1832 (source assertion in scripts/spatial-canvas-qa.js:46,56) | Retain |
| 10 | path-filtered | electron/capture/capture-ipc.js | registerCaptureIpc (665) | electron/main.js:316,1856; scripts/capture-clipboard-qa.js:70,76; scripts/capture-runtime.js:14,40 | Retain |
| 11 | excluded-5 | electron/capture/capture-overlay.js | regionOverlayScript (73) | electron/capture/capture-ipc.js:98,502; scripts/capture-select-runtime.js:10,35,54 | Retain |
| 12 | path-filtered | electron/chrome-import-ipc.js | registerChromeImportIpc (61) | electron/main.js:298,1675; scripts/chrome-import-ipc-qa.js:8,10; scripts/persist-background-qa.js:59 | Retain |
| 13 | path-filtered | electron/clipboard-ipc.js | registerClipboardIpc (183) | electron/main.js:282,1829; scripts/clipboard-qa.js:8,14; register fakes at scripts/download-preview-dom.cjs:16-17, scripts/find-bar-language-runtime.js:23-24, scripts/leave-page-runtime.js:13-14 | Retain |
| 14 | path-filtered | electron/clipboard-ipc.js | normalizeItems (183) | No external read; internal calls at 51,59 (declaration at 172) | Removed export key; internal function kept |
| 15 | path-filtered | electron/clipboard-ipc.js | MAX_ITEMS (183) | scripts/clipboard-qa.js:8,41-42 | Retain |
| 16 | path-filtered | electron/clipboard-ipc.js | MAX_TEXT (183) | No external read; internal checks at 87,176 (declared at 11) | Removed export key; internal constant kept |
| 17 | path-filtered | electron/clipboard-ipc.js | POLL_MS (183) | No external read; internal interval at 121 (declared at 11) | Removed export key; internal constant kept |
| 18 | path-filtered | electron/command-bar-ipc.js | registerCommandBarIpc (90) | electron/main.js:280,1824; scripts/windows-maintenance-qa.js:53,56 | Retain |
| 19 | excluded-5 | electron/cookie-manager.js | siteOf (55) | scripts/cookie-manager-qa.js:16-17 | Retain |
| 20 | excluded-5 | electron/cookie-manager.js | validSite (55) | electron/cookies-ipc.js:28,37; scripts/cookie-manager-qa.js:18 | Retain |
| 21 | excluded-5 | electron/cookie-manager.js | belongsTo (55) | electron/cookies-ipc.js:39; scripts/cookie-manager-qa.js:19 | Retain |
| 22 | excluded-5 | electron/cookie-manager.js | groupBySite (55) | electron/cookies-ipc.js:27; scripts/cookie-manager-qa.js:21,24 | Retain |
| 23 | excluded-5 | electron/cookie-manager.js | cookiesFor (55) | electron/cookies-ipc.js:28; scripts/cookie-manager-qa.js:26,34 | Retain |
| 24 | excluded-5 | electron/cookie-manager.js | describe (55) | No external module read; internal .map(describe) at 40 (declaration at 32) | Removed export key; internal function kept |
| 25 | excluded-5 | electron/cookie-manager.js | removalUrl (55) | electron/cookies-ipc.js:33,41; scripts/cookie-manager-qa.js:36-39 | Retain |
| 26 | excluded-5 | electron/cookie-manager.js | findExact (55) | electron/cookies-ipc.js:32; scripts/cookie-manager-qa.js:40-42 | Retain |
| 27 | path-filtered | electron/cookies-ipc.js | registerCookiesIpc (87) | electron/main.js:248,1679; scripts/browser-regressions-qa.js:74; scripts/cookies-ipc-qa.js:6,16 | Retain |
| 28 | path-filtered | electron/diagnostics-ipc.js | registerDiagnosticsIpc (141) | electron/main.js:295,1818 | Retain |
| 29 | path-filtered | electron/diagnostics-ipc.js | FEEDBACK_EMAIL (141) | No external module read; internal declaration at 13 and uses at 133,136-137. The UI defines its own local FEEDBACK_EMAIL (ui/kinan-experience.js:1729; ui/settings/12-core-settings.js:231) | Removed export key; internal constant kept |
| 30 | path-filtered | electron/dns-ipc.js | registerDnsIpc (27) | electron/main.js:266,1731; scripts/dns-privacy-qa.js:144 | Retain |
| 31 | path-filtered | electron/download-ipc.js | registerDownloadIpc (171) | electron/main.js:315,1855; scripts/download-failed-row-runtime.js:17,57; scripts/download-ipc-qa.js:6,16; scripts/download-ux-qa.js:137,161 | Retain |
| 32 | path-filtered | electron/floating/floating-browser-ipc.js | registerFloatingBrowserIpc (12) | electron/main.js:290,1662; scripts/contracts/persistence-contract-qa.js:12 | Retain |
| 33 | path-filtered | electron/history-permissions-ipc.js | registerHistoryPermissionsIpc (97) | electron/main.js:246,1867; scripts/contracts/persistence-contract-qa.js:25-27; scripts/history-permissions-ipc-qa.js:6,10 | Retain |
| 34 | path-filtered | electron/history-permissions-ipc.js | SITE_PERMISSION_KINDS (97) | scripts/history-permissions-ipc-qa.js:6,37; source assertion in scripts/site-permissions-list-qa.js:7 | Retain |
| 35 | path-filtered | electron/home-data-ipc.js | registerHomeDataIpc (36) | electron/main.js:297,1805; scripts/home-data-ipc-qa.js:5,11 | Retain |
| 36 | path-filtered | electron/media-panel-ipc.js | registerMediaPanelIpc (259) | electron/main.js:317,1857; scripts/image-ingress-a65-qa.js:60,67; scripts/media-clip-preview-runtime.js:6,9; scripts/media-clip-runtime.js:12,63; scripts/media-zip-qa.js:6 | Retain |
| 37 | path-filtered | electron/media-panel-ipc.js | readBoundedResponse (259) | scripts/image-ingress-a65-qa.js:60,89 | Retain |
| 38 | excluded-5 | electron/page-actions.js | createPageActions (292) | electron/main.js:260,776; scripts/media-save-log-qa.js:4,13 | Retain |
| 39 | excluded-5 | electron/page-behavior.js | MAX_SITES (185) | scripts/page-behavior-qa.js:40-41,130 | Retain |
| 40 | excluded-5 | electron/page-behavior.js | ownMenuApp (185) | scripts/page-behavior-qa.js:101-102 | Retain |
| 41 | excluded-5 | electron/page-behavior.js | cleanHost (185) | scripts/page-behavior-qa.js:30-33 | Retain |
| 42 | excluded-5 | electron/page-behavior.js | hostOf (185) | scripts/page-behavior-qa.js:27-29 | Retain |
| 43 | excluded-5 | electron/page-behavior.js | normalize (185) | electron/main.js:611; scripts/page-behavior-qa.js:12-14,36,41 | Retain |
| 44 | excluded-5 | electron/page-behavior.js | resolve (185) | electron/main.js:684,1894; scripts/page-behavior-qa.js:15,19,21,23-24,45,47-48,54,56-57,59-60,66-68,73,77,83-87,95,99 | Retain |
| 45 | excluded-5 | electron/page-behavior.js | setGlobal (185) | electron/main.js:1877; scripts/page-behavior-qa.js:44,125 | Retain |
| 46 | excluded-5 | electron/page-behavior.js | setGlobalCopy (185) | electron/main.js:1878; scripts/page-behavior-qa.js:18,22,81,109 | Retain |
| 47 | excluded-5 | electron/page-behavior.js | setSite (185) | electron/main.js:1883; scripts/page-behavior-qa.js:20,46,53,55,64,69,81-82,85,103,106,108,126-128,131-132 | Retain |
| 48 | path-filtered | electron/page-channels-ipc.js | registerPageChannelsIpc (454) | electron/main.js:267,1646; scripts/page-channels-harness.js:4,9 | Retain |
| 49 | path-filtered | electron/page-tools-ipc.js | registerPageToolsIpc (82) | electron/main.js:300,1719; scripts/page-tools-ipc-qa.js:5,16 | Retain |
| 50 | path-filtered | electron/pdf/pdf-editor-ipc.js | registerPdfEditorIpc (113) | electron/main.js:1660 (inline require and call) | Retain |
| 51 | excluded-5 | electron/pdf/pdf-fonts.js | createPdfFonts (218) | electron/main.js:1104,1109; scripts/pdf-editor-fixtures.js:14,18; scripts/pdf-editor-text-qa.js:30,38; scripts/pdf-open-speed-runtime.js:20-23 | Retain |
| 52 | excluded-5 | electron/pdf/pdf-fonts.js | readFontFile (218) | scripts/qa.js:419-423 (path.join require destructured at 419; F.readFontFile at 422) | Retain (path.join consumer) |
| 53 | excluded-5 | electron/pdf/pdf-fonts.js | parseRegistryFonts (218) | scripts/pdf-editor-text-qa.js:30-31; scripts/qa.js:419-421 (path.join require; F.parseRegistryFonts at 420) | Retain |
| 54 | path-filtered | electron/settings-ipc.js | registerSettingsIpc (54) | electron/main.js:307,1680; scripts/settings-ipc-qa.js:5,9; scripts/contracts/persistence-contract-qa.js:19-21 | Retain |
| 55 | path-filtered | electron/site-apps-ipc.js | registerSiteAppsIpc (33) | electron/main.js:276,1854 | Retain |
| 56 | path-filtered | electron/site-dark-ipc.js | registerSiteDarkIpc (15) | electron/main.js:319,1827 | Retain |
| 57 | path-filtered | electron/site-permission-prompt.js | createPermissionPrompt (63) | electron/main.js:895,1119; scripts/browsing-errors-qa.js:6,18,29,34,38-39 | Retain |
| 58 | path-filtered | electron/site-permission-prompt.js | ASKABLE (63) | No external read of the module key. The returned object field ASKABLE is consumed at electron/downloads-controller.js:438,522 through permissionPrompt (main.js:895,1119) | Removed export key; constant and returned field kept |
| 59 | path-filtered | electron/site-style-ipc.js | registerSiteStyleIpc (151) | electron/main.js:245,1711; scripts/site-styles-qa.js:288,406 | Retain |
| 60 | path-filtered | electron/snap-layouts-ipc.js | registerSnapLayoutsIpc (99) | electron/main.js:279,1822; scripts/snap-layouts-qa.js:13,162,230 | Retain |
| 61 | path-filtered | electron/sticky-notes-ipc.js | registerStickyNotesIpc (21) | electron/main.js:281,1828; scripts/sticky-notes-qa.js:66,85,96 | Retain |
| 62 | path-filtered | electron/subtitles/video-subtitles-ipc.js | registerVideoSubtitlesIpc (25) | electron/main.js:310,1760; scripts/video-subtitles-qa.js:538,722 | Retain |
| 63 | path-filtered | electron/theme-ipc.js | registerThemePackIpc (48) | electron/main.js:308,1681; scripts/theme-pack-qa.js:172,202 | Retain |
| 64 | path-filtered | electron/update-feed-ipc.js | registerUpdateFeedIpc (211) | electron/main.js:294,1809; scripts/audit-update-launch-qa.js:5,15; scripts/update-installer-survives-qa.js:12,14; scripts/update-progress-qa.js:78,84; scripts/update-service-qa.js:152 | Retain |
| 65 | path-filtered | electron/update-feed-ipc.js | installerArgs (211) | scripts/update-service-qa.js:142,144-145 | Retain |
| 66 | path-filtered | electron/vault/autofill-ipc.js | registerAutofillIpc (44) | electron/main.js:299,1663; scripts/autofill-ipc-qa.js:5,8; scripts/autofill-offer-qa.js:29; scripts/autofill-qa.js:46; scripts/form-data-qa.js:50 | Retain |
| 67 | path-filtered | electron/vault/vault-ipc.js | registerVaultIpc (97) | electron/main.js:249,1674; scripts/vault-ipc-qa.js:5,11 | Retain |
| 68 | path-filtered | electron/video-skip-ipc.js | registerVideoSkipIpc (51) | electron/main.js:309,1761; scripts/kinan-experience-qa.js:137; scripts/video-skip-ipc-qa.js:6,16 | Retain |
| 69 | path-filtered | electron/vpn/vpn-ipc.js | registerVpnIpc (183) | electron/main.js:265,1730; scripts/vpn-ipc-qa.js:6,15 | Retain |
| 70 | path-filtered | electron/wallpaper-folder-ipc.js | registerWallpaperFolderIpc (78) | electron/main.js:292,1807; scripts/contracts/persistence-contract-qa.js:29; scripts/wallpaper-folder-qa.js:6,20,32 | Retain |
| 71 | path-filtered | electron/wallpaper-folder-ipc.js | readBoundedFile (78) | No external read of this module key; internal helper declaration at 12 and call at 63. The same-named helper in electron/pdf/pdf-editor.js:29,706 belongs to a different module | Removed export key; internal helper kept |
| 72 | path-filtered | electron/wallpaper-folder-ipc.js | MAX_FILE (78) | scripts/wallpaper-folder-qa.js:6,39 | Retain |
| 73 | path-filtered | electron/wallpaper-online-ipc.js | registerWallpaperOnlineIpc (65) | electron/main.js:293,1808 | Retain |

### Non-identifier export forms (2 spreads and 7 non-object exports)

These nine export forms were not included in the 73-key identifier list. All were retained after consumer checks; none was removed. The unusual forms matter because literal key checks alone cannot see spread members, array values, injected vendor sources, or a single callable function export.

| # | Module | Export form (line) | Consumer evidence | Decision |
| --- | --- | --- | --- | --- |
| 1 | electron/price-compare/scan.js | Object spread: module.exports={...scanner,scannerFactory} (283) | electron/price-watch.js:16,277,280 uses scan.clean; electron/price-compare/index.js:9,108 uses priceValue; stores/common.js:6,23,25,32 uses clean, priceValue, fromHtml; stores/general.js:19,22; window-pool.js:6,66,76 spreads scannerFactory into page source; scripts/price-watch-qa.js:24,32 uses priceValue | Retain |
| 2 | electron/subtitles/subtitle-core.js | Object spread: module.exports={subtitleCore,...subtitleCore()} (168) | electron/subtitles/video-subtitles-page.js:23,532 uses subtitleCore; electron/subtitles/video-subtitles.js:19,305 imports and re-exports CORE; scripts/video-subtitles-qa.js:15,124-186 uses subtitleCore, fitTiming, durationScale, prepare, cuesAt and createOnsetDetector | Retain |
| 3 | electron/internal-addons.js | Identifier export: api (5) | electron/service-registry.js:4 destructures find and get; electron/video-skip.js:5 calls find('kinan.video-skip'); ui/index.html:431 exposes window.KINAN_ADDONS used by ui/kinan-experience.js:186,1689 and scripts/addons-registry-runtime.js:37,47 | Retain |
| 4 | electron/price-compare/stores/electronics.js | Array export (52) | electron/price-compare/stores/index.js:7,16 spreads electronics into STORES | Retain |
| 5 | electron/price-compare/stores/grocery.js | Array export (46) | electron/price-compare/stores/index.js:8,16 spreads grocery into STORES | Retain |
| 6 | electron/price-compare/stores/health-beauty.js | Array export (26) | electron/price-compare/stores/index.js:9,16 spreads health-beauty into STORES | Retain |
| 7 | electron/vendor/readability/Readability.js | Identifier export: Readability (2785) | electron/reader-mode.js:13-17,65,98 reads the vendor source for injection; scripts/reader-mode-qa.js:10-14 checks file presence and shape | Retain |
| 8 | electron/vendor/readability/Readability-readerable.js | Identifier export: isProbablyReaderable (121) | electron/reader-mode.js:13-17,117-118 reads the vendor source for injection; scripts/reader-mode-qa.js:10-14 checks file presence and shape | Retain |
| 9 | electron/window-thumbnail.js | Function export: trackThumbnail(win) (73) | electron/window-controller.js:97 requires the module and invokes the returned function with win; scripts/window-initial-shell-qa.js:26 fakes the callable module export | Retain |

### Changes and verification

Five module.exports lines changed, removing seven unused export keys only:

- electron/clipboard-ipc.js:183: removed normalizeItems, MAX_TEXT and POLL_MS; kept registerClipboardIpc and MAX_ITEMS. Internal declarations and internal uses remain at 11, 51, 59, 87, 121, 172 and 176.
- electron/cookie-manager.js:55: removed describe; kept siteOf, validSite, belongsTo, groupBySite, cookiesFor, removalUrl and findExact. describe remains an internal helper called at 40.
- electron/diagnostics-ipc.js:141: removed FEEDBACK_EMAIL; kept registerDiagnosticsIpc. The constant remains at 13 and is used by the feedback handler at 133, 136-137.
- electron/site-permission-prompt.js:63: removed the top-level ASKABLE export; kept createPermissionPrompt. The constant at 9, its internal use at 32, and the returned {ask,saved,ASKABLE} contract at 61 remain; downloads-controller reads the returned ASKABLE at 438 and 522.
- electron/wallpaper-folder-ipc.js:78: removed readBoundedFile; kept registerWallpaperFolderIpc and MAX_FILE. The helper remains at 12 and is called at 63.

Targeted checks and source gates in the branch worktree passed after the edits:

- Post-edit Acorn verification: all five changed files export exactly the expected keys, all internal names remain, and the tracked Electron inventory is 278 JS files, 253 object-export modules, 1061 identifier keys, 2 spreads, 7 non-object exports and 18 modules without exports.
- node --check on all five changed JS files; ESLint on all five changed files; git diff whitespace check with cr-at-eol; all five files remain CRLF with no BOM.
- node scripts/clipboard-qa.js; node scripts/cookie-manager-qa.js; node scripts/browsing-errors-qa.js; node scripts/wallpaper-folder-qa.js; node scripts/diagnostics-qa.js; node scripts/cookies-ipc-qa.js; node scripts/ipc-surface-qa.js; node scripts/contracts/persistence-contract-qa.js.
- NODE_PATH pointing to the existing integration worktree node_modules: node scripts/permission-query-qa.js (the branch worktree has no node_modules).
- Full node scripts/qa.js passed with NODE_PATH pointing to the existing integration worktree node_modules. Full npm.cmd run check passed with that NODE_PATH and that worktree's node_modules/.bin on PATH; no packages were installed.
- Documentation gate npm run check:docs passed after this section was added.

No GUI, real Windows profile, installer or network test was run for this closure. No push or merge was performed. The commit is local to hark/bm6-rest-9191.
