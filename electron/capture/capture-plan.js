'use strict';
// What a screenshot does after it exists: copy it to the clipboard, save it to disk, or both. Kept out of
// capture-ipc.js so the decision can be tested with Node alone (scripts/capture-clipboard-qa.js), and so the one
// place that decides never has to know how a picture was taken.
//
// The two clipboard limits are KINAN's own safety line, not a Chromium constant we measured:
//  - 16384 px on either side: the largest texture side Chromium copies as one bitmap; beyond it the OS clipboard
//    copy is silently refused or comes back empty on some drivers.
//  - 40 MP in total: a Windows clipboard bitmap of 40 MP is ~160 MB of raw pixels, and converting it stalls every
//    KINAN window while it happens. A bigger capture is saved and the corner card says why.
//
const AFTER = Object.freeze(['copy', 'save', 'both']);
const DEFAULT_AFTER = 'both';
const CLIPBOARD_MAX_SIDE = 16384;
const CLIPBOARD_MAX_PIXELS = 40000000;
// A store written by an older KINAN has no captureAfter at all: it reads as 'both' and is saved on the next change.
function normalizeAfter(value) {
  return AFTER.includes(value) ? value : DEFAULT_AFTER;
}
function clipboardTooLarge(width, height) {
  const w = Number(width) || 0, h = Number(height) || 0;
  if (w < 1 || h < 1) return true; // an empty picture cannot be copied
  return w > CLIPBOARD_MAX_SIDE || h > CLIPBOARD_MAX_SIDE || w * h > CLIPBOARD_MAX_PIXELS;
}
// planCapture({after, parts, width, height, privateWindow, saveRequested})
//  parts: how many files one capture became (a page taller than 16000 px is written as several).
//  privateWindow: a private window writes nothing to disk unless the person asked for this capture by name
//   (saveRequested), and never loses a picture that could be copied instead.
//  saveOnCopyFailure: when 'copy' was the whole point and the clipboard write fails, the caller saves instead.
function planCapture({ after, parts = 1, width = 0, height = 0, privateWindow = false, saveRequested = false } = {}) {
  const mode = normalizeAfter(after);
  const count = Math.max(1, Math.floor(Number(parts) || 1));
  let copy = true, save = mode !== 'copy', copyReason = '';
  if (count > 1) { copy = false; copyReason = 'split'; save = true; }
  else if (clipboardTooLarge(width, height)) { copy = false; copyReason = 'too-large'; save = true; }
  else if (mode === 'save') { copy = false; copyReason = 'save-mode'; }
  if (privateWindow) {
    save = !!saveRequested;
    // A private window asked to save only: copying is the one way to keep the picture, so it is copied.
    if (!save && !copy && copyReason === 'save-mode') { copy = true; copyReason = 'private'; }
  }
  return { after: mode, copy, save, copyReason, lost: !copy && !save, saveOnCopyFailure: copy };
}
// A PDF is never copied to the clipboard as a picture (a clipboard image cannot hold a document).
function planPdf({ after, privateWindow = false, saveRequested = false } = {}) {
  const save = !privateWindow || !!saveRequested;
  return { after: normalizeAfter(after), copy: false, save, copyReason: 'pdf', lost: !save };
}
module.exports = { AFTER, DEFAULT_AFTER, CLIPBOARD_MAX_SIDE, CLIPBOARD_MAX_PIXELS, normalizeAfter, clipboardTooLarge, planCapture, planPdf };
