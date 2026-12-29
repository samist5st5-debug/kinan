'use strict';
// The signed update feed without network access: a fake fetch serves a signed
// manifest and installer bytes, and the test checks the refusals (bad signature,
// wrong hash, insecure URL, downgrade, safe mode) before any file is trusted.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createUpdateService, allowedFeedUrl } = require('../electron/update-service.js');
const { signManifest } = require('../electron/update-manifest.js');

const base = 'https://updates.example.test/stable';
const installerName = 'KINAN-Browser-Setup-v0.9.58-x64.exe';
const installerUrl = base + '/' + installerName;
const installer = Buffer.from('signed KINAN installer fixture\n'.repeat(64));
const sha256 = crypto.createHash('sha256').update(installer).digest('hex');
const manifest = {
  schema: 1, app: 'kinan-browser', channel: 'stable', version: '0.9.58', arch: 'x64',
  file: installerName, url: installerUrl, sha256, size: installer.length,
  publishedAt: '2026-11-08T00:00:00Z', notes: 'fixture'
};
const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');

function response(body, options = {}) {
  const redirect = [301, 302, 303, 307, 308].includes(options.status);
  return new Response(redirect ? null : body, {
    status: options.status || 200,
    headers: { 'content-length': String(Buffer.byteLength(body || '')), ...(options.headers || {}) }
  });
}

function makeFetch({ manifestBytes = bytes, signature = signManifest(bytes, privateKey), artifact = installer, redirectManifest = '' } = {}) {
  return async (url) => {
    const target = String(url);
    if (target === base + '/latest.json') return redirectManifest ? response('', { status: 302, headers: { location: redirectManifest } }) : response(manifestBytes);
    if (target === base + '/latest.json.sig') return response(signature);
    if (target === installerUrl) return response(artifact);
    return response('missing', { status: 404 });
  };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-update-service-'));
const publicKeyFile = path.join(dir, 'update-public-key.pem');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.writeFileSync(publicKeyFile, publicKey.export({ type: 'spki', format: 'pem' }));

(async () => {
try {
  assert.equal(allowedFeedUrl(base), true);
  assert.equal(allowedFeedUrl('http://updates.example.test/stable'), false);
  assert.equal(allowedFeedUrl('http://127.0.0.1:8080/stable'), false);
  assert.equal(allowedFeedUrl('http://127.0.0.1:8080/stable', { allowLocal: true }), true);
  assert.equal(allowedFeedUrl('file:///tmp/feed', { allowFile: true }), true);
  assert.equal(allowedFeedUrl('file:///tmp/feed'), false);
  assert.equal(allowedFeedUrl('https://user:pass@updates.example.test/'), false);

  const seen = [];
  const service = createUpdateService({
    currentVersion: '0.9.57', arch: 'x64', channel: 'stable', getFeedUrl: () => base,
    fetchImpl: makeFetch(), userData: dir, publicKeyFile, onState: (state) => seen.push(state.phase + ':' + state.progress)
  });
  const checked = await service.check({ userInitiated: true });
  assert.equal(checked.phase, 'available');
  assert.equal(checked.available.version, '0.9.58');
  assert.equal(checked.canDownload, true);

  const downloaded = await service.download();
  assert.equal(downloaded.phase, 'ready');
  assert.equal(downloaded.progress, 100);
  // The windows only learn of a finished download from this push: without it the card stayed at 99% (0.9.162).
  assert.equal(seen.at(-1), 'ready:100', 'a finished download is announced to the windows');
  const staged = await service.verifiedInstaller();
  assert.ok(staged && fs.existsSync(staged.file), 'a verified installer identity is returned');
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(staged.file)).digest('hex'), sha256);
  assert.equal(staged.version, manifest.version);
  assert.equal(staged.sha256, sha256);
  assert.ok(Object.isFrozen(staged),'a verified candidate cannot be edited by its caller');
  assert.equal(await service.verifiedInstaller(),staged,'re-verification returns the same staging operation');

  const badSignature = createUpdateService({
    currentVersion: '0.9.57', arch: 'x64', channel: 'stable', getFeedUrl: () => base,
    fetchImpl: makeFetch({ signature: 'AAAA' }), userData: dir, publicKeyFile
  });
  assert.equal((await badSignature.check({ userInitiated: true })).error, 'update-feed-signature');

  const tamperedManifest = Buffer.from(bytes.toString().replace('"0.9.58"', '"0.9.59"'));
  const tampered = createUpdateService({
    currentVersion: '0.9.57', arch: 'x64', channel: 'stable', getFeedUrl: () => base,
    fetchImpl: makeFetch({ manifestBytes: tamperedManifest }), userData: dir, publicKeyFile
  });
  assert.equal((await tampered.check({ userInitiated: true })).error, 'update-feed-signature');

  const wrongHash = createUpdateService({
    currentVersion: '0.9.57', arch: 'x64', channel: 'stable', getFeedUrl: () => base,
    fetchImpl: makeFetch({ artifact: Buffer.alloc(installer.length, 0x41) }), userData: dir, publicKeyFile
  });
  await wrongHash.check({ userInitiated: true });
  assert.equal((await wrongHash.download()).error, 'update-feed-hash');
  assert.equal(await wrongHash.verifiedInstaller(), null);

  const insecure = createUpdateService({
    currentVersion: '0.9.57', arch: 'x64', channel: 'stable', getFeedUrl: () => base,
    fetchImpl: makeFetch({ redirectManifest: 'http://updates.example.test/stable/latest.json' }), userData: dir, publicKeyFile
  });
  assert.equal((await insecure.check({ userInitiated: true })).error, 'update-feed-url');

  const safe = createUpdateService({
    currentVersion: '0.9.57', arch: 'x64', channel: 'stable', getFeedUrl: () => base,
    fetchImpl: makeFetch(), userData: dir, publicKeyFile, safeMode: true
  });
  assert.equal((await safe.check({ userInitiated: true })).error, 'safe-mode');

  const older = JSON.parse(bytes.toString());
  older.version = '0.9.56';
  older.file = 'KINAN-Browser-Setup-v0.9.56-x64.exe';
  const olderBytes = Buffer.from(JSON.stringify(older, null, 2) + '\n');
  const downgrade = createUpdateService({
    currentVersion: '0.9.57', arch: 'x64', channel: 'stable', getFeedUrl: () => base,
    fetchImpl: makeFetch({ manifestBytes: olderBytes, signature: signManifest(olderBytes, privateKey) }), userData: dir, publicKeyFile
  });
  assert.equal((await downgrade.check({ userInitiated: true })).error, 'update-feed-older');

  // Electron's session.fetch: rejects redirect:'manual' and follows redirects itself, reporting the final address.
  {
    const real = makeFetch();
    const electronLike = async (target, init = {}) => {
      if (init.redirect === 'manual') throw Error('Redirect was cancelled');
      const hop = target.replace('https://github.example/feed', base);
      const r = await real(hop, init);
      return Object.assign(r, {}) && new Proxy(r, { get: (o, k) => k === 'url' ? (target === hop ? hop : 'https://assets.example.test/' + path.basename(hop)) : (typeof o[k] === 'function' ? o[k].bind(o) : o[k]) });
    };
    const service = createUpdateService({ currentVersion: '0.9.0', arch: 'x64', getFeedUrl: () => base,
      fetchImpl: electronLike, userData: dir, publicKeyFile });
    const state = await service.check({ userInitiated: true });
    assert.equal(state.phase, 'available', 'a fetch that cannot do manual redirects still checks (' + state.error + ')');
    const insecure = createUpdateService({ currentVersion: '0.9.0', arch: 'x64', getFeedUrl: () => base, userData: dir, publicKeyFile,
      fetchImpl: async (target, init) => new Proxy(await real(target, init), { get: (o, k) => k === 'url' ? 'http://plain.example.test/latest.json' : (typeof o[k] === 'function' ? o[k].bind(o) : o[k]) }) });
    assert.equal((await insecure.check({ userInitiated: true })).error, 'update-feed-url', 'a redirect that ends on plain http is refused');
  }
  const { installerArgs } = require('../electron/update-feed-ipc.js');
  const winEnv = { ProgramW6432: 'C:\\Program Files', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)' };
  assert.deepEqual(installerArgs('C:\\Program Files\\KINAN Browser\\KINAN Browser.exe', winEnv), ['/S', '--updated'], 'a per-machine copy is upgraded in place');
  assert.deepEqual(installerArgs('c:\\program files (x86)\\KINAN Browser\\KINAN Browser.exe', winEnv), ['/S', '--updated']);
  assert.deepEqual(installerArgs('C:\\Users\\sami\\AppData\\Local\\Programs\\KINAN Browser\\KINAN Browser.exe', winEnv), ['/S', '/currentuser', '--updated']);
  assert.deepEqual(installerArgs('C:\\Program FilesX\\KINAN Browser.exe', winEnv), ['/S', '/currentuser', '--updated'], 'a look-alike folder is not Program Files');
  assert.deepEqual(installerArgs('C:\\Program Files\\KINAN Browser\\KINAN Browser.exe', winEnv, { relaunch: true }), ['/S', '--updated', '--force-run'], 'the update button starts KINAN again');

  // Actual IPC/service and the Settings card's listener: disabling auto-download
  // must not leave a visible card in "checking" until the user manually refreshes.
  {
    const vm = require('node:vm');
    const { registerUpdateFeedIpc } = require('../electron/update-feed-ipc.js');
    const handlers = {}, events = [];
    const target = { isConnected: true, innerHTML: '' };
    let listener, calls = 0, rejectFetch = false, gate = null, notices = 0, launches = 0;
    const getMarkup = fs.readFileSync(path.join(__dirname, '../ui/settings/17-core-system.js'), 'utf8');
    const start = getMarkup.indexOf('  const feedSize='), end = getMarkup.indexOf(' async function loadSystemInfo()', start);
    assert(start >= 0 && end > start, 'real Settings listener and manual refresh exist');
    const shell = fs.readFileSync(path.join(__dirname, '../ui/settings/29-core-actions.js'), 'utf8');
    const action = shell.split(/\r?\n/).find(line => line.includes("if(name==='update-feed-check')"));
    assert(action, 'real manual-check action exists');
    const ui = vm.createContext({
      api: {
        onUpdateFeedState: cb => { listener = cb; },
        updateFeedState: async () => handlers['update-feed-state'](),
        updateFeedCheck: options => handlers['update-feed-check']({}, options),
        updateFeedDownload: () => { throw Error('unexpected UI download'); }
      },
      $: id => id === 'kxUpdateFeedStatus' ? target : null,
      t: key => key + ' {v}', tr: key => key, esc: String, unit: (_key, value) => value,
      note: String, toggle: String, feedErrorNotice: () => { throw Error('unexpected manual check failure'); },
      h: { notify: () => { throw Error('unexpected UI notice'); } },
    });
    vm.runInContext(getMarkup.slice(start, end) + '\nasync function manual(name){' + action + '}', ui);
    assert.equal(typeof listener, 'function');
    const app = new EventEmitter();
    app.quit = () => { throw Error('unexpected quit'); };
    const win = {
      isDestroyed: () => false, isFocused: () => true,
      focus: () => { throw Error('unexpected focus'); },
      webContents: { isDestroyed: () => false, send: (name, state) => {
        assert.equal(name, 'kinan:update-feed-state');
        events.push(state);
        listener(state);
      } }
    };
    class FakeNotice { show() { notices++; } }
    const ipc = registerUpdateFeedIpc({
      handle: (name, fn) => { handlers[name] = fn; }, app, profiles: new Map([[1, {win}]]),
      nativeText: String, dialog: { showMessageBox: () => { throw Error('unexpected dialog'); } },
      currentVersion: '0.9.57', userData: path.join(dir, 'settings-only'), publicKeyFile,
      getFeedUrl: () => base, getAutoUpdate: () => false, autoCheck: false,
      NotificationImpl: FakeNotice, execFileImpl: () => { launches++; throw Error('unexpected install'); },
      fetchImpl: async url => {
        calls++;
        assert.notEqual(url, installerUrl, 'background checks must never download with auto off');
        if (gate && url.endsWith('/latest.json')) await gate;
        if (rejectFetch) throw Error('synthetic offline');
        return makeFetch()(url);
      }
    });
    try {
      // Manual check follows its IPC reply by a state read, so it already worked.
      await vm.runInContext("manual('update-feed-check')", ui);
      assert.match(target.innerHTML, /kxUpdateAvailable/);
      assert.match(target.innerHTML, /update-feed-download/);
      assert.equal(calls, 2);
      events.length = 0;

      let release;
      gate = new Promise(r => { release = r; });
      const bg = ipc.backgroundCheck();
      const joined = handlers['update-feed-check']({}, { userInitiated: true });
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(calls, 3, 'two overlapping callers join one manifest check');
      assert.match(target.innerHTML, /kxUpdateChecking/);
      release();
      const [found, manual] = await Promise.all([bg, joined]);
      gate = null;
      assert.equal(found.phase, 'available'); assert.equal(manual.ok, true);
      assert.deepEqual(events.map(s => s.phase), ['checking', 'available'], 'one settled event reaches the open card on background success');
      assert.match(target.innerHTML, /kxUpdateAvailable/);
      assert.match(target.innerHTML, /update-feed-check/, 'settled event enables the check action again');
      assert.match(target.innerHTML, /update-feed-download/);
      assert.equal(events.at(-1).canCheck, true);
      assert.equal(events.at(-1).canDownload, true);
      assert.deepEqual(events.at(-1), handlers['update-feed-state'](), 'published state equals the settled service state');
      assert.equal(calls, 4);

      // An independent later check may refresh the card, but never emits two
      // completions or opens a notification/window/download for "available".
      events.length = 0;
      await ipc.backgroundCheck();
      assert.deepEqual(events.map(s => s.phase), ['checking', 'available']);
      assert.equal(calls, 6);
      assert.equal(notices, 0);
      assert.equal(launches, 0);
      // A failed background check must publish a settled, retryable error too.
      rejectFetch = true;
      events.length = 0;
      assert.equal((await ipc.backgroundCheck()).phase, 'error');
      assert.deepEqual(events.map(s => s.phase), ['checking', 'error']);
      assert.equal(events.at(-1).canCheck, true);
      assert.match(target.innerHTML, /update-feed-check/);
      target.isConnected = false;
      const previousMarkup = target.innerHTML;
      rejectFetch = false;
      await ipc.backgroundCheck();
      assert.equal(target.innerHTML, previousMarkup, 'detached card is not redrawn');
      assert.equal(notices, 0); assert.equal(launches, 0);
    } finally { ipc.stop(); }
  }

  // Chrome-style background update (0.9.76): download by itself, one notice per version, install when KINAN closes.
  {
    const { registerUpdateFeedIpc } = require('../electron/update-feed-ipc.js');
    const makeHarness = ({ auto = true } = {}) => {
      const handlers = {}, listeners = {}, launches = [], notices = [], calls = [];
      const candidate=Object.freeze({file:'C:\\updates\\setup.exe',version:'9.9.9'});
      let phase = 'idle';
      const fakeState = () => ({ phase, available: phase === 'idle' ? null : { version: '9.9.9' } });
      const service = {
        state: fakeState,
        check: async () => { calls.push('check'); phase = 'available'; return fakeState(); },
        download: async () => { calls.push('download'); phase = 'ready'; return fakeState(); },
        cancel: () => fakeState(),
        verifiedInstaller: async () => (phase === 'ready' ? candidate : null)
      };
      const app = {
        quitCount: 0,
        on: (name, fn) => { listeners[name] = fn; },
        removeListener: (name) => { delete listeners[name]; },
        quit() { this.quitCount++; }
      };
      class FakeNotice { constructor(options) { this.options = options; } on() {} show() { notices.push(this.options); } static isSupported() { return true; } }
      const ipc = registerUpdateFeedIpc({
        handle: (name, fn) => { handlers[name] = fn; }, app, profiles: new Map(), nativeText: (key) => key + ' {v}',
        dialog: { showMessageBox: async () => ({ response: 0 }) },
        updateServiceFactory: () => service, autoCheck: false, getAutoUpdate: () => auto,
        NotificationImpl: FakeNotice, execPath: 'C:\\Program Files\\KINAN Browser\\KINAN Browser.exe', env: winEnv,
        execFileImpl: (file, args, options) => {
          launches.push({ file, args, options });
          const child = new EventEmitter();
          queueMicrotask(() => child.emit('spawn'));
          return child;
        },
        setTimeoutImpl: (fn) => { fn(); return { unref() {} }; }
      });
      return { ipc, handlers, listeners, launches, notices, calls, app };
    };
    const on = makeHarness();
    const ready = await on.ipc.backgroundCheck();
    assert.equal(ready.phase, 'ready', 'a background check downloads a newer release by itself');
    assert.equal(on.notices.length, 1, 'one Windows notice when the update is ready');
    await on.ipc.backgroundCheck();
    assert.deepEqual(on.calls, ['check', 'download'], 'a verified download is not checked or fetched again');
    assert.equal(on.notices.length, 1, 'the notice is shown once per version');
    assert.equal((await on.handlers['update-feed-state']()).auto, true, 'the state tells the window whether downloads are automatic');
    let prevented = false;
    on.listeners['will-quit']({ preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true, 'closing KINAN with an update waiting holds the quit once');
    await new Promise((resolve) => setImmediate(resolve)); await new Promise((resolve) => setImmediate(resolve));
    assert.equal(on.launches.length, 1, 'the verified installer runs when KINAN closes');
    assert.deepEqual(on.launches[0].args, ['/S', '--updated'], 'closing KINAN updates it without starting it again');
    assert.equal(on.launches[0].options.shell, false);
    assert.equal(on.app.quitCount, 1, 'KINAN then finishes quitting');
    on.listeners['will-quit']({ preventDefault: () => { throw Error('quit held twice'); } });

    const off = makeHarness({ auto: false });
    assert.equal((await off.ipc.backgroundCheck()).phase, 'available', 'with automatic download off the check only reports');
    assert.deepEqual(off.calls, ['check']);
    assert.equal(off.notices.length, 0);
    off.listeners['will-quit']({ preventDefault: () => { throw Error('nothing to install'); } });

    const button = makeHarness();
    await button.ipc.backgroundCheck();
    const result = await button.handlers['update-feed-install']({ win: { isDestroyed: () => false } }, { userInitiated: true });
    assert.equal(result.ok, true);
    assert.deepEqual(button.launches[0].args, ['/S', '--updated', '--force-run'], 'the update button reopens KINAN after installing');
    button.listeners['will-quit']({ preventDefault: () => { throw Error('install started twice'); } });
    assert.equal(button.launches.length, 1);
  }

  // The installer itself waits for KINAN to exit on an in-app update, in every copy, before elevating.
  {
    const nsh = fs.readFileSync(path.join(__dirname, '../windows/installer.nsh'), 'utf8');
    const nsi = fs.readFileSync(path.join(__dirname, '../windows/installer/installer.nsi'), 'utf8');
    const sectionNsh = fs.readFileSync(path.join(__dirname, '../windows/installer/installSection.nsh'), 'utf8');
    const check = nsh.slice(nsh.indexOf('!macro customCheckAppRunning'), nsh.indexOf('!macroend', nsh.indexOf('!macro customCheckAppRunning')));
    assert(/\$\{If\} \$\{isUpdated\}\s*!insertmacro KNative WaitAppExit '\(w "\$INSTDIR",i 30000\)/.test(check) && check.indexOf('WaitAppExit') < check.indexOf('kinan_check_running:'), 'an --updated install first waits for KINAN to finish closing');
    const updateSkips = [...check.matchAll(/\$\{If\} \$\{isUpdated\}\s*Goto (\w+)/g)].map((m) => 'Goto ' + m[1]);
    assert.deepEqual(updateSkips, ['Goto kinan_close_browser', 'Goto kinan_end_browser'], 'an update never asks the running question, so it can never be answered "no" and quit');
    // A silent update showed nothing for minutes: KINAN was reopened and nothing was installed (0.9.161 → 0.9.162).
    // Every copy of an --updated setup turns silent mode off itself, so an older KINAN that passes /S is covered too.
    const pages = fs.readFileSync(path.join(__dirname, '../windows/installer/pages.nsh'), 'utf8').replace(/\r\n/g, '\n');
    const kinit = pages.slice(pages.indexOf('Function KInit'), pages.indexOf('FunctionEnd', pages.indexOf('Function KInit')));
    assert(/\$\{If\} \$\{isUpdated\}\s*(?:StrCpy \$KUpdate 1\s*)?SetSilent normal/.test(kinit), 'an update shows its window'); // design 1.1 also marks update mode for the native pages
    const flat = (text) => text.replace(/\r\n/g, '\n').replace(/\n\s+/g, '\n');
    assert(flat(nsi).includes('${if} $hasPerMachineInstallation == "1" # set in onInit by initMultiUser\n${if} ${Silent}\n${orIf} ${isUpdated}\n'), 'a visible update still elevates: its ready page, where elevation normally happens, is skipped');
    assert(flat(sectionNsh).includes('${if} ${isForceRun}\n${if} ${Silent}\n${orIf} ${isUpdated}\n!insertmacro doStartApp'), 'the update button still reopens KINAN');
    const done = pages.slice(pages.indexOf('Function KDone\n'), pages.indexOf('FunctionEnd', pages.indexOf('Function KDone\n')));
    assert(/\$\{If\} \$\{isUpdated\}\s*Abort/.test(done), 'a finished update closes by itself instead of waiting on the finish page');
    const section = nsi.slice(nsi.indexOf('Section "install"'));
    const early = section.indexOf('!insertmacro kinanWaitBeforeElevation');
    assert(early > -1 && early < section.indexOf('UAC_RunElevated') && section.slice(0, early).includes('${if} ${isUpdated}') && !section.includes('!insertmacro CHECK_APP_RUNNING'), 'a silent per-machine update waits for KINAN before elevating');
    const before = nsh.slice(nsh.indexOf('!macro kinanWaitBeforeElevation'), nsh.indexOf('!macroend', nsh.indexOf('!macro kinanWaitBeforeElevation')));
    assert(before.includes('WaitAppExit') && before.includes('--kinan-quit') && !/^\s*\w+:\s*$/m.test(before) && !/MessageBox|Quit\b/.test(before), 'the pre-elevation wait has no labels (the running check repeats in the same section) and never quits');
    assert(/\$\{ifNot\} \$\{UAC_IsInnerInstance\}\s*\$\{orIf\} \$\{isUpdated\}\s*!insertmacro CHECK_APP_RUNNING/.test(sectionNsh), 'the elevated copy of an update checks again before touching files');
  }
  console.log('PASS update service: HTTPS/local/file policy, signed manifest, download and SHA-256, tamper, redirect, downgrade and safe-mode refusals, installer mode follows the running copy, Electron-style redirects, background download with one notice, install on quit, installer waits for KINAN to exit.');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
})().catch((error) => { console.error('UPDATE SERVICE QA FAILED:', error); process.exitCode = 1; });
