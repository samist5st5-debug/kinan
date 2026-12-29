'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { registerUpdateFeedIpc } = require('../electron/update-feed-ipc.js');

(async () => {
  const handlers = new Map();
  const pendingTimers = [];
  const children = [];
  const app = new EventEmitter();
  let relaunches = 0, quits = 0, confirm;
  let candidate=Object.freeze({ file: 'fixture.exe', version: '1.2.3', sha256: 'a'.repeat(64) });
  app.quit = () => { quits++; };
  registerUpdateFeedIpc({
    app, handle: (name, fn) => handlers.set(name, fn), nativeText: key => key, autoCheck: false,
    dialog: {showMessageBox: () => new Promise(resolve => { confirm=resolve; })},
    updateServiceFactory: () => ({ state: () => ({ phase: 'ready' }), verifiedInstaller: async () => candidate }),
    execFileImpl: () => { const child = new EventEmitter(); children.push(child); return child; },
    onRelaunch: () => { relaunches++; },
    setTimeoutImpl: fn => { pendingTimers.push(fn); return { unref() {} }; }
  });
  const install = (confirmed=true) => handlers.get('update-feed-install')({ win: { isDestroyed: () => false } }, { userInitiated: true, confirmed });
  const asking=install(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof confirm,'function');
  candidate=Object.freeze({...candidate,sha256:'b'.repeat(64)});
  confirm({response:0});
  assert.equal((await asking).error,'update-feed-unverified','a newly staged candidate needs its own consent even if the path is unchanged');
  assert.equal(children.length,0,'a changed candidate is not launched from the earlier confirmation');
  assert.equal(pendingTimers.length,0);
  const first = install();
  assert.equal((await install()).ok, false, 'only one launch can be in progress');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(children.length, 1);
  assert.equal(pendingTimers.length, 0, 'shutdown is not scheduled before spawn succeeds');
  children[0].emit('error', Error('fixture spawn failed'));
  assert.equal((await first).ok, false);
  assert.equal(relaunches, 0);
  assert.equal(pendingTimers.length, 0);
  const next = install();
  await new Promise(resolve => setImmediate(resolve));
  children[1].emit('spawn');
  assert.equal((await next).ok, true);
  assert.equal(relaunches, 1);
  assert.equal(pendingTimers.length, 1);
  pendingTimers[0]();
  assert.equal(quits, 1);
  console.log('OK installer confirmation, one launch and shutdown ordering');
})().catch(error => { console.error(error); process.exitCode = 1; });
