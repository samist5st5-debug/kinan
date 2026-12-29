'use strict';
// Failure modes: the engine must refuse, not guess.
//   node scripts/test-fast-download-safety.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const { createFastDownload, createNodeRequest, createLimiter, TEMP_SUFFIX } = require('../electron/fast-download');
const { makePayload, startServer, withTempDir, fileIn, createReporter } = require('./fast-download-test-server.js');

const reporter = createReporter('KINAN fast download — safety tests');
const payload = makePayload(2 * 1024 * 1024 + 99);
const request = createNodeRequest();

function job(origin, dest, extra = {}) {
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

  await reporter.test('refuses to overwrite an existing file', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'range';
      const dest = fileIn(dir, 'taken.bin');
      await fsp.writeFile(dest, 'keep me');
      await assert.rejects(() => job(origin, dest).start(), /download-dest-exists/);
      assert.equal(await fsp.readFile(dest, 'utf8'), 'keep me');
    })
  );

  await reporter.test('single-stream cap preserves an existing destination through an unsuccessful overwrite', () =>
    withTempDir(async dir => {
      origin.state.mode = 'norange';
      const dest = fileIn(dir, 'over-limit.bin');
      await fsp.writeFile(dest, 'keep me');
      await assert.rejects(job(origin, dest, { overwrite: true, maxSingleStreamBytes: payload.length - 1 }).start(), /download-size-limit/);
      assert.equal(await fsp.readFile(dest, 'utf8'), 'keep me');
      assert.equal(fs.existsSync(dest + TEMP_SUFFIX), false);
    })
  );

  await reporter.test('size disagreement fails instead of leaving a wrong file', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'liar';
      const dest = fileIn(dir, 'liar.bin');
      const failed = job(origin, dest, { retries: 1, retryBackoffMs: 10 });
      await assert.rejects(() => failed.start());
      assert.equal(failed.phase, 'failed');
      assert.equal(fs.existsSync(dest), false);
      assert.equal(fs.existsSync(dest + TEMP_SUFFIX), false);
      origin.state.mode = 'range';
    })
  );

  await reporter.test('a file that changed mid-download aborts the job', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'changed';
      const dest = fileIn(dir, 'changed.bin');
      const changed = job(origin, dest, { retries: 0 });
      await assert.rejects(() => changed.start(), /download-file-changed/);
      assert.equal(fs.existsSync(dest), false);
      origin.state.mode = 'range';
    })
  );

  await reporter.test('server error is reported, nothing left behind', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'broken';
      const dest = fileIn(dir, 'broken.bin');
      await assert.rejects(() => job(origin, dest, { retries: 0 }).start(), /download-http-500/);
      assert.equal(fs.existsSync(dest), false);
      origin.state.mode = 'range';
    })
  );

  await reporter.test('shared limiter caps total open connections', () =>
    withTempDir(async (dir) => {
      origin.state.mode = 'range';
      const limiter = createLimiter(3);
      const jobs = [1, 2, 3].map((index) =>
        createFastDownload({
          url: `${origin.base}?job=${index}`,
          dest: fileIn(dir, `multi-${index}.bin`),
          request,
          limiter,
          connections: 4,
          sizePerConnection: 1 << 20,
          minSegmentBytes: 64 * 1024,
        })
      );
      const results = await Promise.all(jobs.map((one) => one.start()));
      for (const result of results) assert.equal(result.phase, 'done');
      for (const index of [1, 2, 3]) {
        assert.ok((await fsp.readFile(fileIn(dir, `multi-${index}.bin`))).equals(payload));
      }
      assert.equal(limiter.busy, 0);
    })
  );

  await origin.close();
  reporter.finish();
})().catch((err) => {
  process.stderr.write(`test runner crashed: ${err && err.stack}\n`);
  process.exitCode = 1;
});
