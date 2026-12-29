'use strict';
// Real transfers against the local fake origin.
//   node scripts/test-fast-download-transfers.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const { createFastDownload, createNodeRequest, TEMP_SUFFIX } = require('../electron/fast-download');
const { makePayload, startServer, withTempDir, fileIn, createReporter } = require('./fast-download-test-server.js');

const reporter = createReporter('KINAN fast download — transfer tests');
const payload = makePayload(3 * 1024 * 1024 + 1234);
const request = createNodeRequest();

function fastJob(origin, dest, extra = {}) {
  return createFastDownload({
    url: origin.base,
    dest,
    request,
    connections: 4,
    sizePerConnection: 1 << 20,
    minSegmentBytes: 64 * 1024,
    ...extra,
  });
}

(async () => {
  const origin = await startServer(payload);

  await reporter.test('segmented download rebuilds the file byte for byte', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'range';
      origin.state.rangeRequests = 0;
      const dest = fileIn(dir, 'big.bin');
      const done = await fastJob(origin, dest).start();
      assert.equal(done.phase, 'done');
      assert.equal(done.total, payload.length);
      assert.equal(done.received, payload.length);
      assert.ok(done.connections >= 2, `expected parallel connections, got ${done.connections}`);
      assert.ok(origin.state.rangeRequests >= 3, `expected range requests, got ${origin.state.rangeRequests}`);
      const written = await fsp.readFile(dest);
      assert.equal(written.length, payload.length);
      assert.ok(written.equals(payload), 'downloaded bytes differ from the source');
      assert.equal(fs.existsSync(dest + TEMP_SUFFIX), false, 'temp file must be gone');
    })
  );

  await reporter.test('small file uses one connection and is still exact', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'range';
      const dest = fileIn(dir, 'small.bin');
      const done = await fastJob(origin, dest, { minSegmentBytes: 50 * 1024 * 1024 }).start();
      assert.equal(done.connections, 1);
      assert.ok((await fsp.readFile(dest)).equals(payload));
    })
  );

  await reporter.test('server without Range support falls back to one stream', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'norange';
      const dest = fileIn(dir, 'plain.bin');
      const done = await fastJob(origin, dest).start();
      assert.equal(done.phase, 'done');
      assert.equal(done.connections, 1);
      assert.ok((await fsp.readFile(dest)).equals(payload));
      origin.state.mode = 'range';
    })
  );

  await reporter.test('pause keeps bytes and resume finishes the same file', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'slow';
      const dest = fileIn(dir, 'paused.bin');
      const job = fastJob(origin, dest);
      const running = job.start().catch((err) => err);
      const deadline = Date.now() + 5000;
      while (job.snapshot().received < payload.length * 0.2 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(job.pause(), true);
      const partial = job.snapshot();
      assert.equal(partial.phase, 'paused');
      assert.ok(partial.received > 0, 'pause must keep received bytes');
      assert.equal(fs.existsSync(dest), false, 'no final file while paused');
      assert.equal(job.pause(), false, 'second pause is a no-op');
      assert.equal(await job.resume(), true);
      assert.equal(job.snapshot().phase, 'done');
      assert.ok((await fsp.readFile(dest)).equals(payload));
      await running;
      origin.state.mode = 'range';
    })
  );

  await reporter.test('pause during a single-stream download is not reported as done', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'slowsingle';
      const dest = fileIn(dir, 'paused-single.bin');
      const job = fastJob(origin, dest);
      const running = job.start().catch((err) => err);
      const deadline = Date.now() + 5000;
      while (job.snapshot().received === 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(job.pause(), true);
      await running;
      assert.equal(job.phase, 'paused', 'a paused single stream must not be marked done');
      assert.equal(fs.existsSync(dest), false);
      assert.equal(await job.resume(), true);
      assert.equal(job.snapshot().phase, 'done');
      assert.ok((await fsp.readFile(dest)).equals(payload));
      origin.state.mode = 'range';
    })
  );

  await reporter.test('cancel removes the temp file and leaves no destination', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'slow';
      const dest = fileIn(dir, 'cancelled.bin');
      const job = createFastDownload({
        url: origin.base,
        dest,
        request: createNodeRequest(),
        connections: 4,
        sizePerConnection: 1 << 20,
        minSegmentBytes: 64 * 1024,
      });
      const running = job.start().catch((err) => err);
      const deadline = Date.now() + 5000;
      while (job.snapshot().received === 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(await job.cancel(), true);
      await running;
      assert.equal(job.phase, 'cancelled');
      assert.equal(fs.existsSync(dest), false);
      assert.equal(fs.existsSync(dest + TEMP_SUFFIX), false);
      origin.state.mode = 'range';
    })
  );

  await origin.close();
  reporter.finish();
})().catch((err) => {
  process.stderr.write(`test runner crashed: ${err && err.stack}\n`);
  process.exitCode = 1;
});
