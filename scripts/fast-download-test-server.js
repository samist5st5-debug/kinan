'use strict';
// Shared fake origin for the fast download tests: a local HTTP server that can
// honour ranges, ignore them, dribble the body, lie about the total, or pretend
// the file changed between requests.

const http = require('node:http');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

function makePayload(bytes) {
  const buffer = Buffer.allocUnsafe(bytes);
  for (let i = 0; i < bytes; i += 1) buffer[i] = (i * 31 + 7) & 0xff;
  return buffer;
}

function startServer(payload) {
  const state = { requests: 0, rangeRequests: 0, mode: 'range' };
  const server = http.createServer((req, res) => {
    state.requests += 1;
    const mode = state.mode;
    if (mode === 'broken') {
      res.writeHead(500, { 'content-length': 0 });
      return res.end();
    }
    const rangeHeader = req.headers.range;
    if (rangeHeader) state.rangeRequests += 1;

    // A file that changed after the probe: If-Range no longer matches.
    if (mode === 'changed' && req.headers['if-range']) {
      res.writeHead(200, { 'content-length': payload.length, 'content-type': 'application/octet-stream' });
      return res.end(payload);
    }

    if (mode === 'slowsingle') {
      // One dribbled 200 response: the no-Range path, but slowly enough to pause.
      res.writeHead(200, {
        'content-length': payload.length,
        'content-type': 'application/octet-stream',
      });
      let at = 0;
      const step = 32 * 1024;
      const push = () => {
        if (at >= payload.length) return res.end();
        res.write(payload.subarray(at, at + step));
        at += step;
        setTimeout(push, 8);
      };
      return push();
    }

    if (mode === 'norange' || !rangeHeader) {
      res.writeHead(200, {
        'content-length': payload.length,
        'content-type': 'application/octet-stream',
        etag: '"v1"',
      });
      return res.end(payload);
    }

    const match = /^bytes=(\d+)-(\d+)$/.exec(rangeHeader);
    assert.ok(match, `unexpected range header ${rangeHeader}`);
    const start = Number(match[1]);
    let end = Number(match[2]);
    const total = mode === 'liar' ? payload.length + 4096 : payload.length;
    if (end >= payload.length) end = payload.length - 1;
    const body = payload.subarray(start, end + 1);
    res.writeHead(206, {
      'content-length': body.length,
      'content-range': `bytes ${start}-${end}/${total}`,
      'content-type': 'application/octet-stream',
      'accept-ranges': 'bytes',
      etag: '"v1"',
    });
    if (mode === 'slow') {
      // Dribble the body so a pause lands mid-transfer.
      let offset = 0;
      const step = 32 * 1024;
      const tick = () => {
        if (offset >= body.length) return res.end();
        res.write(body.subarray(offset, offset + step));
        offset += step;
        setTimeout(tick, 8);
      };
      return tick();
    }
    res.end(body);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        state,
        server,
        base: `http://127.0.0.1:${port}/file.bin`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

async function withTempDir(fn) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kinan-dl-'));
  try {
    return await fn(dir);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

function fileIn(dir, name) {
  return path.join(dir, name);
}

// Minimal reporter so every test file stays readable and exits non-zero.
function createReporter(label) {
  let passed = 0;
  const failures = [];
  process.stdout.write(`${label}\n`);
  return {
    async test(name, fn) {
      try {
        await fn();
        passed += 1;
        process.stdout.write(`  ok   ${name}\n`);
      } catch (err) {
        failures.push({ name, err });
        process.stdout.write(`  FAIL ${name}\n       ${err && err.message}\n`);
      }
    },
    finish() {
      process.stdout.write(`\n${passed} passed, ${failures.length} failed\n`);
      if (failures.length) process.exitCode = 1;
    },
  };
}

module.exports = { makePayload, startServer, withTempDir, fileIn, createReporter };
