# Bundled domain lists

This snapshot supplies network filtering before the first online update.
KINAN retains the existing hosts-based engine and its enable/disable preference.

- StevenBlack/hosts: https://github.com/StevenBlack/hosts — MIT license; individual sources and attributions: https://github.com/StevenBlack/hosts#sources-of-hosts-data-unified-in-this-variant
- HaGeZi Multi: https://github.com/hagezi/dns-blocklists — GPL-3.0 license; https://github.com/hagezi/dns-blocklists/blob/main/LICENSE

Update with `node scripts/update-bundled-adblock.js`. Only unconditional domain
rules are included; URL-path or conditional filters are not broadened into
whole-domain blocks. The list does not include browser history or user data.
The updater now writes `hosts-provenance.json` alongside a successfully refreshed
`hosts.txt`, with each input URL, its content hash and unique domain count, and
the resulting file hash. The input hashes are for the exact UTF-8 text given
to the parser (a leading byte-order mark is removed). A hash documents the
generation; it is not an upstream signature or a substitute for pinning input
snapshots. A bundle without the manifest is an older snapshot without these
records; do not infer the original rule forms from that flattened file.

The V4 manifest records the unique union including fallback domains and
the number covered by a retained ancestor. It also records resolved URLs
and SHA-256 hashes for refreshed filters and licenses. Only unconditional hosts are
reduced. The runtime checks whole labels up to the root. The generator
reloads the result and verifies coverage of every original domain.
Filter exceptions, redirects and page allowances are handled separately.

# Filter lists and scriptlets (ABP / uBlock syntax)

Compiled by `electron/adblock/adblock-engine.js` (@ghostery/adblocker 2.20.1).

- EasyList (`easylist.txt`): https://easylist.to — GPL-3.0 or CC BY-SA 3.0.
- EasyPrivacy (`easyprivacy.txt`), EasyList Cookie (`easylist-cookie.txt`) and the
  uBlock Origin lists (`ubo-*.txt`): uBlock Origin's uAssets
  (https://github.com/uBlockOrigin/uAssets, GPL-3.0) and EasyList, refreshed from
  Ghostery's preprocessed mirror (https://github.com/ghostery/adblocker,
  `packages/adblocker/assets`), which URL-encodes scriptlet
  arguments as this engine requires. Online updates use the same mirror:
  `https://cdn.ghostery.com/adblocker/resources/<list>/<revision>/list.txt`.
- Liste AR (`liste-ar.txt`): https://github.com/easylist/listear — CC BY-SA 3.0.
- Scriptlet and redirect library (`ubo-resources.json`): uBlock Origin
  (GPL-3.0), from the Ghostery tag v2.20.1. It is bundled only and never
  downloaded at run time: online lists can reference these scriptlets but
  cannot supply code.

Cookie-banner lists (`easylist-cookie.txt`, `ubo-annoyances-cookies.txt`) are
compiled only when the user enables that option in Settings.
