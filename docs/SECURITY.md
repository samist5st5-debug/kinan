# KINAN Browser — Security status (0.9.171)

KINAN is a personal, experimental Electron browser. It has not had an independent security audit. Do not treat it as a certified VPN, an audited password manager or a replacement for a fully audited primary browser.

## Engine and build

- castlabs Electron 45.5.0+wvcus (Chromium 156, Widevine for protected video), dependencies pinned in `package-lock.json`. `npm run check:deps` fails on any high or critical runtime advisory; every `npm run dist` writes a CycloneDX SBOM (`docs/sbom.cdx.json`, not committed) and `dist/SHA256SUMS.txt`.
- Electron fuses (`package.json` → `electronFuses`): RunAsNode, `NODE_OPTIONS` and `--inspect` are off; cookie encryption, embedded ASAR integrity and only-load-from-ASAR are on.
- No code-signing certificate: Windows SmartScreen warnings are expected. Builds are scanned with Microsoft Defender when it is available.

## Updates

- One update path: a signed HTTPS feed (`kinanbrowser/kinan-updates` releases). `latest.json` carries a detached Ed25519 signature checked against `assets/update-public-key.pem` (packed inside the ASAR) before it is parsed; the installer must match the manifest's SHA-256 and size. Downloads are HTTPS only, follow at most five redirects and are written to a private temp file. The private signing key never enters the repository. Details: `docs/UPDATES-AND-DIAGNOSTICS.ar.md`.

## Pages and the browser shell

- Websites run in sandboxed `WebContentsView`s with `contextIsolation` and no Node integration. The KINAN interface talks to the main process only through `preload.js`; every window channel has a policy in `electron/channel-policy.js` (private windows: deny, custom, session or read-only), and an unknown channel is refused.
- HTTPS-first and certificate warnings are on by default (`electron/security-pages.js`): "Continue" is a one-time token. A certificate exception holds only for the session that saw the failure, for that host, certificate fingerprint and kind of error; with no certificate on record the page offers no continue link. Blocked pop-ups (`$popup` rules, script-driven and late pop-ups) show an "Allow once / always" notice.
- Known tracking parameters (`utm_*`, `fbclid`, `gclid`…) are removed from page addresses, and the `ping` attribute is removed from links, unless turned off.
- External app links follow Google Chrome (`electron/external-links.js`): any scheme that a program on the computer registered gets the "Open <app>?" question naming the site (top frame of the visible tab or a frame just clicked; one question per tab; 30 s quiet after Cancel; "Always allow" per site and scheme, used only after a click, never in private windows). A scheme with no registered program opens nothing, silently. Hard block list, never asked: Chrome's blocked schemes (afp, data, disk, disks, file, hcp, ie.http, javascript, ms-help, nntp, res, shell, vbscript, view-source, vnd.ms.radio), the `DANGEROUS` set (search-ms, search, mk, its, mhtml, jar, wsh, vbs...), every `ms-*` except ms-word/ms-excel/ms-powerpoint, Office remote-document and Steam run/install commands, addresses over 2048 characters or with control characters.
- There is no third-party extension support: no install channel, no extension manager. Ad blocking, video skip, the VPN, price watch, sticky notes and subtitles are built-in services.

## Hardening added on 2026-11-26

- Downloaded filter lists are not signed (their publishers sign nothing). Their reach is limited (`sanitizeList` in `electron/adblock/adblock-engine.js`): no list-supplied CSS block or `:style()` that can load an address, and scriptlets that need trust only from uBlock's own lists.
- Window channels answer the window's top frame only.
- `msp`, `appref-ms`, `chm`, `diagcab` and `xll` ask before opening.
- GitHub Actions are pinned to commits and `castlabs-evs` to a version; the update signing key is on disk only inside the two steps that read it.
- `npm run check:deps` also checks the shipped Electron/Chromium: it fails on an unsupported major or a high/critical advisory and reports a newer patch. On 2026-12-04 (owner-approved upgrade): Electron 45.5.0+wvcus (Chromium 156.0.8078.109); the audit warns that upstream 45.6.1 (156.0.8078.129) is newer.
- Installer path: the file name is fixed by pattern, its SHA-256 is checked again before every run, and installer commands are quoted. Remaining: a program already running as the user could swap the file while the UAC prompt of a per-machine update is open.

## Data on the device

- The profile (`kinan-data.json`) is written atomically with a validated `.bak`; an unreadable profile stops KINAN instead of overwriting it. `--kinan-safe-mode` opens it read-only.
- Passwords, autofill data and field memory are kept in a vault encrypted with the operating system (`safeStorage`); when the OS cannot encrypt, the vault reports it instead of pretending (`vaultProtection`). Passwords are offered for saving only after a successful sign-in.
- Subtitle-site keys and the OpenSubtitles password are encrypted the same way, used only in the main process and never sent to the interface or a page.
- Bookmarks, history and settings are plain JSON in the profile; do not store secrets in them.
- A private window writes nothing permanent: no history, no passwords, no field memory, no statistics, and its network session is discarded on close.

## Downloads

- Files get the Mark of the Web like Chrome (ZoneId=3 with the page and file addresses; none of the addresses in a private window; the fast engine writes it on its temp file before the final rename), so SmartScreen checks the file when it is first run. While Defender's real-time protection is on, KINAN adds no scan of its own (Defender scans on write and on run, as with Chrome); when it is off or unknown, Defender's command-line scan runs in the background after the download already shows completed (`download-safety.js`, on by default). A second download from the same page asks first; held downloads are kept as `*.kinan-hold` until answered. Defender, not KINAN, decides whether content is malicious.

## Network services KINAN itself contacts

Listed with what they receive in the in-app privacy policy (Settings › Privacy, terms and licenses): the chosen search engine, AlAdhan (prayer times for the weather card city), GeoJS and Open-Meteo/MET Norway (weather), ESPN (My clubs), the supported stores (price compare searches), SubDL/OpenSubtitles (subtitles, only for videos without captions), Google Translate (third languages only), ad-block list sources, site icon services, Cloudflare (when the VPN is used) and GitHub (updates). There is no KINAN server and no analytics.

## VPN

- KINAN VPN (in-browser), Cloudflare WARP and Windows VPN profiles are optional and start only on a user action. The in-browser tunnel fails closed: a dead tunnel keeps pages blocked until it recovers or is turned off. A Windows VPN profile changes system networking, not only KINAN. DNS/IPv6 leaks and a real tunnel have not been independently verified.

## Reporting

Send problems to the feedback address in Settings › System. Never disable the antivirus or allow-list an unreviewed build.
