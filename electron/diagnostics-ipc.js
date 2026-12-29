'use strict';
const {fileErrorCode}=require('./error-log.js');
// One exportable JSON diagnostic bundle (electron/diagnostics.js builds it).
// This module must not require Electron: main passes every native dependency in,
// as the other *-ipc.js modules do.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildDiagnostics, readLogTail } = require('./diagnostics.js');
const { runNetworkDiagnostics } = require('./network-diagnostics.js');

// The only feedback channel for now (0.9.105): the person's own mail app, to this fixed address.
const FEEDBACK_EMAIL = 'kinanbrowser@gmail.com';

function registerDiagnosticsIpc({handle, dialog, app, errorLog, services, getStore, getProfileInfo,
  version, profiles, nativeText, shell = null, fsModule = fs, osModule = os,
  sessionFetch = null, vpnState = null
}) {
  const settings = () => {
    const store = getStore() || {};
    return {
      language: store.language === 'en' ? 'en' : 'ar',
      startupMode: String(store.startupMode || 'restore'),
      newTabMode: String(store.newTabMode || 'google'),
      searchEngine: String(store.searchEngine || 'google'),
      adBlockEnabled: store.adBlockEnabled !== false,
      restoreLoginSessions: store.restoreLoginSessions !== false,
      autofillEnabled: store.autofillEnabled !== false,
      autoSavePasswords: store.autoSavePasswords !== false,
      floatingBrowserEnabled: store.floatingBrowserEnabled === true,
      updateFeedUrl: typeof store.updateFeedUrl === 'string' ? store.updateFeedUrl : '',
      updateAutoCheck: store.updateAutoCheck !== false
    };
  };
  const windows = () => {
    let count = 0, tabs = 0, privateWindows = 0;
    for (const profile of profiles?.values?.() || []) {
      if (!profile || profile.win?.isDestroyed?.()) continue;
      count++;
      if (profile.private) privateWindows++;
      if (Array.isArray(profile.tabs)) tabs += profile.tabs.length;
    }
    return { count, tabs, privateWindows };
  };
  const flags = () => process.argv
    .filter((arg) => arg.startsWith('--kinan-'))
    .map((arg) => arg.split('=')[0].slice(0, 120));
  const userDataPath = () => {
    try { const value = app.getPath?.('userData'); return typeof value === 'string' ? value : ''; }
    catch { return ''; }
  };
  const bundle = () => {
    let processMemoryMB = 0, processCount = 0;
    try {
      const metrics = app.getAppMetrics?.();
      if (Array.isArray(metrics)) {
        processCount = metrics.length;
        processMemoryMB = Math.round(metrics.reduce((sum, metric) => sum + (metric.memory?.workingSetSize || 0), 0) / 1024);
      }
    } catch {}
    let gpu = null;
    try { gpu = app.getGPUFeatureStatus?.() || null; } catch {}
    const infoValue = getProfileInfo?.();
    const info = infoValue && typeof infoValue === 'object' ? infoValue : {};
    const logPath = typeof errorLog?.file === 'string' ? errorLog.file : '';
    const logFiles = [logPath ? logPath + '.1' : '', logPath].filter(Boolean);
    const entries = readLogTail(logFiles);
    const homeValue = osModule.homedir?.();
    const home = typeof homeValue === 'string' ? homeValue : '';
    const cpus = osModule.cpus?.();
    const totalMemory = osModule.totalmem?.();
    const userData = userDataPath();
    return buildDiagnostics({
      app: { version, packaged: !!app.isPackaged, channel: process.env.KINAN_UPDATE_CHANNEL || 'stable' },
      runtime: {
        platform: process.platform, arch: process.arch, osRelease: osModule.release?.() || '',
        electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, v8: process.versions.v8,
        logicalProcessors: Array.isArray(cpus) ? cpus.length : 0,
        totalMemory: Number.isFinite(totalMemory) ? totalMemory : 0, processMemoryMB, processCount, gpu
      },
      profile: { ...info, path: userData ? path.join(userData, 'kinan-data.json') : '' },
      services: services?.list?.() || [],
      logs: { path: logPath, entries },
      settings: settings(),
      flags: flags(),
      windows: windows()
    }, { home, userData });
  };

  handle('diagnostics-export', async (p) => {
    if (!p || !p.win || p.win.isDestroyed()) return { status: 'failed' };
    let data;
    try { data = bundle(); }
    catch (error) { console.warn('Diagnostics bundle failed:', fileErrorCode(error)); return { status: 'failed' }; }
    const stamp = new Date().toISOString().slice(0, 10);
    let chosen;
    try {
      chosen = await dialog.showSaveDialog(p.win, {
        title: nativeText('diagnosticsExport'),
        defaultPath: path.join(app.getPath('downloads'), 'KINAN-Diagnostics-' + stamp + '.json'),
        filters: [{ name: 'JSON', extensions: ['json'] }]
      });
    } catch { return { status: 'failed' }; }
    if (!chosen || chosen.canceled || !chosen.filePath) return { status: 'cancelled' };
    try {
      await fsModule.promises.writeFile(chosen.filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
      // Shown, not opened, so the person can drag it into an email.
      try { shell?.showItemInFolder?.(chosen.filePath); } catch {}
      return { status: 'saved' };
    } catch (error) {
      console.warn('Diagnostics export failed:', fileErrorCode(error));
      return { status: 'failed' };
    }
  });

  // Why a site cannot open (feature 133): name resolution, the HTTPS certificate, the server's answer and the VPN
  // state read as it is, all in this window's own session so the check follows the same routing as browsing.
  // Read-only: nothing is written, in a private window either; only the site's origin is ever requested.
  handle('network-diagnostics', async (p, input) => {
    if (typeof sessionFetch !== 'function' || !p?.networkSession) return { ok: false, error: 'unavailable' };
    const ses = p.networkSession;
    return runNetworkDiagnostics({
      input: typeof input === 'string' ? input.slice(0, 2048) : '',
      session: ses,
      fetchImpl: sessionFetch,
      resolveHost: typeof ses.resolveHost === 'function' ? (host) => ses.resolveHost(host) : null,
      vpnState: typeof vpnState === 'function' ? () => vpnState(p) : null
    });
  });

  // Opens a new message in the default mail app. Nothing is attached or sent by KINAN; the subject names the version.
  handle('feedback-email', async () => {
    const mailto = 'mailto:' + FEEDBACK_EMAIL +
      '?subject=' + encodeURIComponent(String(nativeText('feedbackSubject') || '').replace('{n}', version)) +
      '&body=' + encodeURIComponent(String(nativeText('feedbackBody') || ''));
    try { await shell.openExternal(mailto); return { ok: true, email: FEEDBACK_EMAIL }; }
    catch { return { ok: false, email: FEEDBACK_EMAIL }; }
  });
}

module.exports = { registerDiagnosticsIpc };
