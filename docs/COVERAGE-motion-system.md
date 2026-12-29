# تغطية نظام الحركة / Motion system coverage (COVERAGE)

Branch `hark/kinan-motion-system`, draft PR #15. One motion system: `ui/kinan-motion.css` (tokens, reduced motion, focus tint,
shared parts) + `ui/kinan-motion.js` (`KinanMotion`) + `ui/motion-curve.js`. Guard: `scripts/motion-system-qa.js` (§1–§9).
States: ✅ on the shared system · ◻️ exception (cannot load the shell's files, or nothing in it moves; reason given, held by
the guard) · ⚖️ owner decision (left as it is on purpose). **There is no «not covered» row.** Details per surface:
`docs/HANDOFF-motion-system.md` §4.

## 1. النوافذ / Windows
Every window reads the motion sheet or is a listed exception (motion-system-qa §8).

| Window | How it reads the motion system | State |
|---|---|---|
| Main window `ui/index.html` (every shell surface below) | links `kinan-motion.css`, loads `motion-curve.js` + `kinan-motion.js` | ✅ |
| Tip view `ui/hint-view.html` | links `kinan-motion.css` (the glide's length and curve come from the shell) | ✅ |
| Side peek `ui/side-peek.html` | links `kinan-motion.css` | ✅ |
| Assistant card (`ui/*-card.html`) | links `kinan-motion.css`; its hover keeps the card's own palette (§9 count) | ✅ |
| PDF editor `ui/pdf-editor/index.html` (`kinan-pdf://` origin) | links `kinan-motion.css`, loads both scripts (served by the origin's allow-list) | ✅ |
| Floating windows `electron/floating/floating-{bar,tabmenu,tools,downloads,history,bookmarks,adblock,screenshot,site,tabcard,video-skip}.html` | `floating-surface.css` imports `kinan-motion.css`; bar, tab menu, tools, downloads load the scripts; `floating-motion.css` (item 8, last sheet): open `km-pop-in` / close `km-win-out` (`floating:leave`), hover/press/chosen glide, press scale — motion only, guard §20 | ✅ |
| Autofill / password / field-history offers (data window) | `offer-window.js` inlines the sheet and runs the scripts | ✅ |
| Screen picker, «sharing your screen» bar, pinned capture (script-free data windows) | `shell-look.js` starts every sheet with the motion sheet; body takes high contrast / reduced motion (`lookBody`) | ✅ |
| Print preview `electron/print-preview.html` | hashed CSP, no file access: chevron and shimmer copy `--t-quick`/`--ease-settle`/`--t-loop` by value; the guard compares them | ◻️ |
| Floating status page `electron/floating/floating-page.html` | a status text page: no control, nothing moves | ◻️ |
| Network error page (inline document in the page view) | no shell files there; listed in the guard's ALLOW | ◻️ |
| Subtitles injected into third-party pages | the shell tokens do not exist in a website; listed in ALLOW | ◻️ |
| Reader view (article document) | page content only: no control that moves | ◻️ |

## 2. الأسطح / Surfaces (shell)
| Surface | Shared behaviour | State |
|---|---|---|
| Menus (main, bookmarks, context, submenus), address suggestions, command bar | gliding highlight; keys jump; results never scroll sideways | ✅ |
| Clipboard, downloads (popover, manager, floating), history, media panel | expanding row actions, confirm in place, inline confirm, `KinanMotion.progress`, remove + Undo | ✅ |
| Settings nav, Customize list, bookmarks folders, mode tiles, search engines, card styles, setup tiles/import/engines | AUTO highlight hosts; chosen = legal switch | ✅ |
| Settings / Customize cards, extensions page | tint rows (`.km-tint`), choice cards | ✅ |
| Segmented controls, theme switch, capture rows | gliding legal-switch pill | ✅ |
| Field focus (every text field) | field recolours its own 1px edge; no ring | ✅ |
| In-UI tips, tab hover card, floating bar tips | one tip manager (`KinanMotion.tips`): wait, warm, glide | ✅ |
| Vertical rail, tab flow, spatial canvas | `--ease-rail`, tokens; canvas chrome rules | ✅ |
| Page corners (websites, Home, Settings, Bookmarks) | one corner family on `--zen-r-in` | ✅ |
| PDF editor (menus, form-field list, folder list, segmented, save kind, progress), media clip editor | highlight, legal switch, `KinanMotion.progress`, shared tones | ✅ |
| Select lists (`<select>` in the main window) | open the shared list `ui/kinan-select.js` (popover shell, gliding highlight, chosen = legal switch) | ✅ |
| Local-font list, canvas context menu, screenshot shapes menu, media clip editor, quick bookmark box | shared popover shell (`design-v2.css` §5, `--r-lg` 16px) and open motion (`zen-sheet.css`) | ✅ |
| Screenshot editor | opens like a dialog: shade `kx-fade`, panel `kx-unfold` with fill `backwards` (a kept transform would move the rail's fixed shapes menu; motion-system-qa holds it) | ✅ |
| Autofill offers' unfold | `km-unfold` with `clip-path` (same as address suggestions) | ✅ — mask variant not taken (§4) |
| Tools launcher tiles | filled tiles: a pill under them cannot show; hover darkens with `--km-press` | ◻️ |
| Customize › toolbar icon tiles (`.kx-icon-tile`) | filled draggable tiles on the theme gradient; the name under a tile fades in with it (`--t-quick`, `--ease-settle`) at once rather than as a waiting tip, so it reads while dragging | ◻️ |

## 3. قرارات المالكة / Owner decisions (left unchanged)
- Canvas minimap.
- Selected colour swatch ring.
- Global button style (`s13.css`): gradient buttons, `.kx-row-button` / `.kx-action` accent hover edge, PDF rail tool toggles (`.k-ib[aria-pressed]`, `.kpdf-group.is-active`) and the PDF start page's accent tiles/cards.
- Tools-launcher loaded-icon glow.
- Sharp corner 5px vs 6px (websites/Home went 6 → 5 with `--zen-r-page`).
- Colour / background picker rings in Customize (gradient dots `.kx-grad-dot`, list thumbnails `.kx-thumb-dot`, wallpaper art
  `.kx-wall-art`) and the sticky-note swatch ring (`.kn-sw`).
- Screenshot editor colour ring (`#captureEditorRailColour`).
- Confirm dialog: its motion (`kx-unfold`, the other dialogs slide in with `kx-sheet-in`) and its 16px corner vs the dialogs' 20px.
- PDF start page: frame inside a frame.
- Clipboard panel: 12px corner and no open motion.

## 4. Autofill: mask-based unfold (queue item 6) — documented, not changed
`scripts/autofill-picker-runtime.js` clicks a row the instant the offer shows; during the 220ms unfold `clip-path` does not
take that click (a mask would, since masks do not change hit testing). A mask cannot give the identical look: the unfold's
leading edge is rounded by `clip-path: inset(… round var(--zen-r-in))`, which follows the corner setting live; a gradient
mask has a square edge, and an SVG mask cannot read `--zen-r-in`. The rule was «only if identical», so both the offers and
the address suggestions keep the clip. No person clicks within 220ms of the card appearing.

## 5. ألوان التمرير المحلية / Local hover tones (motion-system-qa §9)
A hover paints with the shared tones (`--km-hl`, `--km-press` and the theme tones they read) or nothing. These sheets keep
tones of their own, counted per sheet so a new one fails: danger tints of delete buttons (owner rule: red ink on a soft red
tint); Home and sticky notes over the wallpaper (`--home-ink`); the tab strip, tab tiles and caption buttons
(`tab-anatomy.css`, generated `floating-tabs.css`, `floating-bar.css`; window-theme-qa and tab-anatomy-qa own these);
controls on an accent fill (`--on-accent`); accent primary buttons (global button style, owner); tab group colours; snap
layout zones; the assistant card's own palette. The exact counts and reasons are in the guard.

## 6. التحقق / Verification
- Static: `node scripts/motion-system-qa.js` (inside `npm run check`).
- Runtime (Linux, Xvfb): the motion runtimes listed in the handoff §3, plus pdf-editor-home, pdf-rail-tools, media-clip*,
  capture-extras — each compared with the base (same failing scenarios).
- Captures ar-light / ar-dark / en-light of every row above: `coverage-sheet.png` (kept outside the repo with the capture harness; see the handoff §3).
- **Not verified:** Windows (DWM, Mica, real caption buttons, ClearType, Windows OCR/scanner); only Linux + Xvfb here.

## 7. الجرد الكامل / Full audit inventory (2026-12-22)
Three verification passes on this branch (pass 1 on `4173d530`, passes 2–3 on `21cf55c0`) × 4 configs (ar-light, ar-dark,
en-light, en-dark), Electron headless on Linux, compared surface by surface with the base `5fd52cb5` swept the same way.
Each surface is opened, measured (root found, corner, open animation, rings/outlines, console errors, primary buttons, delete
colour) and every visible `<select>` in it is opened with the mouse and closed with Escape. ✅ 4/4 = nothing new against the
base in all four configs; ⚪ = cannot be opened headless. 71 main-window surfaces + 11 site surfaces + PDF editor + floating bar
are measured; the floating panels are checked statically. «Left as on base» lists what the harness still flags, with the reason;
nothing there was introduced by this branch.

- Harness note: `site:coupons` sometimes finds no popover (pass 1 ar-dark, pass 2 ar-light/en-dark) because the price-watch
  check hides the coupons button a moment after it shows; the base does the same (2 of 3 reruns), so it is not counted.
- Found in this audit and fixed: the screenshot editor's new open motion kept `scale`/`translate` on the panel, which made it
  the containing block of the rail's fixed shapes menu and moved the menu off the rail (`21cf55c0`, guarded).

| Surface | Pass 1 | Pass 2 | Pass 3 | Left as on base (reason) |
|---|---|---|---|---|
| `bookmarks-folder-menu` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | DEL-not-red — a plain menu row (menus do not colour destructive rows), as on base; delete colour belongs to the global button style (owner) |
| `bookmarks-manager` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL bmSort. Left: no-open-anim — full page view (page corner family), not a popup; radius 10px — page corner --zen-r-in (full page view) |
| `btn:adblock` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `btn:addons` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `btn:bookmarksToolbar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL bmSort. Left: no-open-anim — full page view (page corner family), not a popup; radius 10px — page corner --zen-r-in (full page view) |
| `btn:clipboardButton` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | no-open-anim — owner decision: clipboard panel 12px, no motion |
| `btn:downloadsToolbar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `btn:historyToolbar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL historyRetention.  |
| `btn:mainmenu` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | DEL-not-red — a plain menu row (menus do not colour destructive rows), as on base; delete colour belongs to the global button style (owner) |
| `btn:mediaPanelToolbar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `btn:screenshotToolbar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `btn:tabSearchButton` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `capture-editor` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL captureEditorFormat; no-open-anim. Left: DEL-not-red — not a delete (background removal / remove tool); RING ring:captureEditorRailColour — owner decision: capture editor colour ring |
| `clip-editor` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** no-open-anim; radius 14px. Left: PRIM>1 — the two accent drag handles count as filled buttons; one real primary (Save clip); RING ring:mc-handle — a 1px ring drawn around each drag handle, as on base; not touched (owner rule on rings: flag for review) |
| `command-bar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:background` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | RING outline:kx-wall-art — owner decision: colour/background picker rings |
| `customize:bookmarkbar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:cards` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:colors` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | RING ring:kx-grad-dot — owner decision: colour/background picker rings |
| `customize:corners` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:home` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:homesearch` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:layout` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL data-kx-font-scale.  |
| `customize:list` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | RING ring:kx-thumb-dot — owner decision: colour/background picker rings |
| `customize:modes` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:motion` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:sidebar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:sidepanel` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:studio` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `customize:tabs` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `downloads-manager` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `fn:addSiteDialog` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `fn:bookmarksManager` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** PRIM>1 (New folder + Done); PRIMCLS>1 (New folder + Done); SEL Move to folder; SEL نقل إلى مجلد.  |
| `fn:downloadManager` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `fn:kinanConfirm` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `fn:leagueCustomizeOpen` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL data-kc-option.  |
| `fn:leagueDrawerOpen` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `fn:notesManager` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `fn:openAddonsLauncher` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `fn:openClipboardPanel` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | no-open-anim — owner decision: clipboard panel 12px, no motion |
| `fn:sessionsManager` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `history` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL historyRetention.  |
| `home-search-engine` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `more-menu` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:about` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:accessibility` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL data-kx-font-scale.  |
| `settings:appearance` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:autofill` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:backup` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:default` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:downloads` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:extensions` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:floating` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:language` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:legal` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:performance` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL data-kx-performance.  |
| `settings:printing` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:privacy` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:profile` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:reset` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:search` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:shortcuts` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:siteApps` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:siteStyles` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `settings:startup` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL data-kx-browser.  |
| `settings:stickyNotes` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | RING ring:kn-sw — owner decision: selected colour swatch ring |
| `settings:system` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `setup` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `site:bookmark` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL bmQuickFolder.  |
| `site:commandAlias` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `site:coupons` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `site:priceWatchToolbar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `site:readerSettings` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `site:secure` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `site:siteDark` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | **fixed vs base:** SEL General mode; SEL الوضع العام.  |
| `site:siteNote` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | DEL-not-red — disabled until a note exists; a regular button, as on base |
| `site:split` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | no-open-anim — a tab in the strip, not a popup |
| `site:translate` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `site:videoSkip` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `snap-layouts` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `tab-context` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `vpn` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | no-open-anim — a Settings page, not a popup |
| `win:floating-adblock` | ⚪ | ⚪ | ⚪ | unverifiable headless (the panel window is 1×1); static check: reads kinan-motion.css through floating-surface.css, CSS identical to base |
| `win:floating-bar` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |
| `win:floating-bookmarks` | ⚪ | ⚪ | ⚪ | unverifiable headless (the panel window is 1×1); static check: reads kinan-motion.css through floating-surface.css, CSS identical to base |
| `win:floating-downloads` | ⚪ | ⚪ | ⚪ | unverifiable headless (the panel window is 1×1); static check: reads kinan-motion.css through floating-surface.css, CSS identical to base |
| `win:floating-history` | ⚪ | ⚪ | ⚪ | unverifiable headless (the panel window is 1×1); static check: reads kinan-motion.css through floating-surface.css, CSS identical to base |
| `win:floating-screenshot` | ⚪ | ⚪ | ⚪ | unverifiable headless (the panel window is 1×1); static check: reads kinan-motion.css through floating-surface.css, CSS identical to base |
| `win:floating-site` | ⚪ | ⚪ | ⚪ | unverifiable headless (the panel window is 1×1); static check: reads kinan-motion.css through floating-surface.css, CSS identical to base |
| `win:floating-tabmenu` | ⚪ | ⚪ | ⚪ | unverifiable headless (the panel window is 1×1); static check: reads kinan-motion.css through floating-surface.css, CSS identical to base |
| `win:floating-tools` | ⚪ | ⚪ | ⚪ | unverifiable headless (the panel window is 1×1); static check: reads kinan-motion.css through floating-surface.css, CSS identical to base |
| `win:floating-video-skip` | ⚪ | ⚪ | ⚪ | unverifiable headless (the panel window is 1×1); static check: reads kinan-motion.css through floating-surface.css, CSS identical to base |
| `win:pdf-editor` | ✅ 4/4 | ✅ 4/4 | ✅ 4/4 | — |

**Not verified:** Windows (DWM, Mica, caption buttons, ClearType, 125/150% scaling); the floating panels live (headless gives
them a 1×1 window).

## 8. الخيار المختار تحت المؤشر + الشاشة الحقيقية / Chosen option under the pointer + real display (2026-12-22)
**المشكلة (المالكة 2026-12-22):** الخيار المختار كان يختفي حين يمرّ المؤشر عليه أو على خيار آخر — في التخصيص (فاتح / داكن /
النظام، محركات البحث، شكل البطاقات)، في الإعدادات، في الإعداد الأول، وفي فلاتر الحافظة.
**Problem (owner 2026-12-22):** the chosen option lost its look while the pointer was on it or on another option — Customize
(Light / Dark / Device, search engines, card style), Settings, first run, the clipboard filters.

Fix (`kinan-motion.css` §15, one rule for every one-of-several group):
- The chosen option keeps the legal-switch look (surface fill, accent ink, 600, soft lift) unchanged under hover and press, in
  every choice family (choice cards, `.kx-seg`, `.kx-choices`, legal switch, PDF segments, clipboard filters, setup's lists).
- Choice cards (`data-km-hl-choice` hosts, 4th field of `AUTO` in `kinan-motion.js`) rest on the quiet track fill
  `--km-choice-rest` with no frame; the gliding pill shows through a pointed card.
- Dark / midnight / private: `--km-on-bg` is `surface-3` mixed 14% toward the text, a clear step above the hover tone
  (plain `surface-3` had the same lightness as a pointed option).
- The theme-system rule that deepened a chosen `[data-kx-custom]` / `[data-kx-theme]` under the pointer is gone; Settings' nav
  keeps its own selected-hover.
- Customize patches its window in place (`morphChildren`): the `.km-hl` pill is no longer counted as a row (it shifted every
  row onto its neighbour's node), and `KinanMotion.adopt(root)` marks the highlight hosts again after each patch (lists lost
  their glide and choice cards their kept chosen look after the first pick or page change). The Customize nav host is now
  `.kx-studio-nav .kx-custom-card`. `ui/settings/23-studio.js` and the generated `ui/kinan-experience.js` carry the same change.
- Setup's segmented strips and the legal switch use the shared `--km-on-*` tokens; the clipboard filters rest on the quiet fill
  and answer the pointer with `--hover-bg`.

Guards: `scripts/motion-system-qa.js` §15 (static) and `npm run check:choice-hover` (`scripts/choice-hover-runtime.js`: every
group, light and dark, pointer on the chosen option and on another, before and after a pick, by pixels).
`kinan-experience-qa.js` now expects the patch call followed by `KinanMotion.adopt`.

Verification (Linux, Xvfb real display, not headless):
- Full QA against the base `e21846ae`: `qa.js` 13 failing / 367, extra `*-qa` 6 / 24, eslint 3 errors 2 warnings — the same
  scripts and messages as the base, nothing new. `check:choice-hover`, `check:select-menu`, `build-settings --check` pass.
- Captures before / after, ar-light and ar-dark, 55 groups × rest / pointer on the chosen one / pointer on another.
- The 10 floating panels on a real display (downloads, history, bookmarks, ad blocker, tools, tab list, site, capture, video
  skip, tab card), branch light + dark against the base: same corners (16px; tab card 12px), no focus ring (keyboard focus is
  the inset tint; the tab list is walked with arrows since Tab closes it by design), the tools and tab-list highlight pill and
  the site panel's chosen segments identical to the base, no `<select>` in any panel. Nothing changed by this branch.
- The private window (opened as the app does: `kinan.private()` → `kinan:private` → `createWindow(true)`; also the menu row,
  the toolbar button, `--kinan-private-window`): opens, main menu pops with `kx-pop-in` at 16px, no focus ring; its only
  difference from the base is the intended `--km-on-bg` step above.

Owner questions (not changed):
- The floating panels stay light when the app theme is midnight (same on the base) — intended?
- ~~The floating panels show no open animation inside their page~~ — answered 2026-12-23 (item 8): they grow in and leave
  with the shared motion, nothing else changed.

**Not verified:** Windows (DWM, Mica, ClearType, 125/150% scaling); the en captures of this change (ar only); a choice group
inside the private window's Settings by pointer (token checked only).

## 9. دفعة التوحيد / Unify batch (2026-12-23, docs/HANDOFF-unify-motion.md)
| البند / Item | الحالة / Status | sha |
|---|---|---|
| 1 أزرار الصفوف الصغيرة / Small row actions + `.k-ib` tones | DONE | 4f4f3c96 |
| 2 الماسح والطباعة / Scanner + print: the editor's origin now serves `ui/kinan-select.js` (it 404ed, so the scanner's lists were the OS list), editor dialogs `km-fade`/`km-dialog-in`, chosen scanned page = pages-rail mark, delete icons red tint, print sidebar takes KINAN's theme (`shellLook` → `applyLook`) | DONE | 2b33498e |
| 5 بطاقات الاختيار / Choice cards (فاتح/داكن/الجهاز, شكل البطاقات, engines, setup tiles): chosen = `--km-pick-bg` accent tint + `--km-pick-line` own edge + accent label; pointed = neutral hover tone | DONE | 2fda9659 |
| 4 «لصق صورة» يفتح مستنداً جديداً / Paste a picture opens a new document | runtime check added; the bug was not reproduced on Linux | fb81b3da |
| 6 «ذهب الأصيل» / Asil Gold = Afternoon Gold's original values (id `asilGold`) | DONE | e6971b9b |
| 3 بقية الأسطح / Remaining surfaces — sweep chunks: (1) destructive text buttons → kinan-motion.css §16 (red tint pointed, `--danger-fill` pressed; row deletes too); (2) Home search buttons `--km-hl`/`--km-press`, suggestions = shared pill; (3) record bar, bookmarks grid, suggestion remove, dialog buttons, card danger (HC) on the shared tones + menus keep the checked/current row under the pointer (was lost); (4) Customize colour tools; (5) one press (`--km-press`, §17) for 30 controls that had none | DONE (floating panels excluded: owner question) | 6650a119, 12597315, 8a9a19d6, a769b561, a6b7f19c |
| 8 المتصفح العائم: الحركة فقط / Floating browser motion only — `floating-motion.css` last in 11 windows: open `km-pop-in`, close `km-win-out` before the window closes (`floating:leave`), hover/press/chosen glide on the glass tones, press scale; highlight pill measured right mid-open (`kinan-motion.js`); resting shots ar light + midnight identical to 56629a12 (10 cards, bar + tab row, private window); guard §20 | DONE | ad165d57 |

Left after the sweep (2026-12-23; each still counted with its reason in motion-system-qa §9, allowances lowered: experience-v2 17→11, pdf-editor 6→4, home-brave 5→1, zen-sheet 7→6, design-settings 2→1, settings-cards 2→1, browser-management/editor-props/update-dialog/dialogs-v3 1→0; kinan-motion 3→4 for the kept menu row): the floating windows' tones and surfaces (item 8 added their motion only; glass, no theme, 2026-11-26); the tab strip in `ui/tab-anatomy.css` (mirrored into the generated `floating-tabs.css`, so it moves with the floating decision; tab-anatomy-qa / window-theme-qa own it); the toolbar's plain 8% hover (owner sami 2026-12-04); Home over the wallpaper (`--home-ink`, `--hb-chip`); caption buttons; accent / primary / quiet buttons (global button style, owner); tab group colours; snap zones; the assistant card palette; sticky notes on paper; PDF document field spots; `ui/kinan-icons.css` (icon ink only, no fills). Not done: a rule-by-rule press audit beyond the 30 controls of §17.

QA after the sweep (tip a6b7f19c, same runner `/tmp/h/qarun.py` on both trees): branch = base 78ad0cb7 exactly — qa.js scripts 7 failing of 165 (i18n-dead, login-session, pdf-editor-no-poppler, pdf-editor-text, safe-crypto, ui-audit, video-media), other `*-qa.js` 9 of 219 (download, form-data, installer-page-runtime, installer-runtime, ipc-surface, preload-inventory, settings-completeness, tab-anatomy, translation-package); eslint 3 errors 2 warnings = base. After the sweep also: check:choice-hover PASS, check:select-menu PASS, popup-motion PASS, pdf-editor-home 10/10, motion-system-qa PASS (§18 danger, §19 press); safe-crypto / login-session fail the same way on both trees (Electron spawned with ELECTRON_RUN_AS_NODE rejects its flags — environment). Earlier runtime: print-open 42/42, choice-hover PASS, theme-studio PASS, pdf-editor-home 10/10 (base 8/9), pdf-editor-features «pro 9» PASS. Linux/Xvfb only; Windows not verified.

QA after item 8 (tip ad165d57, same runner on both trees, base 78ad0cb7): qa.js 5/165 and other `*-qa.js` 9/219, the same names and messages on both (i18n-dead, login-session, safe-crypto, ui-audit, video-media; download, form-data, installer-page-runtime, installer-runtime, ipc-surface, preload-inventory, settings-completeness, tab-anatomy, translation-package; the two pdf-editor ones passed on both this time); eslint 3 errors 2 warnings = base; motion-system-qa PASS (§20); popup-motion, select-menu, choice-hover, floating corners/integration/browser/launch/reliability/links runtime PASS; floating tools/menu/tabs/audit/navigation runtime fail the same on base (sandbox profile save).
