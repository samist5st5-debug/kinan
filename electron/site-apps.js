'use strict';
// Site apps: a site installed as its own window with a Windows desktop shortcut.
//
// Session decision: a site app deliberately shares KINAN's default session. That keeps the person's
// existing sign-in, cookies, site permissions, ad blocking, VPN/proxy routing, downloads and site-dark
// choice exactly as they are in a tab, and it avoids inventing a second profile whose network and
// permission behaviour would have to be proved separately. The honest limit is that this is not an
// isolated profile and not a full Chrome-style web app: it is an independent KINAN window for the site,
// with the site's name and icon. Uninstalling therefore keeps the site's data by default; deleting the
// data is a separate, explicit choice and also affects the same site in KINAN tabs.
const crypto = require('node:crypto');
const path = require('node:path');
const { safeErrorCode } = require('./network-error-page.js');
const { followPage, showWhenPainted } = require('./window-backing.js');

const MAX_SITE_APPS = 100;
const ARG_PREFIX = '--kinan-site-app=';
const ID_RE = /^[a-z0-9][a-z0-9-]{7,63}$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function cleanName(value, fallback = '') {
  const name = String(value || '')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
  return name || String(fallback || '').slice(0, 80);
}

function normalizeSiteAppUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  let url;
  try { url = new URL(value.trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
  return {
    url: url.href,
    origin: url.origin,
    host: url.hostname.toLowerCase().replace(/\.$/, ''),
  };
}

function validId(value) {
  return typeof value === 'string' && ID_RE.test(value);
}

function appUserModelId(id) {
  return 'com.kinan.siteapp.' + id;
}

function parseSiteAppArg(argv) {
  if (!Array.isArray(argv)) return '';
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.startsWith(ARG_PREFIX)) {
      const id = arg.slice(ARG_PREFIX.length);
      return validId(id) ? id : '';
    }
  }
  return '';
}

function shortcutFileName(name, fallback = 'site') {
  let base = cleanName(name, fallback)
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/g, '');
  if (!base) base = cleanName(fallback, 'site').replace(/[<>:"/\\|?*]/g, ' ').trim() || 'site';
  if (WINDOWS_RESERVED.test(base)) base += '-site';
  return base + '.lnk';
}

function pngDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (!width || !height || width > 4096 || height > 4096) return null;
  return { width, height };
}

// A PNG can be the single image inside an ICO file. Windows accepts that form, so the site's own
// favicon becomes the desktop and taskbar icon without a native image encoder or a new dependency.
function icoFromPng(buffer) {
  const size = pngDimensions(buffer);
  if (!size || size.width > 256 || size.height > 256) return null;
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(1, 4); // one image
  header[6] = size.width === 256 ? 0 : size.width;
  header[7] = size.height === 256 ? 0 : size.height;
  header[8] = 0; // palette colours
  header[9] = 0; // reserved
  header.writeUInt16LE(1, 10); // colour planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(buffer.length, 14);
  header.writeUInt32LE(header.length, 18);
  return Buffer.concat([header, buffer]);
}

function pngFromDataUrl(value) {
  if (typeof value !== 'string' || value.length > 450000) return null;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match) return null;
  try {
    const buffer = Buffer.from(match[1], 'base64');
    return pngDimensions(buffer) ? buffer : null;
  } catch { return null; }
}

function normalizeBounds(value) {
  if (!value || typeof value !== 'object') return null;
  const x = Math.round(Number(value.x));
  const y = Math.round(Number(value.y));
  const width = Math.round(Number(value.width));
  const height = Math.round(Number(value.height));
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (x < -10000 || x > 10000 || y < -10000 || y > 10000) return null;
  if (width < 480 || width > 10000 || height < 360 || height > 10000) return null;
  return { x, y, width, height };
}

function normalizeSiteApps(raw) {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set();
  const seenUrls = new Set();
  const result = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || !validId(item.id)) continue;
    const target = normalizeSiteAppUrl(item.url);
    if (!target || seenIds.has(item.id) || seenUrls.has(target.url)) continue;
    const icon = typeof item.icon === 'string' && pngFromDataUrl(item.icon) ? item.icon : '';
    const createdAt = Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : 0;
    const updatedAt = Number.isFinite(Number(item.updatedAt)) ? Number(item.updatedAt) : createdAt;
    result.push({
      id: item.id,
      name: cleanName(item.name, target.host),
      url: target.url,
      origin: target.origin,
      host: target.host,
      icon,
      shortcutPath: typeof item.shortcutPath === 'string' ? item.shortcutPath.slice(0, 1024) : '',
      createdAt,
      updatedAt,
      bounds: normalizeBounds(item.bounds),
    });
    seenIds.add(item.id);
    seenUrls.add(target.url);
    if (result.length >= MAX_SITE_APPS) break;
  }
  return result;
}

function publicSiteApp(entry, openIds = new Set()) {
  return {
    id: entry.id,
    name: entry.name,
    url: entry.url,
    host: entry.host,
    icon: entry.icon || '',
    shortcut: !!entry.shortcutPath,
    open: openIds.has(entry.id),
    createdAt: entry.createdAt || 0,
    updatedAt: entry.updatedAt || 0,
  };
}

function saved(result) {
  return result === true || result?.ok === true;
}

function sameWindowsPath(a, b) {
  return String(a || '').replace(/\//g, '\\').toLowerCase() ===
    String(b || '').replace(/\//g, '\\').toLowerCase();
}

function createSiteApps({
  BrowserWindow,
  Menu = null,
  clipboard = null,
  session,
  shell,
  app,
  fs,
  nativeImage,
  getStore,
  storeWriter,
  getIcon = async () => '',
  launcherPath = () => process.execPath,
  fallbackIconPath = '',
  prepareContents = () => {},
  openInKinan = () => false,
  externalRequest = null,
  clearSiteData = async () => false,
  checkpointSiteData = async () => {},
  nativeText = key => key,
  userAgent = '',
  safeMode = false,
  // Called after an install or uninstall is saved, so every window's address bar can offer «open in app» (main.js).
  onChange = () => {},
  platform = process.platform,
  now = () => Date.now(),
  randomId = () => crypto.randomUUID().replace(/-/g, ''),
} = {}) {
  const windows = new Map();
  const pendingClears = new Map();

  const entries = () => normalizeSiteApps(getStore?.()?.siteApps);
  const find = id => entries().find(entry => entry.id === id) || null;
  const iconDirectory = () => path.join(app.getPath('userData'), 'site-apps');
  const iconFileFor = id => path.join(iconDirectory(), id + '.ico');

  function saveEntries(next, source) {
    if (safeMode) return false;
    const ok = saved(storeWriter.update({
      apply: store => { store.siteApps = normalizeSiteApps(next); },
      source,
    }));
    if (ok && source !== 'site-apps-bounds') { try { onChange(); } catch {} }
    return ok;
  }

  // The installed app for a page's origin, read once per saved list (the address bar asks for every tab).
  let indexFor = null, index = new Map();
  function appForUrl(value) {
    const raw = getStore?.()?.siteApps;
    if (raw !== indexFor) {
      indexFor = raw;
      index = new Map();
      for (const entry of entries()) if (!index.has(entry.origin)) index.set(entry.origin, entry.id);
    }
    const target = normalizeSiteAppUrl(typeof value === 'string' ? value : '');
    return target && index.has(target.origin) ? index.get(target.origin) : '';
  }

  function iconPng(entry) {
    let png = pngFromDataUrl(entry.icon);
    if (png && pngDimensions(png).width <= 256 && pngDimensions(png).height <= 256) return png;
    if (png && nativeImage) {
      try {
        const image = nativeImage.createFromBuffer(png);
        if (image && !image.isEmpty()) {
          const resized = image.resize({ width: 256, height: 256, quality: 'best' });
          const bytes = resized.toPNG?.();
          if (bytes?.length && pngDimensions(bytes)) return bytes;
        }
      } catch {}
    }
    if (fallbackIconPath) {
      try {
        const bytes = fs.readFileSync(fallbackIconPath);
        if (pngDimensions(bytes)) return bytes;
      } catch {}
    }
    return null;
  }

  function writeIconFile(entry) {
    const png = iconPng(entry);
    if (!png) return '';
    const ico = icoFromPng(png);
    if (!ico) return '';
    try {
      fs.mkdirSync(iconDirectory(), { recursive: true });
      const file = iconFileFor(entry.id);
      fs.writeFileSync(file, ico);
      return file;
    } catch { return ''; }
  }

  function shortcutIsOurs(file, entry) {
    if (!file || platform !== 'win32') return false;
    try {
      const link = shell.readShortcutLink(file);
      return link?.appUserModelId === appUserModelId(entry.id) ||
        (sameWindowsPath(link?.target, launcherPath()) &&
          String(link?.args || '').split(/\s+/).includes(ARG_PREFIX + entry.id));
    } catch { return false; }
  }

  function chooseShortcutPath(entry) {
    const desktop = app.getPath('desktop');
    const wanted = shortcutFileName(entry.name, entry.host);
    const stem = wanted.slice(0, -4);
    for (let index = 1; index <= 100; index++) {
      const file = path.join(desktop, index === 1 ? wanted : `${stem} (${index}).lnk`);
      if (entry.shortcutPath && sameWindowsPath(file, entry.shortcutPath)) return file;
      if (!fs.existsSync(file) || shortcutIsOurs(file, entry)) return file;
    }
    return '';
  }

  function writeShortcut(entry) {
    if (platform !== 'win32') return { ok: true, path: '', shortcut: false };
    const target = launcherPath();
    if (!target) return { ok: false, path: '', shortcut: false };
    const file = chooseShortcutPath(entry);
    if (!file) return { ok: false, path: '', shortcut: false };
    const icon = writeIconFile(entry) || target;
    try {
      const ok = shell.writeShortcutLink(file, fs.existsSync(file) ? 'update' : 'create', {
        target,
        cwd: path.dirname(target),
        args: ARG_PREFIX + entry.id,
        description: entry.name,
        icon,
        iconIndex: 0,
        appUserModelId: appUserModelId(entry.id),
      });
      return ok ? { ok: true, path: file, shortcut: true } : { ok: false, path: '', shortcut: false };
    } catch { return { ok: false, path: '', shortcut: false }; }
  }

  function removeFile(file) {
    if (!file) return true;
    try { fs.unlinkSync(file); return true; }
    catch (error) { return error?.code === 'ENOENT'; }
  }

  async function install(input = {}) {
    if (safeMode) return { ok: false, error: 'safe-mode' };
    const target = normalizeSiteAppUrl(input.url);
    if (!target) return { ok: false, error: 'invalid-url' };
    const current = entries();
    const existing = current.find(entry => entry.url === target.url) || null;
    if (!existing && current.length >= MAX_SITE_APPS) return { ok: false, error: 'limit' };

    let icon = typeof input.icon === 'string' && pngFromDataUrl(input.icon) ? input.icon : existing?.icon || '';
    if (!icon) {
      try {
        const fetched = await getIcon(target.url);
        if (typeof fetched === 'string' && pngFromDataUrl(fetched)) icon = fetched;
      } catch {}
    }

    const stamp = now();
    const entry = {
      id: existing?.id || randomId(),
      name: cleanName(input.name, existing?.name || target.host),
      url: target.url,
      origin: target.origin,
      host: target.host,
      icon,
      shortcutPath: existing?.shortcutPath || '',
      createdAt: existing?.createdAt || stamp,
      updatedAt: stamp,
      bounds: existing?.bounds || null,
    };
    if (!validId(entry.id)) return { ok: false, error: 'invalid-id' };

    const oldShortcut = entry.shortcutPath;
    const shortcut = writeShortcut(entry);
    if (!shortcut.ok) return { ok: false, error: 'shortcut-failed' };
    entry.shortcutPath = shortcut.path;

    const next = existing
      ? current.map(item => item.id === entry.id ? entry : item)
      : [...current, entry];
    if (!saveEntries(next, 'site-apps-install')) {
      if (shortcut.path && shortcut.path !== oldShortcut) removeFile(shortcut.path);
      return { ok: false, error: 'save-failed' };
    }
    pendingClears.delete(entry.origin);
    if (oldShortcut && shortcut.path && oldShortcut !== shortcut.path && shortcutIsOurs(oldShortcut, entry)) {
      removeFile(oldShortcut);
    }
    return {
      ok: true,
      existing: !!existing,
      shortcut: shortcut.shortcut,
      app: publicSiteApp(entry, new Set(windows.keys())),
    };
  }

  function windowIcon(entry) {
    if (!nativeImage) return undefined;
    try {
      if (entry.icon) {
        const image = nativeImage.createFromDataURL(entry.icon);
        if (image && !image.isEmpty()) return image;
      }
      const file = writeIconFile(entry);
      if (file) {
        const image = nativeImage.createFromPath(file);
        if (image && !image.isEmpty()) return image;
      }
      if (fallbackIconPath) {
        const image = nativeImage.createFromPath(fallbackIconPath);
        if (image && !image.isEmpty()) return image;
      }
    } catch {}
    return undefined;
  }

  function setWindowIdentity(win, entry) {
    try { win.setTitle(entry.name); } catch {}
    const icon = windowIcon(entry);
    if (icon) try { win.setIcon(icon); } catch {}
    if (platform === 'win32' && typeof win.setAppDetails === 'function') {
      const launcher = launcherPath();
      try {
        win.setAppDetails({
          appId: appUserModelId(entry.id),
          appIconPath: writeIconFile(entry) || launcher,
          appIconIndex: 0,
          relaunchCommand: '"' + launcher + '" ' + ARG_PREFIX + entry.id,
          relaunchDisplayName: entry.name,
        });
      } catch {}
    }
  }

  function isWebUrl(value) {
    return !!normalizeSiteAppUrl(value);
  }

  function requestExternal(win, wc, value, source) {
    if (!externalRequest) return false;
    try { return !!externalRequest(win, wc, value, source || wc.getURL()); }
    catch { return false; }
  }

  function attachWindow(win, entry, popup = false) {
    // The window's own colour follows its page (window-backing.js): what Windows' minimise animation shows.
    followPage(win);
    const wc = win.webContents;
    setWindowIdentity(win, entry);
    if (userAgent) try { wc.setUserAgent(userAgent); } catch {}
    try { prepareContents(wc, entry, win); } catch (error) { console.warn('Site app page preparation failed:', error.message); }

    wc.on('page-title-updated', (event, title) => {
      event.preventDefault();
      const pageTitle = cleanName(title, '');
      try { win.setTitle(pageTitle && pageTitle !== entry.name ? `${pageTitle} — ${entry.name}` : entry.name); } catch {}
    });

    wc.setWindowOpenHandler(details => {
      if (!isWebUrl(details.url)) {
        requestExternal(win, wc, details.url, wc.getURL());
        return { action: 'deny' };
      }
      if (['background-tab', 'foreground-tab'].includes(details.disposition)) {
        openInKinan(details.url);
        return { action: 'deny' };
      }
      return {
        action: 'allow',
        outlivesOpener: true,
        overrideBrowserWindowOptions: {
          title: entry.name,
          icon: windowIcon(entry),
          autoHideMenuBar: true,
          webPreferences: {
            preload: path.join(__dirname, 'page-preload.js'),
            session: session.defaultSession,
            contextIsolation: true,
            nodeIntegration: false,
            nodeIntegrationInSubFrames: false,
            nodeIntegrationInWorker: false,
            sandbox: true,
            webviewTag: false,
            plugins: true,
            spellcheck: true,
            autoplayPolicy: 'document-user-activation-required',
          },
        },
        createWindow: options => {
          // Owner 2026-12-12: hidden until it has painted (Electron's default would show it at once, white).
          const child = new BrowserWindow({ ...options, show: false });
          attachWindow(child, entry, true);
          showWhenPainted(child);
          return child.webContents;
        },
      };
    });

    const guardNavigation = (event, url) => {
      if (url === 'about:blank' || isWebUrl(url)) return;
      event.preventDefault();
      requestExternal(win, wc, url, wc.getURL());
    };
    wc.on('will-navigate', guardNavigation);
    wc.on('will-redirect', guardNavigation);

    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.isAutoRepeat) return;
      const key = String(input.key || '');
      if (input.alt && key === 'ArrowLeft' && wc.navigationHistory?.canGoBack()) {
        event.preventDefault(); wc.navigationHistory.goBack();
      } else if (input.alt && key === 'ArrowRight' && wc.navigationHistory?.canGoForward()) {
        event.preventDefault(); wc.navigationHistory.goForward();
      } else if ((input.control || input.meta) && !input.alt && /^r$/i.test(key)) {
        event.preventDefault(); wc.reload();
      } else if (key === 'F5') {
        event.preventDefault(); wc.reload();
      } else if ((input.control || input.meta) && input.shift && key === 'Enter') {
        event.preventDefault(); openInKinan(wc.getURL());
      } else if ((input.control || input.meta) && !input.alt && /^w$/i.test(key)) {
        event.preventDefault(); win.close();
      } else if (key === 'F11') {
        event.preventDefault(); win.setFullScreen(!win.isFullScreen());
      } else if (key === 'Escape' && win.isFullScreen()) {
        event.preventDefault(); win.setFullScreen(false);
      }
    });

    if (Menu) {
      wc.on('context-menu', (_event, params) => {
        const items = [];
        if (params.isEditable) {
          items.push(
            { label: nativeText('ctxUndo'), role: 'undo' },
            { label: nativeText('ctxRedo'), role: 'redo' },
            { type: 'separator' },
            { label: nativeText('ctxCut'), role: 'cut' },
            { label: nativeText('ctxCopy'), role: 'copy' },
            { label: nativeText('ctxPaste'), role: 'paste' },
            { label: nativeText('ctxSelectAll'), role: 'selectAll' },
          );
        } else {
          if (params.linkURL && isWebUrl(params.linkURL)) {
            items.push(
              { label: nativeText('siteAppsOpenLink'), click: () => void wc.loadURL(params.linkURL).catch(() => {}) },
              { label: nativeText('siteAppsOpenInKinan'), click: () => openInKinan(params.linkURL) },
              { label: nativeText('siteAppsCopyLink'), click: () => clipboard?.writeText?.(params.linkURL) },
              { type: 'separator' },
            );
          }
          if (params.selectionText) items.push({ label: nativeText('ctxCopy'), role: 'copy' }, { type: 'separator' });
          items.push(
            { label: nativeText('back'), enabled: !!wc.navigationHistory?.canGoBack(), click: () => wc.navigationHistory.goBack() },
            { label: nativeText('forward'), enabled: !!wc.navigationHistory?.canGoForward(), click: () => wc.navigationHistory.goForward() },
            { label: nativeText('reload'), click: () => wc.reload() },
            { type: 'separator' },
            { label: nativeText('siteAppsOpenInKinan'), click: () => openInKinan(wc.getURL()) },
          );
        }
        try { Menu.buildFromTemplate(items).popup({ window: win, x: params.x, y: params.y }); } catch {}
      });
    }

    if (!popup) {
      win.on('close', () => {
        if (safeMode || win.isDestroyed()) return;
        const bounds = normalizeBounds(win.getBounds());
        if (!bounds) return;
        const current = entries();
        if (!current.some(item => item.id === entry.id)) return;
        saveEntries(current.map(item => item.id === entry.id ? { ...item, bounds, updatedAt: now() } : item), 'site-apps-bounds');
      });
    }
  }

  function open(id) {
    if (safeMode) return { ok: false, error: 'safe-mode' };
    const entry = find(id);
    if (!entry) return { ok: false, error: 'not-found' };
    const existing = windows.get(entry.id);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
      return { ok: true, existing: true, app: publicSiteApp(entry, new Set(windows.keys())) };
    }

    const bounds = entry.bounds || { width: 1180, height: 820 };
    const win = new BrowserWindow({
      ...bounds,
      minWidth: 480,
      minHeight: 360,
      show: false,
      frame: true,
      title: entry.name,
      icon: windowIcon(entry),
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        preload: path.join(__dirname, 'page-preload.js'),
        session: session.defaultSession,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        nodeIntegrationInWorker: false,
        sandbox: true,
        webviewTag: false,
        plugins: true,
        spellcheck: true,
        autoplayPolicy: 'document-user-activation-required',
      },
    });
    windows.set(entry.id, win);
    attachWindow(win, entry, false);
    showWhenPainted(win);
    win.on('closed', () => { if (windows.get(entry.id) === win) windows.delete(entry.id); });
    void win.loadURL(entry.url).catch(error => {
      if (!/^ERR_(ABORTED|FAILED)$/.test(String(error?.code || ''))) {
        console.warn('Site app failed to load:', safeErrorCode(error?.code));
      }
      if (!win.isDestroyed()) win.show();
    });
    return { ok: true, existing: false, app: publicSiteApp(entry, new Set(windows.keys())) };
  }

  // Only the main process selects the origin. A newer install/uninstall for that
  // origin supersedes any outstanding retry, including a decision to keep data.
  async function finishClear(job) {
    const { origin, result } = job;
    job.token = null; // consume before awaiting, so a double submit cannot repeat a clear
    try {
      if (!result.dataCleared) result.dataCleared = !!(await clearSiteData(origin));
      if (result.dataCleared) {
        await checkpointSiteData();
        if (pendingClears.get(origin) === job) pendingClears.delete(origin);
        return result;
      }
    } catch { /* report the step that failed, without exposing native errors */ }
    const error = result.dataCleared ? 'checkpoint-failed' : 'data-clear-failed';
    const failed = { ...result, ok: false, error, origin };
    if (pendingClears.get(origin) !== job) return failed;
    const token = crypto.randomUUID();
    job.token = token;
    setTimeout(() => {
      if (pendingClears.get(origin)?.token === token) pendingClears.delete(origin);
    }, 5 * 60 * 1000).unref?.();
    return { ...failed, retryToken: token };
  }

  async function uninstall(id, options = {}) {
    if (safeMode) return { ok: false, error: 'safe-mode' };
    if (Object.hasOwn(options, 'retryToken')) {
      const job = [...pendingClears.values()].find(item => item.id === id && item.token &&
        item.token === options.retryToken && item.profile === options.profile);
      if (!job || options.deleteData !== true) return { ok: false, error: 'retry-unavailable' };
      return finishClear(job);
    }
    const entry = find(id);
    if (!entry) return { ok: false, error: 'not-found' };
    const next = entries().filter(item => item.id !== entry.id);
    if (!saveEntries(next, 'site-apps-uninstall')) return { ok: false, error: 'save-failed' };

    const win = windows.get(entry.id);
    if (win && !win.isDestroyed()) win.close();
    windows.delete(entry.id);

    let shortcutRemoved = true;
    let shortcutKept = false;
    if (entry.shortcutPath) {
      if (shortcutIsOurs(entry.shortcutPath, entry)) shortcutRemoved = removeFile(entry.shortcutPath);
      else if (fs.existsSync(entry.shortcutPath)) { shortcutRemoved = false; shortcutKept = true; }
    }
    removeFile(iconFileFor(entry.id));

    const result = { ok: true, uninstalled: true, shortcutRemoved, shortcutKept, dataCleared: false };
    if (!shortcutRemoved && !shortcutKept) {
      result.ok = false;
      result.error = 'shortcut-remove-failed';
    }
    pendingClears.delete(entry.origin);
    if (options.deleteData !== true) return result;
    const job = { id, origin: entry.origin, profile: options.profile, result };
    pendingClears.set(entry.origin, job);
    return finishClear(job);
  }

  function list() {
    const openIds = new Set([...windows.entries()].filter(([, win]) => win && !win.isDestroyed()).map(([id]) => id));
    return entries().map(entry => publicSiteApp(entry, openIds));
  }

  function launchArg(argv) {
    const id = parseSiteAppArg(argv);
    return id ? open(id) : { ok: false, error: 'no-site-app-arg' };
  }

  return { list, install, open, uninstall, launchArg, find, entries, appForUrl };
}

module.exports = {
  ARG_PREFIX,
  MAX_SITE_APPS,
  appUserModelId,
  cleanName,
  createSiteApps,
  icoFromPng,
  normalizeBounds,
  normalizeSiteAppUrl,
  normalizeSiteApps,
  parseSiteAppArg,
  pngDimensions,
  pngFromDataUrl,
  publicSiteApp,
  shortcutFileName,
  validId,
};
