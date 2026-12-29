'use strict';
// Pure range / segment helpers for the fast download engine. No I/O, no state:
// every function here is cheap to test on its own.

const { DEFAULTS } = require('./config.js');

// 'bytes 0-99/12345' -> {start:0,end:99,total:12345}; total is null for '*'.
function parseContentRange(value) {
  const match = /^\s*bytes\s+(\d+)-(\d+)\/(\d+|\*)\s*$/i.exec(String(value == null ? '' : value));
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === '*' ? null : Number(match[3]);
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (end < start) return null;
  if (total !== null && (!Number.isInteger(total) || total <= end)) return null;
  return { start, end, total };
}

// Byte ranges for a file of `total` bytes, or one range when a split is not
// worth it (tiny file, single connection asked for).
function planSegments(total, connections, minSegmentBytes = DEFAULTS.minSegmentBytes) {
  if (!Number.isInteger(total) || total <= 0) return [];
  const wanted = Math.max(1, Math.floor(Number(connections) || 1));
  if (wanted === 1 || total < minSegmentBytes * 2) return [{ start: 0, end: total - 1 }];
  const count = Math.min(wanted, Math.max(1, Math.ceil(total / minSegmentBytes)));
  const size = Math.ceil(total / count);
  const segments = [];
  for (let start = 0; start < total; start += size) {
    segments.push({ start, end: Math.min(start + size, total) - 1 });
  }
  return segments;
}

// How many connections this file is worth: by size, capped by the settings.
function openConnectionsFor(total, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const bySize = Math.ceil((Number(total) || 0) / o.sizePerConnection);
  return Math.max(1, Math.min(o.connections, o.maxConnections, bySize || 1));
}

// Sliding-window byte meter; its number is what the UI shows as live speed.
class SpeedMeter {
  constructor(windowMs = DEFAULTS.speedWindowMs) {
    this.windowMs = Math.max(50, windowMs);
    this.samples = [];
    this.total = 0;
  }
  add(bytes) {
    if (!(bytes > 0)) return;
    const now = Date.now();
    this.total += bytes;
    this.samples.push({ at: now, bytes });
    const edge = now - this.windowMs;
    while (this.samples.length > 1 && this.samples[0].at < edge) this.samples.shift();
  }
  get speed() {
    if (this.samples.length < 2) return 0;
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const span = (last.at - first.at) / 1000;
    if (span <= 0) return 0;
    let bytes = 0;
    for (const sample of this.samples) bytes += sample.bytes;
    return Math.max(0, Math.round(bytes / span));
  }
}

// What proves a resumed segment still belongs to the same file on the server. Chrome's rule for If-Range: a strong
// ETag, else Last-Modified; a weak ETag (W/"...") never matches in If-Range, so it is not sent.
function validatorOf(headers) {
  const etag = headers && headers.etag ? String(headers.etag) : '';
  const lastModified = headers && headers['last-modified'] ? String(headers['last-modified']) : '';
  return { etag, lastModified, ifRange: (/^"/.test(etag) ? etag : '') || lastModified || '' };
}

// The saved validator still names the file the server has now: same strong ETag, else same Last-Modified.
// No validator at all proves nothing, so such bytes are never continued.
function sameValidator(saved, now) {
  if (!saved || !now) return false;
  if (/^"/.test(saved.etag || '')) return now.etag === saved.etag;
  if (saved.lastModified) return now.lastModified === saved.lastModified;
  return false;
}

module.exports = { parseContentRange, planSegments, openConnectionsFor, SpeedMeter, validatorOf, sameValidator };
