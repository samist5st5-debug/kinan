# KINAN partial audit follow-up

Workstream: `hark/audit-partials-170`; implementation base: `6e38ccd`; ordinary-quit checkpoint: `7477cd4`.
Do not confuse code/source checks below with native Windows acceptance or the separate 31-item report.

| ID | Code and evidence | Still open |
|---|---|---|
| A-1.7 | Floating browser now uses the same credential-stripping visit writer as the main browser. `node scripts/floating-history-privacy-qa.js`. | Existing on-disk data/migration and broader at-rest policy were not changed. |
| A-2.11 | Skip redundant inline-width writes and geometry reports in both rail glides. `node scripts/vtabs-morph-bounds-qa.js`. | Windows frame times, hover and zoom behavior. |
| A-4.10 | Respect cancellation after the last staged model file is validated; prior installation survives. `node scripts/summarize-qa.js`. | Runtime remains disabled; no model downloaded or activated. |
| A-5.2 | Normal source fixture rechecked: path- and resource-scoped rules are not broadened into domain blocks. | Bundled flattened V3 input lacks reversible source provenance; no regeneration or unapproved fetching. |
| A-5.4 | Existing VPN split and lazy background reload suites passed. | Live Windows network and performance acceptance; no tunnel was started. |
| A-6.5 | Bound PNG/JPEG bytes and validated dimensions at the image-to-PDF entry point. `node scripts/capture-pdf-qa.js`. | Native clipboard decoders, SVG, AVIF and Windows image cases. |
| A-7.6 | The component catalog matched all five packager resource groups in a read-only source check. | Inspect actual Windows staged and packaged bytes; signing was not performed. |
| A-7.14 | Summary staging and allowlist verified. VPN stages all nine allowlisted files and rolls back after a failed promotion. `node scripts/build-vpn-inputs-qa.js`. | Native Windows producer/package acceptance; no installer or live tunnel was run. |
| A-8.1 | Watch past a blank load until a real non-private page loads and clean up hooks on finish. `node scripts/startup-timing-qa.js`. | Cold/warm Windows measurement; no claim of faster startup. |
| A-8.5 | Ordinary quit waits for independent pending writers despite a peer failure. `node scripts/quit-flush-isolation-qa.js`. | Real Windows shutdown/download resume and product choice of a hard deadline before the checkpoint. |
| B-و9 | Load the optional league cache off the main thread, with bounded reads and backup fallback. `node scripts/my-clubs-service-qa.js`. Native drag and durable crash logging unchanged. | Native drag/Windows shutdown and remaining synchronous paths. |

Run only the focused commands needed for the item being reviewed before manual Windows acceptance. Do not merge into main, change release/signing workflows, activate models, or run a live VPN as part of source-only QA.

## Linux source gate

Verified on 16 December 2026: `npm run check` exited 0 on Linux for source at `3e6f800eafe912ba6c2ba47ca271fd1a9cdac34f` with an isolated writable temporary HOME/XDG cache. The separate focused quit, startup, clubs, floating history and VPN build-input fixtures also passed. No Windows-native tests, installer signing, or live VPN/DNS changes were performed. Follow the [Windows checklist on the companion audit branch](https://github.com/kinanbrowser/KINAN-3/blob/8868da2a13a76c182164ffa995a6bbbfed9f6062/docs/audit-windows-checklist.ar.md), and record acceptance per audit ID.
