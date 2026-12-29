# KINAN Browser

## Current source: 0.9.171

This source is 0.9.171 on `main` of `kinanbrowser/KINAN-3`. Version, open work, rules for contributors and agents, and the work log live in one file: [AGENTS.md](AGENTS.md).

Personal Windows browser built on castlabs Electron 45.5.0 (Chromium 156, with Widevine for protected video), with an Arabic interface mirrored in English (RTL/LTR).

**Start here:** [Arabic quick start](START-HERE.ar.md), [Windows build guide](docs/BUILD_LOCAL_WINDOWS_AR.md), [signed updates, diagnostics and safe mode](docs/UPDATES-AND-DIAGNOSTICS.ar.md), [security](docs/SECURITY.md), [project map](PROJECT.md), [rules and status](AGENTS.md).

The current source includes shared, theme-aware interface motion and the Dusk Sky theme, private-window and print-preview fixes, sliding field-history suggestions, downloaded-image editing, installer progress rendering, and improved high-resolution scanner previews. Physical scanner acceptance remains pending. See the [0.9.171 release notes](docs/RELEASE_NOTES-v0.9.171.ar.md) for changes and [AGENTS.md](AGENTS.md) for verification limits.

## Build on Windows

Extract the source into a short, separate folder and double-click **`BUILD.bat`** (Git is not needed for a ZIP). Requirements: Windows x64, **Node.js 24/npm**, Visual Studio Build Tools with **Desktop development with C++** (MSVC x86/x64 and the Windows SDK), the .NET Framework C# compiler, Microsoft Defender, and an internet connection for the pinned dependencies and the on-device translation component (about 54 MB).

`BUILD.bat` installs the lockfile versions with `npm ci`, runs the full QA suite, builds the NSIS installer and the portable EXE, scans both with Defender and writes the checksums:

- `dist/KINAN-Browser-Setup-v0.9.171-x64.exe`
- `dist/KINAN-Browser-Portable-v0.9.171-x64.exe`
- `dist/SHA256SUMS.txt`
- `docs/sbom.cdx.json` (CycloneDX runtime SBOM, a build record kept out of `dist` and out of git)

The build empties `dist` first. Workflows start by hand only; while they cannot run, publish as described in [signed updates](docs/UPDATES-AND-DIAGNOSTICS.ar.md).

```bat
git clone --branch main --single-branch https://github.com/kinanbrowser/KINAN-3.git
cd KINAN-3
BUILD.bat
```

`npm start` (or `PREVIEW.cmd`) runs the app from source; `npm run preview:web:build` builds the web preview of the interface (`npm run preview` is the same as `npm start`); `VERIFY_UI.cmd` runs the isolated UI checks.

## What it does

- Tabs that shrink like Chrome's and can be searched (Ctrl+Shift+A), tab groups, multi-select, split view, per-site accounts, private windows with a temporary session, bookmarks with import from other browsers, day-grouped history with a retention choice, downloads with a Chrome-style popover, and clear-on-exit.
- Protected video through Widevine (Netflix needs the castlabs EVS production signature, which the release workflow adds).
- Built-in services: ad blocking (Ghostery engine, uBlock scriptlets and lists), sponsor/intro skipping, pop-up blocking with "Allow once", tracking-parameter removal, HTTPS-first, download scanning, KINAN VPN / WARP / Windows VPN, screenshots and page recording, sticky notes, a price watcher that compares Saudi, UAE and global stores, Arabic subtitles for any video (the site's own captions translated on the device, SubDL/OpenSubtitles only when a video has none), and on-device Arabic ↔ English page translation (Bergamot engine, Firefox Translations models). Third-party extensions are not supported.
- "Say it and KINAN does it" command bar (Ctrl+E) for tabs, windows, settings and services, run locally.
- Home: search, shortcuts, the day card (clock, Gregorian/Hijri date, prayer times for the weather card city), weather, "My clubs" (ESPN public data), sticky notes and a wallpaper preview, with free card placement.
- Appearance: light, dark (three tones) or device brightness; 23 ready colours plus a custom one; light, dark and system appearance, "My themes" and data-only theme packs; picture and gradient wallpapers; Cairo, Rubik, Almarai, Tahoma or any installed font.
- Signed updates (Ed25519 manifest + SHA-256 installer), one-file JSON diagnostics, `--kinan-safe-mode`, and a first-run setup window.

## Verification

Run `npm run lint` for errors and warnings. `npm run check` runs the pinned ESLint error check before the Node QA suite. The Electron runtime checks (`npm run check:*`) run the real app on fixtures; a few fail in headless Linux environments for environment reasons; the open Windows checks are listed in AGENTS.md. Not proven yet: Netflix with the EVS signature, a real VPN tunnel, DPI/Jump List, Windows 10, and live store and streaming pages. Code signing is absent, so SmartScreen warnings are expected.

## Layout

- `electron/`: main process, controllers, services and `*-ipc.js` channel modules.
- `ui/`: classic scripts loaded in a fixed order, themes, KinanIcons and the Arabic/English dictionary (`ui/i18n.js`).
- `scripts/`: `qa.js` (full Node check), `*-runtime.js` (Electron fixture checks), build helpers.
- `windows/`: NSIS installer and native C# helpers. `assets/`: brand, fonts, wallpapers and the public update key.

KINAN is not affiliated with Brave, Google or Microsoft. Third-party components keep their licenses (Settings › Privacy, terms and licenses).
