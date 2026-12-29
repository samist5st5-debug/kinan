'use strict';
// WebP for a saved screenshot. This Electron build's nativeImage offers toPNG and toJPEG but no toWebP (checked on
// 45.2.1+wvcus: `typeof image.toWebP` is undefined), so the picture is drawn into a canvas in one hidden local window
// and encoded there by Chromium's own WebP encoder. Nothing leaves the machine: the page is a data URL, it has no
// script file, it cannot navigate and it cannot open a window; it exists only for the length of one encode and is
// destroyed afterwards. One encode at a time, so at most one hidden window exists.
// A picture too large to hand to that page in one string (MAX_INPUT_BYTES) answers null, and the caller saves PNG.
const MAX_INPUT_BYTES = 24 * 1024 * 1024;
const PAGE = 'data:text/html,<!doctype html><meta charset="utf-8">';
const MAX_SIDE = 16384;
const MAX_PIXELS = 64000000; // same pixel ceiling as a stitched screenshot
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;
const ENCODE_TIMEOUT_MS = 15000;
function validSize(size) {
  const { width, height } = size || {};
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0
    && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_PIXELS;
}
function createWebpEncoder({ BrowserWindow, timeoutMs = ENCODE_TIMEOUT_MS }) {
  let queue = Promise.resolve();
  async function once(image, quality) {
    let win, timer, expired = false;
    try {
      if (!image || typeof image.toPNG !== 'function' || !validSize(image.getSize?.())) return null;
      const png = image.toPNG();
      if (!Buffer.isBuffer(png) || !png.length || png.length > MAX_INPUT_BYTES) return null;
      const normalizedQuality = Number.isFinite(quality) ? Math.max(0, Math.min(100, quality)) / 100 : 0.9;
      win = new BrowserWindow({ show: false, width: 1, height: 1, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', event => event.preventDefault());
      const deadline = new Promise(resolve => {
        timer = setTimeout(() => { expired = true; resolve(null); }, timeoutMs);
      });
      const encodeInWindow = async () => {
        await win.loadURL(PAGE);
        // A late load must not start JavaScript in the window already retired by the deadline.
        if (expired) return null;
        const script = 'new Promise(function(resolve,reject){' +
          'var dataUrl=' + JSON.stringify('data:image/png;base64,' + png.toString('base64')) + ';' +
          'var image=new Image();' +
          'image.onload=function(){try{' +
          'var w=image.naturalWidth,h=image.naturalHeight;' +
          'if(!w||!h||w>' + MAX_SIDE + '||h>' + MAX_SIDE + '||w*h>' + MAX_PIXELS + '){resolve(null);return}' +
          'var canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;' +
          'canvas.getContext("2d").drawImage(image,0,0);' +
          'canvas.toBlob(function(blob){if(!blob||blob.size>' + MAX_OUTPUT_BYTES + '){resolve(null);return}' +
          'blob.arrayBuffer().then(function(bytes){var view=new Uint8Array(bytes),binary="";' +
          'for(var i=0;i<view.length;i++)binary+=String.fromCharCode(view[i]);resolve(btoa(binary))},reject)' +
          '},"image/webp",' + normalizedQuality + ');' +
          '}catch(error){reject(error)}};' +
          'image.onerror=function(){reject(new Error("webp-image"))};' +
          'image.src=dataUrl;' +
          '})';
        return win.webContents.executeJavaScript(script, true);
      };
      const base64 = await Promise.race([encodeInWindow(), deadline]);
      if (typeof base64 !== 'string' || !base64 || base64.length > 4 * Math.ceil(MAX_OUTPUT_BYTES / 3)) return null;
      const buffer = Buffer.from(base64, 'base64');
      return buffer.length >= 12 && buffer.length <= MAX_OUTPUT_BYTES
        && buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP' ? buffer : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      try { if (win && !win.isDestroyed()) win.destroy(); } catch {}
    }
  }
  function encode(image, quality = 90) {
    const job = queue.then(() => once(image, quality));
    queue = job.catch(() => null);
    return job;
  }
  return { encode, MAX_INPUT_BYTES };
}
module.exports = { createWebpEncoder, MAX_INPUT_BYTES };
