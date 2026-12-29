'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  appUserModelId,
  createSiteApps,
  icoFromPng,
  normalizeSiteAppUrl,
  normalizeSiteApps,
  parseSiteAppArg,
  shortcutFileName,
} = require('../electron/site-apps.js');
const { refreshPinnedShortcuts } = require('../electron/taskbar-shortcut.js');

function png(width = 48, height = 48) {
  const buffer = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

assert.equal(normalizeSiteAppUrl('https://example.com/app').host, 'example.com');
assert.equal(normalizeSiteAppUrl('http://localhost:3000/').origin, 'http://localhost:3000');
assert.equal(normalizeSiteAppUrl('https://user:pass@example.com/'), null);
assert.equal(normalizeSiteAppUrl('file:///tmp/x.html'), null);
assert.equal(parseSiteAppArg(['KINAN.exe', '--kinan-site-app=abc12345']), 'abc12345');
assert.equal(parseSiteAppArg(['--kinan-site-app=https://example.com']), '');
assert.equal(shortcutFileName('A/B:C*D?'), 'A B C D.lnk');
assert.equal(shortcutFileName('CON'), 'CON-site.lnk');
assert.equal(shortcutFileName('...'), 'site.lnk');

const ico = icoFromPng(png(48, 48));
assert.equal(ico.readUInt16LE(2), 1);
assert.equal(ico[6], 48);
assert.equal(ico.readUInt32LE(14), 33);
assert.equal(icoFromPng(png(512, 512)), null);
assert.equal(normalizeSiteApps([
  { id: 'abc12345', name: 'One', url: 'https://example.com/' },
  { id: 'abc12345', name: 'Duplicate id', url: 'https://example.org/' },
  { id: 'def12345', name: 'Duplicate url', url: 'https://example.com/' },
  { id: 'bad', name: 'Bad', url: 'https://example.net/' },
]).length, 1);

// A pinned site-app shortcut points at KINAN's program but is not KINAN's own pinned shortcut:
// refreshing the browser's pins must not overwrite its icon or app identity.
{
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-site-apps-pin-'));
  const file = path.join(directory, 'Example.lnk');
  fs.writeFileSync(file, 'shortcut');
  let writes = 0;
  const changed = refreshPinnedShortcuts({
    fs,
    directory,
    execPath: 'C:\\KINAN\\KINAN.exe',
    appId: 'com.kinan.browser',
    shell: {
      readShortcutLink: () => ({
        target: 'C:\\KINAN\\KINAN.exe',
        args: '--kinan-site-app=abc12345',
        icon: 'C:\\Users\\test\\example.ico',
        iconIndex: 0,
        appUserModelId: appUserModelId('abc12345'),
      }),
      writeShortcutLink: () => { writes++; return true; },
    },
  });
  assert.deepEqual(changed, []);
  assert.equal(writes, 0);
  fs.rmSync(directory, { recursive: true, force: true });
}

async function managerChecks() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-site-apps-'));
  const desktop = path.join(root, 'Desktop');
  const userData = path.join(root, 'UserData');
  fs.mkdirSync(desktop, { recursive: true });
  fs.mkdirSync(userData, { recursive: true });
  const fallback = path.join(root, 'fallback.png');
  fs.writeFileSync(fallback, png(256, 256));

  const store = { siteApps: [] };
  const shortcuts = new Map();
  const cleared = [];
  let idNumber = 0;
  class FakeWindow {
    constructor(options) {
      this.options = options;
      this.destroyed = false;
      this.minimized = false;
      this.fullscreen = false;
      this.handlers = new Map();
      this.webContents = {
        handlers: new Map(),
        navigationHistory: { canGoBack: () => false, canGoForward: () => false, goBack() {}, goForward() {} },
        on: (name, fn) => this.webContents.handlers.set(name, fn),
        setWindowOpenHandler: fn => { this.webContents.openHandler = fn; },
        setUserAgent() {},
        getURL: () => this.url || '',
        reload() {},
      };
    }
    on(name, fn) { this.handlers.set(name, fn); }
    once(name, fn) { this.handlers.set(name, fn); }
    setTitle(title) { this.title = title; }
    setIcon(icon) { this.icon = icon; }
    setAppDetails(details) { this.appDetails = details; }
    isDestroyed() { return this.destroyed; }
    isMinimized() { return this.minimized; }
    restore() { this.minimized = false; }
    isVisible() { return Boolean(this.shown); }
    show() { this.shown = true; }
    focus() { this.focused = true; }
    close() { this.handlers.get('close')?.(); this.destroyed = true; this.handlers.get('closed')?.(); }
    getBounds() { return { x: 10, y: 20, width: 1000, height: 700 }; }
    isFullScreen() { return this.fullscreen; }
    setFullScreen(value) { this.fullscreen = value; }
    async loadURL(url) { this.url = url; }
  }

  const manager = createSiteApps({
    BrowserWindow: FakeWindow,
    session: { defaultSession: { id: 'default' } },
    shell: {
      readShortcutLink: file => {
        if (!shortcuts.has(file)) throw Error('missing');
        return shortcuts.get(file);
      },
      writeShortcutLink: (file, _operation, details) => {
        shortcuts.set(file, details);
        fs.writeFileSync(file, 'shortcut');
        return true;
      },
    },
    app: { getPath: name => name === 'desktop' ? desktop : userData },
    fs,
    nativeImage: {
      createFromDataURL: () => ({ isEmpty: () => false }),
      createFromPath: () => ({ isEmpty: () => false }),
      createFromBuffer: () => ({ isEmpty: () => false, resize: () => ({ toPNG: () => png(256, 256) }) }),
    },
    getStore: () => store,
    storeWriter: {
      update: ({ apply }) => { apply(store); return { ok: true }; },
    },
    getIcon: async () => 'data:image/png;base64,' + png(48, 48).toString('base64'),
    launcherPath: () => 'C:\\KINAN\\KINAN.exe',
    fallbackIconPath: fallback,
    clearSiteData: async origin => { cleared.push(origin); return true; },
    platform: 'win32',
    randomId: () => 'siteapp' + (++idNumber),
    now: () => 123456,
  });

  const installed = await manager.install({ url: 'https://example.com/app', name: 'Example App' });
  assert.equal(installed.ok, true);
  assert.equal(installed.shortcut, true);
  assert.equal(store.siteApps.length, 1);
  const entry = store.siteApps[0];
  assert.equal(entry.id, 'siteapp1');
  assert.ok(fs.existsSync(entry.shortcutPath));
  assert.equal(shortcuts.get(entry.shortcutPath).args, '--kinan-site-app=siteapp1');
  assert.equal(shortcuts.get(entry.shortcutPath).appUserModelId, 'com.kinan.siteapp.siteapp1');
  assert.ok(fs.existsSync(path.join(userData, 'site-apps', 'siteapp1.ico')));

  const again = await manager.install({ url: 'https://example.com/app', name: 'Example App' });
  assert.equal(again.existing, true);
  assert.equal(store.siteApps.length, 1);

  const opened = manager.open(entry.id);
  assert.equal(opened.ok, true);
  assert.equal(manager.list()[0].open, true);
  assert.equal(manager.launchArg(['KINAN.exe', '--kinan-site-app=siteapp1']).existing, true);
  assert.equal(manager.open('missing123').ok, false);

  const removed = await manager.uninstall(entry.id, { deleteData: true });
  assert.equal(removed.ok, true);
  assert.equal(removed.shortcutRemoved, true);
  assert.equal(removed.dataCleared, true);
  assert.deepEqual(cleared, ['https://example.com']);
  assert.equal(store.siteApps.length, 0);
  assert.equal(fs.existsSync(entry.shortcutPath), false);

  // An unrelated shortcut that happens to sit at the stored path is never deleted.
  const second = await manager.install({ url: 'https://example.org/', name: 'Other' });
  const secondEntry = store.siteApps[0];
  // Electron includes the failing URL in the message. Only the validated code may be logged.
  const warnings = [];
  const originalWarn = console.warn;
  const originalLoadURL = FakeWindow.prototype.loadURL;
  FakeWindow.prototype.loadURL = async function (url) {
    throw Object.assign(new Error('Failed loading ' + url + 'private?token=synthetic#fragment'), {
      code: 'ERR_NAME_NOT_RESOLVED',
    });
  };
  try {
    console.warn = (...args) => warnings.push(args);
    assert.equal(manager.open(secondEntry.id).ok, true);
    await Promise.resolve();
  } finally {
    FakeWindow.prototype.loadURL = originalLoadURL;
    console.warn = originalWarn;
  }
  assert.deepEqual(warnings, [['Site app failed to load:', 'ERR_NAME_NOT_RESOLVED']]);

  shortcuts.set(secondEntry.shortcutPath, {
    target: 'C:\\Other\\Other.exe', args: '', appUserModelId: 'com.other.app',
  });
  const kept = await manager.uninstall(second.app.id, { deleteData: false });
  assert.equal(kept.ok, true);
  assert.equal(kept.shortcutKept, true);
  assert.equal(fs.existsSync(secondEntry.shortcutPath), true);
  assert.deepEqual(cleared, ['https://example.com']);

  fs.rmSync(root, { recursive: true, force: true });
}

// The address bar's site-app button (owner 2026-12-11): offered per tab by main.js, never in a private window, safe
// mode, a popup window, the PDF editor, a separate-account tab or a page that is not http(s); a saved install or
// uninstall refreshes every window (onChange); the settings page is its own page, not an add-on card.
{
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  const offer = main.slice(main.indexOf('function siteAppOffer('), main.indexOf('function state(p)'));
  for (const guard of ['SAFE_MODE', 'p.private', 'p.popupWindow', 't.pdfEditor', 't.accountId', 'safeWebURL(url)', 'siteApps.appForUrl(url)'])
    assert(offer.includes(guard), 'siteAppOffer checks ' + guard);
  assert(/siteApp:siteAppOffer\(p,t\)/.test(main), 'state() carries siteApp per tab');
  assert(/onChange: \(\) => \{ for \(const profile of profiles\.values\(\)\) notify\(profile\); \}/.test(main), 'install/uninstall refresh every window');
  const settings = fs.readFileSync(path.join(__dirname, '..', 'ui', 'kinan-experience.js'), 'utf8');
  assert(/\['kxNavGroupBrowsing',\[[^\]]*'siteApps'/.test(settings), 'Site apps is a page in the Browsing group');
  assert(!/addonCard\('siteApps'/.test(settings), 'Site apps is not an add-on card');
  assert(!/siteApps:'extensions'/.test(settings), 'no redirect of site apps to Add-ons');
  const ui = fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8');
  assert(ui.indexOf('id="siteAppButton"') > 0 && ui.indexOf('id="siteAppButton"') < ui.indexOf('id="translateButton"'), 'button before translate');
}
const apps = createSiteApps({
  getStore: () => ({ siteApps: [{ id: 'a'.repeat(32), name: 'Mail', url: 'https://mail.example.com/inbox', origin: 'https://mail.example.com', host: 'mail.example.com' }] }),
  storeWriter: { update: () => ({ ok: true }) },
});
assert.equal(apps.appForUrl('https://mail.example.com/settings?x=1'), 'a'.repeat(32), 'same origin, another page: open in app');
assert.equal(apps.appForUrl('https://example.com/'), '', 'another origin: install');
assert.equal(apps.appForUrl('kinan://home'), '', 'not a web page: nothing');

managerChecks().then(
  () => console.log('site-apps-qa: PASS'),
  error => { console.error(error); process.exitCode = 1; },
);
