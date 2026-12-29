# ui/settings: the source parts of ui/kinan-experience.js

`ui/kinan-experience.js` is **generated**. Do not edit it by hand: edit the part here, then run

    node scripts/build-settings.js        (or: npm run build:settings)

`npm run check` runs `node scripts/build-settings.js --check`, which fails when the generated file is not exactly the
parts joined in order (or when a part is not listed in `PARTS` in `scripts/build-settings.js`).

Why it is built this way (split plan, phase 2, option B, approved 2026-12-13): the whole file is one closure,
`window.KINAN_EXPERIENCE=function(h){ ... }`. Its helpers (`group`, `toggle`, `segmented`, `GROUP_META`, `drawVpn`, ...)
and about 107 `let` bindings are locals of that closure, shared between features, and about 100 listeners are registered
in a fixed order. Separate `<script>` files could not see those locals, so the code is not split at run time: the
parts are joined back, byte for byte, into the same single file that `ui/index.html` loads. Nothing about loading,
order or behaviour changed; only where the source is edited.

- Each `*.js` part is a run of whole statements of the closure, in their original order, and parses on its own
  (`node --check`). It is not a module: it uses the closure's locals.
- `_begin.txt` holds the file's first lines up to `window.KINAN_EXPERIENCE=function(h){`; `_end.txt` holds the closing
  `return{...}` (the object `kex` gets) and `};`. They are not JavaScript on their own, hence `.txt`.
- A feature that sat in several places of the original file has several parts (for example the colours code:
  `05-colours.js`, `26-colours-theme.js`, `30-colours-gradient.js`). Parts named `core-*` are the shared settings
  machinery (navigation, search, folding, hints, the page bodies, `openSettings`, `drawSettings`, `sync`, `refresh` and
  the shared event handlers).
- ESLint skips this folder (the generated file is linted instead), and so does the innerHTML exception list check.

| Part | What it holds |
|---|---|
| 01-core.js | state, navigation, settings search, folding, hints, dependent rows, `group` `toggle` `segmented` `GROUP_META` |
| 02-addons.js | add-on cards: sticky notes, price watch, site apps, PDF editor, video subtitles, site dark mode, text size |
| 03-core-select.js | list placement (`roomForSelect`) |
| 04-studio-looks.js | appearance and theme sections of the customisation studio |
| 05-colours.js | colours and the gradient picker (must stay as it is) |
| 06-wallpaper.js | wallpapers and the gallery |
| 07-fonts.js | local font picker |
| 08-home-cards.js | Home cards: search, day, weather, shortcuts, clubs, card look |
| 09-sidebar.js | sidebar, side panel and the floating browser settings |
| 10-core-bodies.js | autofill and performance page bodies |
| 11-dns-diagnostics.js | network diagnostics |
| 12-core-settings.js | page bodies, shortcuts, legal, `drawSettings` |
| 13-translation.js | translation page (`trPageHtml`, `trModelsHtml`, `drawTranslation`) |
| 14-vault.js | password vault (`drawVault`, hiding passwords) |
| 15-cookies-accounts.js | cookies, accounts, site permissions, privacy summary |
| 16-dns.js | `drawDns` |
| 17-core-system.js | updates and system information |
| 18-vpn.js | `drawKinanVpn` `drawBrowserVpn` `drawVpnSplit` `drawWarp` `paintVpnChip` `drawVpn` |
| 19-adblock.js | `drawAdBlock` |
| 20-addons-video.js | SponsorBlock / video add-on card |
| 21-vault-form.js | `vaultForm` |
| 22-core-open-settings.js | `openSettings` |
| 23-studio.js | customisation studio: `drawStudio` `openCustomize` |
| 24-main-menu.js | main menu: `openMenu` `action` |
| 25-wallpaper-folder.js | wallpaper folder rotation |
| 26-colours-theme.js | picked colour, custom gradient, theme packs |
| 27-core-sync.js | `appearance` `sidebar` `sync` `refresh` |
| 28-core-misc.js | sites to clear, default browser, import |
| 29-core-actions.js | `smallAction` and the shared key/click handlers |
| 30-colours-gradient.js | gradient picker handlers |
| 31-core-handlers.js | zoom wheel, folds and the shared change/input/submit handlers |
