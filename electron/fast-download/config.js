'use strict';
// Shared settings for the fast download engine. Every value can be overridden
// per job; the browser's Settings > Downloads should map onto these names.

const DEFAULTS = {
  connections: 8, // parallel connections for a large ranged file
  maxConnections: 16,
  // IDM-style dynamic segmentation: a connection that finishes its part takes over the end of the part that will
  // take longest, sized so both finish together (by their measured speeds), each piece at least stealMinBytes;
  // never more than maxSegments parts.
  stealMinBytes: 64 << 10,
  maxSegments: 64,
  // Start with this many connections (0 = all of them at once) and add one every rampIntervalMs while the speed
  // keeps rising by at least 10%.
  initialConnections: 0,
  rampIntervalMs: 500,
  minSegmentBytes: 1 << 20, // below this, splitting costs more than it saves
  sizePerConnection: 4 << 20, // one connection per ~4 MiB of file
  persistent: true,
  maxSingleStreamBytes: 64 * 1024 ** 3, // cap even when the server does not declare a length
  retries: 4,
  retryBackoffMs: 500,
  timeoutMs: 30000,
  // Internet gone (isNetworkError): after the quick retries a connection waits for the network, asking again after
  // a pause that grows up to offlineRetryMaxMs (at once on job.wake() or when isOnline() turns true), for up to
  // offlineWaitMs without bytes; then the job stops as resumable.
  offlineWaitMs: 30 * 60000,
  offlineRetryMaxMs: 5000,
  // A server without ranges cannot continue a cut stream: it starts over from zero at most this many times.
  noRangeRestarts: 3,
  speedWindowMs: 700,
  progressIntervalMs: 250,
  maxRedirects: 5,
};

// Bytes are collected in <dest>.kinanpart and renamed onto <dest> at the end.
const TEMP_SUFFIX = '.kinanpart';

module.exports = { DEFAULTS, TEMP_SUFFIX };
