'use strict';
// What every window channel may do for a private window, in one place (refactor stage 5).
//   private: 'deny'      never acts for a private window; the guard replies `refuse` (today's reply, exactly)
//            'custom'    the channel itself decides (its private reply depends on the call, e.g. the current state)
//            'session'   acts only on that window's own tabs, view or network session
//            'read-only' reads shared data, changes none of it
//   writes:  'store'     changes the saved profile from a normal window (the private contract measures it)
//            'none'      does not
// Every handle('name') in electron/ must have an entry here (scripts/channel-policy-qa.js), and the private
// contract checks that each 'deny' channel answers a private window exactly with its `refuse`.
const POLICY=Object.freeze({
 // command-bar-ipc.js (windows of the same kind only, so a private window reaches private windows only)
 'command-windows':{private:'custom',writes:'none'},
 'command-move-tabs':{private:'custom',writes:'none'},
 'command-gather':{private:'custom',writes:'none'},
 'command-close-window':{private:'custom',writes:'none'},
 'command-aliases':{private:'read-only',writes:'none'},
 'command-alias-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 // sticky-notes-ipc.js (a private window starts with no notes and keeps its own in memory only)
 'sticky-notes-get':{private:'custom',writes:'none'},
 'sticky-notes-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 // clipboard-ipc.js (the clipboard manager: the last 50 copied texts, kept in the profile; a private window
 // never reads, writes or pastes them, and the watcher stops while a private window is focused)
 'clipboard-get':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'clipboard-paste':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'clipboard-pin':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'clipboard-remove':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'clipboard-clear':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'clipboard-settings-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 // canvas-ipc.js (spatial canvas): the private window keeps its boards in memory only
 'canvas-state':{private:'custom',writes:'none'},
 'canvas-save':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'canvas-snapshot':{private:'session',writes:'none'},
 'canvas-group':{private:'session',writes:'none'},
 'canvas-open-group':{private:'session',writes:'none'},
 'canvas-open-tabs':{private:'session',writes:'none'},
 'canvas-close-tabs':{private:'session',writes:'none'},
 'canvas-save-session':{private:'deny',refuse:false,writes:'store'},
 'canvas-export':{private:'session',writes:'none'},
 // pdf-editor-ipc.js (PDF editor, owner 2026-12-08): each answers the editor of one tab of that window, or the shell;
 // nothing writes the profile. A private window sees no recent downloads and always saves through the dialog.
 'pdf-doc':{private:'session',writes:'none'},
 'pdf-theme':{private:'session',writes:'none'},
 'pdf-open-dialog':{private:'session',writes:'none'},
 'pdf-open-path':{private:'session',writes:'none'},
 'pdf-open-url':{private:'session',writes:'none'},
 'pdf-open-download':{private:'session',writes:'none'},
 'pdf-fonts':{private:'session',writes:'none'},
 'pdf-font-bytes':{private:'session',writes:'none'},
 'pdf-save':{private:'session',writes:'none'},
 'pdf-save-text':{private:'session',writes:'none'},
 'pdf-print':{private:'session',writes:'none'},
 'pdf-state':{private:'session',writes:'none'},
 'pdf-close':{private:'session',writes:'none'},
 'pdf-fetch-image':{private:'session',writes:'none'},
 'pdf-save-target':{private:'session',writes:'none'},
 'pdf-pick-folder':{private:'session',writes:'none'},
 'pdf-file-exists':{private:'session',writes:'none'},
 'pdf-save-to':{private:'session',writes:'none'},
 'pdf-pick-files':{private:'session',writes:'none'},
 'pdf-convert-image':{private:'session',writes:'none'},
 'pdf-folder-files':{private:'session',writes:'none'},
 'pdf-folder-read':{private:'session',writes:'none'},
 'pdf-open-bytes':{private:'session',writes:'none'},
 'pdf-save-image':{private:'session',writes:'none'},
 'pdf-image-editor':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'pdf-scanners':{private:'session',writes:'none'},
 'pdf-scan':{private:'session',writes:'none'},
 'pdf-ocr':{private:'session',writes:'none'},
 'pdf-signatures':{private:'read-only',writes:'none'},
 'pdf-signature-save':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'pdf-signature-delete':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'pdf-copy-text':{private:'session',writes:'none'},
 'pdf-translate':{private:'session',writes:'none'},
 'pdf-translate-google':{private:'session',writes:'none'},
 'pdf-open-link':{private:'session',writes:'none'},
 'pdf-editor-open':{private:'session',writes:'none'},
 'pdf-recent-downloads':{private:'custom',writes:'none'},
 'pdf-download-thumb':{private:'custom',writes:'none'},
 'pdf-latest-screenshot':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'pdf-open-settings':{private:'session',writes:'none'},
 'pdf-paste-image':{private:'session',writes:'none'},
 // price-watch.js (the list belongs to the normal profile; a private window sees it empty and never saves)
 'price-watch-state':{private:'custom',writes:'none'},
 'price-watch-add':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'price-watch-remove':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'price-watch-settings':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'price-watch-check':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'price-watch-compare':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'price-watch-offer':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 // coupons.js (a private window may probe and try codes on its own page; nothing is saved from it)
 'coupons-state':{private:'custom',writes:'none'},
 'coupons-probe':{private:'session',writes:'none'},
 'coupons-try':{private:'session',writes:'none'},
 'coupons-settings':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'coupons-update':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 // account-tabs-ipc.js
 'close-site-group':{private:'read-only',writes:'none'},
 'account-menu':{private:'deny',refuse:false,writes:'none'},'account-add-to-tab':{private:'deny',refuse:false,writes:'none'},
 'account-detach':{private:'deny',refuse:false,writes:'none'},
 // accounts-ipc.js
 'accounts-list':{private:'custom',writes:'none'},
 'account-create':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'account-rename':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'account-recolor':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'account-clear':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'account-delete':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 // adblock-ipc.js
 'adblock-status':{private:'read-only',writes:'none'},
 'adblock-set-enabled':{private:'custom',writes:'none'},
 'adblock-set-cookies':{private:'deny',refuse:false,writes:'store'},
 'adblock-refresh':{private:'read-only',writes:'none'},
 'adblock-report':{private:'custom',writes:'none'},
 'adblock-site-off':{private:'custom',writes:'none'},
 'adblock-allowed-sites':{private:'custom',writes:'none'},
 'adblock-allowed-remove':{private:'custom',writes:'none'},
 // app-preferences-ipc.js
 'set-language':{private:'read-only',writes:'none'},
 'new-tab':{private:'read-only',writes:'none'},
 'profile-update':{private:'deny',refuse:false,writes:'store'},
 'system-info':{private:'read-only',writes:'none'},
 'system-default-apps':{private:'read-only',writes:'none'},
 'default-browser-state':{private:'read-only',writes:'none'},
 'performance-preference':{private:'custom',writes:'store'},
 'browser-settings-reset':{private:'deny',refuse:false,writes:'none'},
 'browser-preference':{private:'deny',refuse:false,writes:'store'},
 // apps-ipc.js
 'site-icon':{private:'read-only',writes:'none'},
 'add-app':{private:'deny',refuse:null,writes:'none'},
 'launch-app':{private:'read-only',writes:'none'},
 'remove-app':{private:'deny',refuse:false,writes:'store'},
 'site-icon-cached':{private:'deny',refuse:'',writes:'none'},
 // site-apps-ipc.js: installed sites belong to the normal profile and open on its shared session;
 // a private window neither sees the list nor installs, opens or removes one.
 'site-apps-list':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'site-apps-install-current':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'site-apps-install-url':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'site-apps-open':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'site-apps-uninstall':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 // autofill-ipc.js
 'autofill-save-response':{private:'custom',writes:'none'},
 'autofill-never-list':{private:'deny',refuse:[],writes:'none'},
 'autofill-never-remove':{private:'deny',refuse:false,writes:'store'},
 // backup-ipc.js
 'backup-export':{private:'deny',refuse:{status:'unavailable'},writes:'none'},
 'backup-import':{private:'deny',refuse:{status:'unavailable'},writes:'none'},
 // bookmark-ipc.js
 'bookmark-save':{private:'custom',writes:'store'},
 'bookmark-copy-links':{private:'read-only',writes:'none'},
 'bookmark-bulk':{private:'deny',refuse:{ok:false,changed:0},writes:'none'},
 'bookmark-undo':{private:'deny',refuse:false,writes:'none'},
 'bookmark-update':{private:'deny',refuse:false,writes:'none'},
 'bookmark-reorder-selected':{private:'deny',refuse:false,writes:'none'},
 'bookmark-folder-reorder':{private:'deny',refuse:false,writes:'none'},
 'bookmark-folder-delete-tree':{private:'deny',refuse:false,writes:'none'},
 'bookmark-folder-create':{private:'deny',refuse:false,writes:'store'},
 'bookmark-folder-rename':{private:'deny',refuse:false,writes:'none'},
 'bookmark-folder-delete':{private:'deny',refuse:false,writes:'none'},
 'bookmark-move':{private:'deny',refuse:false,writes:'none'},
 'bookmark-remove':{private:'deny',refuse:false,writes:'store'},
 'bookmark-export':{private:'deny',refuse:{status:'unavailable'},writes:'none'},
 'bookmark-import':{private:'deny',refuse:{status:'unavailable'},writes:'none'},
 // capture-ipc.js
 'capture-prefs':{private:'read-only',writes:'none'},
 'capture-prefs-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'capture-folder-open':{private:'read-only',writes:'none'},
 // The editor reads a saved capture and writes the edited copy: neither is for a private window (the handlers refuse too).
 'capture-edit-load':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'capture-edit-save':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'capture-edit-export':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 // The last 20 captures, a pinned capture and reading its text: all about files the normal profile saved.
 'capture-history':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'capture-pin':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'capture-ocr':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'capture-select-region':{private:'custom',writes:'none'},
 // Private capture uses only the current window's owned page and defaults to clipboard.
 // Explicit Save/Both may write a user-selected output, but no saved capture history.
 'capture-screenshot':{private:'custom',writes:'none'},
 // media-panel-ipc.js (page media panel): lists and saves the window's own page media through the
 // existing save path, clips a range, and hands the shell picture bytes for on-device QR decoding
 // and the screenshot editor. Nothing writes the profile; a private window acts on its own tab and
 // session only, and its downloads stay in the private session as a whole save's do.
 'media-panel-list':{private:'session',writes:'none'},
 'media-panel-save':{private:'session',writes:'none'},
 'media-panel-save-zip':{private:'session',writes:'none'},
 'media-panel-video-control':{private:'session',writes:'none'},
 'media-panel-clip':{private:'session',writes:'none'},
 'media-panel-clip-cancel':{private:'session',writes:'none'},
 'media-panel-clip-reveal':{private:'session',writes:'none'},
 'media-panel-clip-recover':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'media-panel-image-data':{private:'session',writes:'none'},
 'media-panel-screenshot-data':{private:'session',writes:'none'},
 'tab-preview':{private:'session',writes:'none'},
 'split-view':{private:'session',writes:'none'},
 'quick-peek-action':{private:'session',writes:'none'},
 'capture-record-start':{private:'deny',refuse:{ok:false},writes:'none'},
 'capture-record-cancel':{private:'deny',refuse:true,writes:'none'},
 'capture-record-save':{private:'deny',refuse:{ok:false},writes:'none'},
 // site-dark.js: a private window reads the shared site-dark settings, and changes none of them.
 'site-dark-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'site-dark-mode':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'site-dark-sites':{private:'read-only',writes:'none'},
 // browsing-data-ipc.js
 'privacy-summary':{private:'deny',refuse:{private:true,history:0,cookies:0,storagePath:''},writes:'none'},
 'clear-browsing-data':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'clear-on-exit-get':{private:'deny',refuse:{history:false,downloads:false,cookies:false,cache:false,permissions:false},writes:'none'},
 'clear-on-exit-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 // chrome-import-ipc.js
 'chrome-import-bookmarks':{private:'deny',refuse:{status:'private'},writes:'store'},
 'browser-import-sources':{private:'deny',refuse:[],writes:'none'},
 'browser-import-run':{private:'deny',refuse:{status:'private'},writes:'store'},
 // cookies-ipc.js
 'cookies-sites':{private:'deny',refuse:[],writes:'none'},
 'cookies-for-site':{private:'custom',writes:'none'},
 'cookie-remove':{private:'deny',refuse:false,writes:'none'},
 'cookies-remove-site':{private:'deny',refuse:false,writes:'none'},
 'clear-site-data':{private:'deny',refuse:false,writes:'none'},
 'clear-all-site-data':{private:'deny',refuse:false,writes:'none'},
 // download-ipc.js
 'download-source':{private:'custom',writes:'none'},
 'downloads-folder':{private:'read-only',writes:'none'},
 'download-preference':{private:'deny',refuse:false,writes:'store'},
 'download-control':{private:'custom',writes:'none'},
 'download-remove':{private:'deny',refuse:false,writes:'store'},
 'multi-download-remove':{private:'deny',refuse:false,writes:'store'},
 'downloads-clear':{private:'deny',refuse:false,writes:'store'},
 'download-icon':{private:'read-only',writes:'none'},
 'download-edit-image':{private:'deny',refuse:false,writes:'none'},
 'download-open-file':{private:'deny',refuse:false,writes:'none'},
 'download-drag':{private:'deny',refuse:false,writes:'none'},
 'download-open':{private:'deny',refuse:false,writes:'none'},
 'download-retry':{private:'deny',refuse:false,writes:'none'},
 'download-folder-choose':{private:'deny',refuse:false,writes:'store'},
 // history-permissions-ipc.js
 'history-retention-get':{private:'deny',refuse:'unlimited',writes:'none'},
  'history-retention-set':{private:'deny',refuse:false,writes:'store'},
  'history-remove-selected':{private:'deny',refuse:false,writes:'none'},
 'history-query':{private:'deny',refuse:[],writes:'none'},
 'history-remove':{private:'deny',refuse:false,writes:'none'},
 'history-forget':{private:'deny',refuse:false,writes:'none'},
 'private-site-cookies':{private:'session',writes:'none'},
 'private-suggest':{private:'read-only',writes:'none'},
 'site-permission-get':{private:'read-only',writes:'none'},
 'site-permission-set':{private:'deny',refuse:false,writes:'none'},
 'site-permissions-list':{private:'deny',refuse:[],writes:'none'},
 'site-permissions-reset':{private:'deny',refuse:false,writes:'none'},
 // main.js (page behavior: a private window saves no autoplay/copy choice, global or per site)
 'page-behavior-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 // home-data-ipc.js
 'prayer-timings':{private:'read-only',writes:'none'},
 'weather-data':{private:'read-only',writes:'none'},
 'weather-locate':{private:'read-only',writes:'none'},
 'weather-city-search':{private:'read-only',writes:'none'},
 'weather-city-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'league-data':{private:'read-only',writes:'none'},
 'league-standings':{private:'read-only',writes:'none'},
 'league-teams':{private:'read-only',writes:'none'},
 'league-search':{private:'read-only',writes:'none'},
 'league-crest':{private:'read-only',writes:'none'},
 // main.js
 'field-history-sites':{private:'deny',refuse:[],writes:'none'},
 'field-history-clear':{private:'deny',refuse:false,writes:'none'},
 'state':{private:'read-only',writes:'none'},
 'group-action':{private:'session',writes:'none'},
 'show-ui-context-menu':{private:'session',writes:'none'},
 'hint-view':{private:'session',writes:'none'},
 'side-peek':{private:'session',writes:'none'},
 'menu-surface':{private:'session',writes:'none'},
 // context-menus.js pickThemedMenu: the row picked in a themed page/address-bar menu (UI audit B3)
 'themed-menu-pick':{private:'session',writes:'none'},
 'floating-toggle':{private:'deny',refuse:false,writes:'store'},
 'floating-open':{private:'deny',refuse:false,writes:'store'},
 'floating-navigate':{private:'deny',refuse:false,writes:'none'},
 'floating-action':{private:'deny',refuse:false,writes:'store'},
 'floating-collapse':{private:'deny',refuse:false,writes:'none'},
 // page-tools-ipc.js
 'translate-page':{private:'session',writes:'none'},
 'translate-hint':{private:'session',writes:'none'},
 'translate-hint-download':{private:'session',writes:'none'},
 'translate-hint-cancel':{private:'session',writes:'none'},
 'translate-hint-never':{private:'deny',refuse:false,writes:'store'},
 'translate-settings':{private:'read-only',writes:'none'},
 'translate-settings-set':{private:'deny',refuse:false,writes:'store'},
 'translate-never-site-remove':{private:'deny',refuse:false,writes:'store'},
 'translate-packs-list':{private:'read-only',writes:'none'},
 'translate-packs-catalog':{private:'read-only',writes:'none'},
 'translate-packs-install':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'translate-packs-remove':{private:'deny',refuse:false,writes:'store'},
 'translate-packs-open-folder':{private:'read-only',writes:'none'},
 'reader-toggle':{private:'session',writes:'none'},
 'reader-prefs':{private:'read-only',writes:'none'},
 'reader-prefs-set':{private:'custom',writes:'store'},
 'reader-summarize':{private:'session',writes:'none'},
 'reader-summary-cancel':{private:'session',writes:'none'},
 'app-icon-refresh':{private:'deny',refuse:false,writes:'store'},
 'app-version':{private:'read-only',writes:'none'},
 // sessions-notes-ipc.js
 'sessions-list':{private:'deny',refuse:[],writes:'none'},
 'session-save':{private:'deny',refuse:false,writes:'none'},
 'session-update':{private:'deny',refuse:false,writes:'none'},
 'session-rename':{private:'custom',writes:'none'},
 'session-delete':{private:'custom',writes:'none'},
 'session-open':{private:'deny',refuse:false,writes:'none'},
 'note-get':{private:'custom',writes:'none'},
 'note-set':{private:'custom',writes:'none'},
 'notes-list':{private:'deny',refuse:[],writes:'none'},
 'note-delete':{private:'custom',writes:'none'},
 'notes-export':{private:'deny',refuse:{status:'unavailable'},writes:'none'},
 // Site appearance is scoped to its private window; import/export never run there.
 'site-style-state':{private:'custom',writes:'none'},
 'site-style-get':{private:'custom',writes:'none'},
 'site-style-list':{private:'custom',writes:'none'},
 'site-style-save':{private:'custom',writes:'store'},
 'site-style-enable':{private:'custom',writes:'store'},
 'site-style-delete':{private:'custom',writes:'store'},
 'site-style-delete-all':{private:'custom',writes:'store'},
 'site-style-pick':{private:'custom',writes:'none'},
 'site-style-pick-cancel':{private:'custom',writes:'none'},
 'site-style-export':{private:'deny',refuse:{status:'unavailable'},writes:'none'},
 'site-style-import':{private:'deny',refuse:{status:'unavailable'},writes:'store'},
 // The general text size lives with the site rules; a private window neither reads nor changes it.
 'site-text-scale-set':{private:'custom',writes:'store'},
 // theme-ipc.js: a normal window picks a local file; a private window cannot change shared appearance.
 'theme-import':{private:'deny',refuse:{status:'private'},writes:'none'},
 'theme-export':{private:'deny',refuse:{status:'private'},writes:'none'},
 // settings-ipc.js
 'ui-storage-recovery':{private:'deny',refuse:null,writes:'none'},
 'login-session-preference':{private:'deny',refuse:false,writes:'store'},
 'autofill-settings':{private:'custom',writes:'none'},
 'ui-preferences':{private:'read-only',writes:'none'},
 'ui-preferences-set':{private:'custom',writes:'store'},
 // main.js ipcMain.on (sendSync while a window closes): saves only that window's own profile, like ui-preferences-set
 'ui-preferences-flush':{private:'custom',writes:'store'},
 'shortcuts-set':{private:'deny',refuse:{ok:false,error:'shortcutPrivate'},writes:'none'},
 'shortcut-run':{private:'session',writes:'none'},
 // update-feed-ipc.js: the signed Internet feed is an app-wide action; a private window may read its state only.
 'update-feed-state':{private:'read-only',writes:'none'},
 'update-feed-check':{private:'deny',refuse:{ok:false,error:'private-window'},writes:'none'},
 'update-feed-download':{private:'deny',refuse:{ok:false,error:'private-window'},writes:'none'},
 'update-feed-cancel':{private:'deny',refuse:{ok:false,error:'private-window'},writes:'none'},
 'update-feed-install':{private:'deny',refuse:{ok:false,error:'private-window'},writes:'none'},
 // diagnostics-ipc.js: builds its bundle from an allowlist and writes only the file the user picks.
 'diagnostics-export':{private:'custom',writes:'none'},
 // network-diagnostics (diagnostics-ipc.js): a read-only check in the caller's own session; a private window
 // checks through its temporary session and writes nothing.
 'network-diagnostics':{private:'custom',writes:'none'},
 'feedback-email':{private:'custom',writes:'none'},
 // vault-ipc.js
 'vault-list':{private:'deny',refuse:[],writes:'none'},
 'vault-password-action':{private:'custom',writes:'none'},
 'vault-save':{private:'deny',refuse:false,writes:'store'},
 'vault-duplicates':{private:'deny',refuse:[],writes:'none'},
 'vault-remove-duplicates':{private:'custom',writes:'store'},
 'vault-remove':{private:'deny',refuse:false,writes:'store'},
 'vault-import-passwords':{private:'deny',refuse:{status:'private'},writes:'store'},
 // video-subtitles-ipc.js (keys and sign-in go in, never out; a private window changes nothing and gets no subtitles)
 'video-subtitles-settings':{private:'read-only',writes:'none'},
 'video-subtitles-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'video-subtitles-clear-cache':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 // video-skip-ipc.js
 'video-skip-settings':{private:'read-only',writes:'none'},
 'video-skip-set':{private:'deny',refuse:{ok:false,error:'private-or-invalid'},writes:'none'},
 'video-skip-current':{private:'session',writes:'none'},
 'video-skip-jump':{private:'session',writes:'none'},
 // dns-ipc.js (encrypted DNS): the state is readable from a private window; changing the saved setting is refused there.
 'dns-state':{private:'read-only',writes:'none'},
 'dns-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'store'},
 'dns-test':{private:'read-only',writes:'none'},
 // vpn-ipc.js
 'warp-status':{private:'session',writes:'none'},
 'warp-open-download':{private:'read-only',writes:'none'},
 'warp-open-client':{private:'read-only',writes:'none'},
 'warp-action':{private:'deny',refuse:{ok:false,error:'unsupported'},writes:'none'},
 'encrypted-status':{private:'read-only',writes:'none'},
 'encrypted-select':{private:'deny',refuse:false,writes:'none'},
 'encrypted-toggle':{private:'custom',writes:'none'},
 'browser-vpn-state':{private:'read-only',writes:'none'},
 'browser-vpn-reset':{private:'deny',refuse:{ok:false,error:'busy'},writes:'none'},
 'vpn-split-state':{private:'read-only',writes:'none'},
 'vpn-split-set':{private:'deny',refuse:{ok:false,error:'private'},writes:'none'},
 'kinan-vpn-free-config':{private:'read-only',writes:'none'},
 'kinan-vpn-state':{private:'deny',refuse:{supported:false,runtimeAvailable:false,profiles:[],protectionAvailable:false},writes:'none'},
 'kinan-vpn-import':{private:'deny',refuse:{ok:false,error:'unsupported'},writes:'none'},
 'kinan-vpn-action':{private:'deny',refuse:{ok:false,error:'unsupported'},writes:'none'},
 'kinan-vpn-remove':{private:'deny',refuse:{ok:false,error:'unsupported'},writes:'none'},
 'vpn-profiles':{private:'read-only',writes:'none'},
 'vpn-action':{private:'read-only',writes:'none'},
 'vpn-open-settings':{private:'read-only',writes:'none'},
 // wallpaper-folder-ipc.js
 'wallpaper-folder-state':{private:'read-only',writes:'none'},
 'wallpaper-folder-choose':{private:'custom',writes:'none'},
 'wallpaper-folder-clear':{private:'deny',refuse:false,writes:'store'},
 'wallpaper-folder-image':{private:'read-only',writes:'none'},
 // wallpaper-online-ipc.js
 'wallpaper-online-photo':{private:'custom',writes:'none'},
 // window-tabs-ipc.js
 'new-window':{private:'read-only',writes:'none'},
 'activate':{private:'session',writes:'none'},
 'next-tab':{private:'read-only',writes:'none'},
 'previous-tab':{private:'read-only',writes:'none'},
 'close-tab':{private:'read-only',writes:'none'},
 'restore-tab':{private:'read-only',writes:'none'},
 'update-group':{private:'read-only',writes:'none'},
 'reorder-tab':{private:'session',writes:'none'},
 'reload-tab':{private:'session',writes:'none'},
 'duplicate-tab':{private:'session',writes:'none'},
 'pin-tab':{private:'session',writes:'none'},
 'mute-tab':{private:'session',writes:'none'},
 'close-tabs':{private:'session',writes:'none'},
 'move-tab-window':{private:'custom',writes:'none'},
 'save-page':{private:'read-only',writes:'none'},
 'group-tab':{private:'session',writes:'none'},
 'group-tabs':{private:'session',writes:'none'},
 'navigate':{private:'read-only',writes:'none'},
 'home':{private:'session',writes:'none'},
 'back':{private:'session',writes:'none'},
 'forward':{private:'session',writes:'none'},
 'reload':{private:'session',writes:'none'},
 'stop-loading':{private:'session',writes:'none'},
 'private':{private:'read-only',writes:'none'},
 'ui-overlay':{private:'session',writes:'none'},
 'pass-click':{private:'session',writes:'none'},
 // window-tabs-ipc.js: open what the blocker refused on this tab's page, once (the address bar notice)
 'popup-allow-once':{private:'session',writes:'none'},
 'hark-toggle':{private:'read-only',writes:'none'},
 'hark-state':{private:'session',writes:'none'},
 'sidebar-layout':{private:'session',writes:'none'},
 'page-zoom':{private:'session',writes:'none'},
 'page-zoom-step':{private:'session',writes:'none'},
 'page-print':{private:'session',writes:'none'},
 'page-close-request':{private:'session',writes:'none'},
 'page-find':{private:'session',writes:'none'},
 'window-fullscreen':{private:'session',writes:'none'},'window-exit-fullscreen':{private:'session',writes:'none'},
 'window-minimize':{private:'session',writes:'none'},
 'window-toggle-maximize':{private:'session',writes:'none'},
 // snap-layouts-ipc.js (moves and sizes that window only)
 'window-snap-layouts':{private:'session',writes:'none'},
 'window-snap':{private:'session',writes:'none'},
 'window-close':{private:'session',writes:'none'},
 'bounds':{private:'session',writes:'none'}
});
// guardChannels(handle,{mode}) wraps main's channel registration. A channel missing from POLICY is refused in both modes.
//   'shadow'   calls the channel as before and only reports (warn) a private reply that differs from its policy
//   'enforce'  answers a private window for a 'deny' channel with the policy's reply, without calling the channel
function guardChannels(handle,{mode='shadow',warn=(...a)=>console.warn(...a)}={}){
 return(name,fn)=>{
  const policy=POLICY[name];
  // A channel with no policy is refused (its call rejects, its function never runs); scripts/channel-registry-qa.js
  // checks that every registered and every invoked channel has one.
  if(!policy){warn('channel-policy: no policy for '+name);return handle(name,()=>{throw Error('channel-policy: no policy for '+name)})}
  if(policy.private!=='deny')return handle(name,fn);
  return handle(name,(p,...args)=>{
   if(!p?.private)return fn(p,...args);
   if(mode==='enforce')return policy.refuse===undefined?undefined:structuredClone(policy.refuse);
   const reply=fn(p,...args);
   Promise.resolve(reply).then(value=>{if(JSON.stringify(value)!==JSON.stringify(policy.refuse))warn('channel-policy: '+name+' answered a private window differently from its policy')},()=>{});
   return reply;
  });
 };
}
// A window's channels answer its top frame only.
const fromTopFrame=event=>!!event?.senderFrame&&event.senderFrame===event.sender?.mainFrame;
module.exports={POLICY,guardChannels,fromTopFrame};
