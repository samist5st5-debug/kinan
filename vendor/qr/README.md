# QR decoding library

`jsQR.js` is jsQR 1.4.0 (https://github.com/cozmo/jsQR), the single-file browser build
(`dist/jsQR.js` from the npm package `jsqr@1.4.0`), vendored unchanged for the page media
panel's QR decoding. It runs entirely on the device: the shell loads it on first use
(`ui/media-panel.js`) and decodes the picture's pixels locally; nothing is sent anywhere.

- License: Apache-2.0 (see `LICENSE` in this folder, copied from the package).
- SHA-256 of `jsQR.js` as vendored: `bc40c8a15196236b2314db0856f72ca0b49980cd5413b8c852a7349f5fee0859`
- Size: 256,885 bytes. No build step: replace the file and update this note to upgrade.

KINAN had no QR decoder before this (nothing in `vendor/`, no dependency in `package.json`),
and Chromium's `BarcodeDetector` is not reliably available, so this small decoder was added
instead of a new npm dependency.
