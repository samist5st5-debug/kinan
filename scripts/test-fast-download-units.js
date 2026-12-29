'use strict';
// Pure helpers of the fast download engine. No network, no disk.
//   node scripts/test-fast-download-units.js
const assert = require('node:assert/strict');
const { parseContentRange, planSegments, openConnectionsFor, SpeedMeter, createLimiter } = require('../electron/fast-download');
const { createReporter } = require('./fast-download-test-server.js');

const reporter = createReporter('KINAN fast download — unit tests');

(async () => {
  await reporter.test('parseContentRange reads a normal range', () => {
    assert.deepEqual(parseContentRange('bytes 0-99/12345'), { start: 0, end: 99, total: 12345 });
    assert.deepEqual(parseContentRange('bytes 100-199/*'), { start: 100, end: 199, total: null });
  });

  await reporter.test('parseContentRange rejects nonsense', () => {
    for (const bad of ['', null, undefined, 'bytes 99-0/100', 'bytes 0-99/50', 'items 0-1/2', 'bytes 0-99']) {
      assert.equal(parseContentRange(bad), null, `should reject ${String(bad)}`);
    }
  });

  await reporter.test('planSegments covers every byte exactly once', () => {
    const total = 10 * 1024 * 1024 + 7;
    const segments = planSegments(total, 6, 1 << 20);
    assert.equal(segments[0].start, 0);
    assert.equal(segments[segments.length - 1].end, total - 1);
    let covered = 0;
    for (let i = 0; i < segments.length; i += 1) {
      if (i) assert.equal(segments[i].start, segments[i - 1].end + 1, 'segments must be adjacent');
      covered += segments[i].end - segments[i].start + 1;
    }
    assert.equal(covered, total);
    assert.ok(segments.length > 1 && segments.length <= 6, `got ${segments.length} segments`);
  });

  await reporter.test('planSegments never splits a tiny file', () => {
    assert.deepEqual(planSegments(1000, 8, 1 << 20), [{ start: 0, end: 999 }]);
    assert.deepEqual(planSegments(0, 8), []);
    assert.deepEqual(planSegments(500, 1), [{ start: 0, end: 499 }]);
  });

  await reporter.test('openConnectionsFor scales with size and respects the cap', () => {
    const base = { connections: 8, maxConnections: 16, sizePerConnection: 4 << 20 };
    assert.equal(openConnectionsFor(1 << 20, base), 1);
    assert.equal(openConnectionsFor(40 << 20, base), 8);
    assert.equal(openConnectionsFor(400 << 20, base), 8);
    assert.equal(openConnectionsFor(400 << 20, { ...base, connections: 32 }), 16);
  });

  await reporter.test('SpeedMeter reports a sane rate', async () => {
    const meter = new SpeedMeter(150);
    for (let i = 0; i < 6; i += 1) {
      meter.add(64 * 1024);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(meter.speed > 0, 'speed must be positive');
    assert.equal(meter.total, 6 * 64 * 1024);
  });

  await reporter.test('createLimiter serialises past its cap', async () => {
    const limiter = createLimiter(2);
    let inside = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        await limiter.acquire();
        inside += 1;
        peak = Math.max(peak, inside);
        await new Promise((resolve) => setTimeout(resolve, 10));
        inside -= 1;
        limiter.release();
      })
    );
    assert.ok(peak <= 2, `peak was ${peak}`);
    assert.equal(limiter.busy, 0);
  });

  reporter.finish();
})().catch((err) => {
  process.stderr.write(`test runner crashed: ${err && err.stack}\n`);
  process.exitCode = 1;
});
