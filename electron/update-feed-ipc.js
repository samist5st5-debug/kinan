'use strict';
// Signed HTTPS update feed (settings > system), the only update path. A channel never touches the
// network unless the window really asked for it (userInitiated), so the private
// behaviour contract and a reloaded UI cannot start a download by accident.
const { spawn } = require('node:child_process');
const { fileErrorCode } = require('./error-log.js');
const path = require('node:path');
const { createUpdateService } = require('./update-service.js');

// The installer must update the copy that is running. A per-machine copy (Program Files, installed for all
// users) gets no mode switch: electron-builder's silent upgrade finds that installation and elevates through UAC.
// Forcing /currentuser there installed a second, per-user copy while every shortcut kept starting the old one.
// relaunch adds --force-run: the installer starts KINAN again when it is done (the update button), while an
// install that runs because KINAN was closed leaves it closed.
function installerArgs(execPath = process.execPath, env = process.env, { relaunch = false } = {}) {
  const exe = path.win32.resolve(String(execPath || '')).toLowerCase();
  const roots = [env.ProgramW6432, env.ProgramFiles, env['ProgramFiles(x86)']]
    .filter(Boolean).map((dir) => path.win32.resolve(String(dir)).toLowerCase() + '\\');
  const perMachine = roots.some((root) => exe.startsWith(root));
  const args = perMachine ? ['/S', '--updated'] : ['/S', '/currentuser', '--updated'];
  return relaunch ? [...args, '--force-run'] : args;
}

function registerUpdateFeedIpc({handle, dialog, app, profiles, nativeText, fetchImpl,
  userData, publicKeyFile, currentVersion, safeMode = false, autoCheck = true,
  channel = 'stable', getFeedUrl, allowFile = false, allowLocal = false,
  updateServiceFactory = createUpdateService, setIntervalImpl = setInterval, clearIntervalImpl = clearInterval,
  setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout,
  getAutoUpdate = () => false, NotificationImpl = null, powerMonitor = null, execFileImpl = spawn, execPath = process.execPath, env = process.env,
  onRelaunch = null, prepareRelaunch = null, releaseRelaunch = null
}) {
  // Chrome-style updates (0.9.76): a background check that finds a newer release downloads and verifies it
  // without asking, the toolbar shows an update button, Windows shows one notice per version, and the
  // verified installer runs when KINAN closes. Settings > System can turn the automatic download off.
  const autoOn = () => { try { return getAutoUpdate() !== false; } catch { return false; } };
  let notifiedVersion = '', installing = false;
  const decorate = (state) => ({ ...state, auto: autoOn() });
  const notify = (state) => {
    state = decorate(state);
    for (const profile of profiles?.values?.() || []) {
      try {
        if (!profile?.win?.isDestroyed?.() && !profile.win.webContents.isDestroyed()) {
          profile.win.webContents.send('kinan:update-feed-state', state);
        }
      } catch {}
    }
  };
  const service = updateServiceFactory({
    currentVersion, channel, getFeedUrl, fetchImpl, userData, publicKeyFile,
    allowFile, allowLocal, safeMode, onState: notify
  });
  const reply = (value) => ({ ok: true, state: decorate(value) });
  const failure = (error, value) => ({ ok: false, error: String(error || 'update-feed-error'), state: decorate(value || service.state()) });
  const requested = (options) => !!options && options.userInitiated === true;
  const invalid = () => failure('update-feed-user-initiated');

  handle('update-feed-state', () => decorate(service.state()));

  handle('update-feed-check', async (p, options) => {
    if (!requested(options)) return invalid();
    const state = await service.check({ userInitiated: true });
    return state?.phase === 'available' ? reply(state) : failure(state?.error || 'update-feed-error', state);
  });

  handle('update-feed-download', async (p, options) => {
    if (!requested(options)) return invalid();
    const state = await service.download();
    return state?.phase === 'ready' ? reply(state) : failure(state?.error || 'update-feed-download', state);
  });

  handle('update-feed-cancel', (p, options) => {
    if (!requested(options)) return invalid();
    return reply(service.cancel());
  });

  // The installer waits for KINAN to exit before it writes anything (installer.nsh, customCheckAppRunning):
  // it is started first and KINAN quits after it, so it is never left waiting on a window that stays open.
  const launch = (file, { relaunch = false } = {}) => new Promise(resolve => {
    try {
      // A detached installer waits for KINAN to exit. Spawn success is asynchronous.
      const child = execFileImpl(file, installerArgs(execPath, env, { relaunch }), { shell: false, detached: true, stdio: 'ignore' });
      child.once('error', error => {
        console.warn('Update installer did not start:', fileErrorCode(error));
        resolve(false);
      });
      child.once('spawn', () => { child.unref?.(); resolve(true); });
    } catch (error) {
      console.warn('Update installer could not be started:', fileErrorCode(error));
      resolve(false);
    }
  });

  handle('update-feed-install', async (p, options) => {
    if (!requested(options)) return invalid();
    if (!p?.win || p.win.isDestroyed()) return failure('update-feed-window');
    if (installing || quitHandled) return failure('update-feed-install');
    installing = true;
    let started = false, prepared = false;
    try {
      const candidate = await service.verifiedInstaller();
      if (!candidate) return failure('update-feed-unverified');
      const version = candidate.version;
      // The update card's "Install update" already is the user's yes (hark/update-progress): no second question.
      // The toolbar button and Settings still ask here.
      const answer = options.confirmed === true ? { response: 0 } : await dialog.showMessageBox(p.win, {
        type: 'question',
        title: nativeText('kxUpdates'),
        message: nativeText('kxUpdateConfirmMessage').replace('{v}', version),
        detail: nativeText('kxUpdateConfirmDetail'),
        buttons: [nativeText('kxUpdateInstall'), nativeText('cancel')],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      });
      if (!answer || answer.response !== 0) return failure('update-feed-cancelled', service.state());
      // Consent belongs to this staging operation, not a path that another update could reuse.
      const again = await service.verifiedInstaller();
      if (again !== candidate) return failure('update-feed-unverified', service.state());
      // Checkpoint ownership must be safe before spawning the detached installer.
      // Preparation holds ingress through spawn; failed launch releases it.
      if (prepareRelaunch && !prepareRelaunch()) return failure('update-feed-install', service.state());
      prepared = !!prepareRelaunch;
      if (!await launch(again.file, { relaunch: true })) return failure('update-feed-install', service.state());
      started = true;
      onRelaunch?.();
      setTimeoutImpl(() => app.quit(), 800).unref?.();
      return reply(service.state());
    } finally {
      if (!started) { installing = false; if (prepared) releaseRelaunch?.(); }
    }
  });

  // Check in the background after startup and then every six hours. The result
  // is pushed to an open Settings page; no window is opened or focused.
  // One Windows notice per downloaded version; clicking it brings the KINAN window forward.
  const announce = (state) => {
    const version = state?.available?.version || '';
    if (!version || version === notifiedVersion) return;
    notifiedVersion = version;
    // A focused KINAN window shows its own notice in the theme's colours (ui/app-boot.js), so Windows stays quiet then.
    try {
      for (const profile of profiles?.values?.() || []) { if (!profile?.win?.isDestroyed?.() && profile.win.isFocused?.()) return; }
    } catch {}
    try {
      if (!NotificationImpl || (typeof NotificationImpl.isSupported === 'function' && !NotificationImpl.isSupported())) return;
      const notice = new NotificationImpl({
        title: nativeText('kxUpdateReadyTitle').replace('{v}', version),
        body: nativeText('kxUpdateReadyBody'),
        silent: true
      });
      notice.on?.('click', () => {
        for (const profile of profiles?.values?.() || []) {
          try { if (!profile?.win?.isDestroyed?.()) { if (profile.win.isMinimized?.()) profile.win.restore(); profile.win.focus(); break; } } catch {}
        }
      });
      notice.show();
    } catch (error) { console.warn('Update notice could not be shown:', fileErrorCode(error)); }
  };

  // A background check never repeats a download that is already verified on disk, and only downloads by
  // itself while the automatic download is on.
  // A failed check (offline, or the network came back after sleep) is tried again in 30 minutes, not 6 hours.
  let retryTimer = null;
  const soon = (ms) => {
    if (retryTimer || safeMode || !autoCheck) return;
    retryTimer = setTimeoutImpl(() => { retryTimer = null; void backgroundCheck(); }, ms);
    retryTimer?.unref?.();
  };
  async function backgroundCheck() {
    const before = service.state();
    if (before.phase === 'ready' || before.phase === 'downloading') return before;
    const state = await service.check({ userInitiated: false });
    if (state?.phase === 'error' && state?.error !== 'update-feed-older') soon(30 * 60 * 1000);
    if (state?.phase !== 'available' || !autoOn()) return state;
    const done = await service.download();
    if (done?.phase === 'ready') announce(done);
    return done;
  }

  // When KINAN closes with a verified update waiting, the installer runs then (Chrome's "update on restart").
  // will-quit is held once while the file is checked again; the installer then waits for KINAN to exit.
  let quitHandled = false;
  const onWillQuit = (event) => {
    if (quitHandled || installing || safeMode || !autoOn() || service.state().phase !== 'ready') return;
    quitHandled = true;
    event?.preventDefault?.();
    Promise.resolve(service.verifiedInstaller()).catch(() => null)
      .then((candidate) => candidate ? launch(candidate.file) : false)
      .finally(() => app.quit());
  };

  let startupTimer = null, repeatTimer = null;
  if (autoCheck && !safeMode) {
    startupTimer = setTimeoutImpl(() => { void backgroundCheck(); }, 20000);
    startupTimer?.unref?.();
    repeatTimer = setIntervalImpl(() => { void backgroundCheck(); }, 6 * 60 * 60 * 1000);
    repeatTimer?.unref?.();
  }
  if (!safeMode) app?.on?.('will-quit', onWillQuit);
  // Waking the PC checks again a minute later (the network needs a moment to come back).
  const onResume = () => soon(60 * 1000);
  if (autoCheck && !safeMode) powerMonitor?.on?.('resume', onResume);
  return {
    service,
    backgroundCheck,
    stop: () => {
      app?.removeListener?.('will-quit', onWillQuit);
      powerMonitor?.removeListener?.('resume', onResume);
      if (retryTimer) { clearTimeoutImpl(retryTimer); retryTimer = null; }
      if (startupTimer) { clearTimeoutImpl(startupTimer); startupTimer = null; }
      if (repeatTimer) { clearIntervalImpl(repeatTimer); repeatTimer = null; }
    }
  };
}

module.exports = { registerUpdateFeedIpc, installerArgs };
