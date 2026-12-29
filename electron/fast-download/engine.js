'use strict';
// The fast download engine: one job = one file.
//
// Chromium's DownloadItem pulls a file over ONE connection, so throughput is
// capped by a single TCP window and by whatever the server allows one client
// connection. This engine splits the file into byte ranges, downloads several
// ranges at the same time and writes each one straight into its offset in one
// temp file, then renames it into place. Same idea as IDM / aria2.
//
// Rules
//  - One temp file, written at offsets: no merge pass, no double disk usage.
//  - Never a partial file at the final path: the temp file is renamed only
//    after every segment is complete, fsynced and the size matches the server.
//  - No Range support (200 on a ranged GET) => single-stream fallback.
//  - Pause keeps every received byte; resume continues each segment from its own
//    offset; cancel removes the temp file.
//  - A file that changed between requests (ETag / Last-Modified) fails the job
//    instead of glueing two versions together.
//
// Layout: state.js (context + I/O), slices.js (probe + range validation),
// transfer.js (byte moving), job.js (lifecycle), ranges.js (pure maths).

const { DEFAULTS } = require('./config.js');
const { createContext, snapshot } = require('./state.js');
const { startJob, pauseJob, resumeJob, cancelJob,suspendJob } = require('./job.js');

function createFastDownload(options = {}) {
  const o = { ...DEFAULTS, ...options };
  if (typeof o.url !== 'string' || !o.url) throw new TypeError('download-url-required');
  if (typeof o.dest !== 'string' || !o.dest) throw new TypeError('download-dest-required');
  if (typeof o.request !== 'function') throw new TypeError('download-request-required');

  const ctx = createContext(o);

  return {
    start: () => ctx.enqueue(() => startJob(ctx)),
    pause: () => pauseJob(ctx),
    resume: () => ctx.enqueue(() => resumeJob(ctx)),
    cancel: () => cancelJob(ctx),
    suspend: () => suspendJob(ctx),
    snapshot: () => snapshot(ctx),
    // The network may be back (power resume, connectivity change): a waiting connection asks again now.
    wake: () => {
      ctx.wakes += 1;
    },
    get publishing() {
      return ctx.publishing;
    },
    get phase() {
      return ctx.phase;
    },
    get error() {
      return ctx.failure;
    },
  };
}

module.exports = { createFastDownload };
