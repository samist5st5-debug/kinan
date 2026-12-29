'use strict';
const assert = require('node:assert/strict');
const { createWebpEncoder, MAX_INPUT_BYTES } = require('../electron/capture/webp-encode.js');

// Exercise the public encoder with a deterministic hidden-window stand-in. No native canvas or network is started.
(async () => {
  const plans = [], windows = [], commands = [];
  const encoded = Buffer.from('RIFF\x04\x00\x00\x00WEBP', 'latin1');
  let live = 0, lateLoad;
  class MockWindow {
    constructor(options) {
      assert.equal(options.show, false);
      assert.equal(options.webPreferences.sandbox, true);
      assert.equal(++live, 1, 'only one encode window is alive');
      this.plan = plans.shift() || {};
      this.destroyed = false;
      this.webContents = {
        setWindowOpenHandler() {},
        on() {},
        executeJavaScript: async script => {
          assert.equal(this.destroyed, false, 'a timed-out window never executes late JavaScript');
          commands.push(script);
          return this.plan.encode ? this.plan.encode() : encoded.toString('base64');
        }
      };
      windows.push(this);
    }
    loadURL() { return this.plan.load?.() || Promise.resolve(); }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; live--; }
  }
  const encoder = createWebpEncoder({ BrowserWindow: MockWindow, timeoutMs: 30 });
  const image = { getSize: () => ({ width: 800, height: 600 }), toPNG: () => Buffer.from('fixture image') };
  for (const size of [{ width: 0, height: 1 }, { width: 16385, height: 1 }, { width: 10000, height: 10000 }]) {
    let converted = false;
    assert.equal(await encoder.encode({ getSize: () => size, toPNG() { converted = true; } }), null);
    assert.equal(converted, false, 'out-of-bounds dimensions stop before PNG conversion');
  }
  assert.equal(await encoder.encode({ ...image, toPNG: () => Buffer.alloc(MAX_INPUT_BYTES + 1) }), null);
  assert.equal(windows.length, 0, 'bad inputs never create a hidden window');

  plans.push({ load: () => new Promise(resolve => { lateLoad = resolve; }) });
  const timedOutLoad = encoder.encode(image);
  const next = encoder.encode(image);
  assert.equal(await timedOutLoad, null);
  assert.equal(windows[0].isDestroyed(), true);
  lateLoad();
  assert.deepEqual(await next, encoded);
  assert.equal(commands.length, 1, 'a timed-out load never starts an encode later');
  assert.match(commands[0], /,"image\/webp",0\.9\);/, '90 percent is passed as 0.9 to canvas');

  plans.push({ encode: () => new Promise(() => {}) });
  assert.equal(await encoder.encode(image), null);
  assert.equal(windows.at(-1).isDestroyed(), true, 'a stalled canvas is torn down');
  plans.push({ encode: () => Buffer.from('RIFF\x04\x00\x00\x00NOPE', 'latin1').toString('base64') });
  assert.equal(await encoder.encode(image), null, 'non-WebP RIFF data falls back to PNG');
  assert.deepEqual(await encoder.encode(image), encoded, 'a later encode still succeeds');
  assert.equal(live, 0);
  console.log('PASS screenshot WebP queue, bounded input, load and encode deadlines, cleanup, quality and PNG fallback signal');
})().catch(error => { console.error(error); process.exitCode = 1; });
