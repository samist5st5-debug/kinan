'use strict';
// Visual audit for KINAN themes: runs the real Electron shell with a throwaway profile and captures the theme
// matrix (light, dark, surface tint none/soft/medium, high contrast, Arabic and English, customizer
// sections and settings). Computed contrast is covered by theme-contrast-runtime.js; this script is for judging
// the rendered result. Screenshots land in the OS temp folder, never in the repository.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const OUT = path.join(os.tmpdir(), 'kinan-theme-audit');
fs.mkdirSync(OUT, { recursive: true });
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-theme-audit-profile-'));
app.setPath('userData', userData);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
require('../electron/main.js');

const pause = ms => new Promise(r => setTimeout(r, ms));
let w;
const js = code => w.webContents.executeJavaScript(code, true);
async function waitFor(test, label, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await js(test)) return; } catch {}
    await pause(60);
  }
  throw Error('Timeout: ' + label);
}
async function shot(name) {
  await pause(450);
  const result = await w.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  const buffer = Buffer.from(result.data, 'base64');
  if (buffer.length < 2000) throw Error('empty capture: ' + name);
  fs.writeFileSync(path.join(OUT, name + '.png'), buffer);
  console.log('SHOT', name, buffer.length + ' bytes');
}
async function state(theme, lang, lookPatch, opts = {}) {
  const patch = JSON.stringify(lookPatch || {});
  await js(`(()=>{
    if(pref.language!==${JSON.stringify(lang)}) setLanguage(${JSON.stringify(lang)});
    setTheme(${JSON.stringify(theme)});
    Object.assign(pref.look, {tint:'soft'}, ${patch});
    pref.highContrast=${opts.highContrast ? 'true' : 'false'};
    save(); applyTheme(); kex.appearance(); render();
  })()`);
  await pause(600);
}
async function openCustomize(section) {
  await js(`kex.openCustomize(${JSON.stringify(section)})`);
  await waitFor(`Boolean(document.querySelector('#customizeModal .kx-customizer'))`, 'customizer');
  await pause(300);
  await js(`(()=>{document.querySelectorAll('#customizeModal .kx-group-toggle[aria-expanded="false"]').forEach(b=>b.click())})()`);
  await pause(300);
}
async function goHome() {
  await js(`$('home').click()`);
  await waitFor(`typeof homeActive==='function' && homeActive()`, 'home');
  await pause(500);
}
async function closeCustomize() {
  await js(`closeDialog()`);
  await pause(250);
}

(async () => {
  try {
    await app.whenReady();
    for (let n = 0; n < 400; n++) {
      w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().endsWith('/ui/index.html'));
      if (w) break;
      await pause(50);
    }
    if (!w) throw Error('shell window not found');
    w.setBounds({ x: 0, y: 0, width: 1440, height: 1000 });
    w.webContents.debugger.attach('1.3');
    await waitFor(`typeof browser!=='undefined' && !!browser.activeId && typeof kex!=='undefined'`, 'renderer ready');
    // Make the Home look populated enough to judge the theme.
    await js(`(()=>{pref.home.sections.tasks=true;pref.home.sections.league=true;pref.look.accent='violet';save();render();})()`);
    await pause(500);

    // Main theme matrix.
    await state('soft', 'ar', { accent: 'violet' });
    await shot('01-soft-ar-violet-home');
    await openCustomize('theme'); await shot('02-soft-ar-violet-customizer-theme'); await closeCustomize();

    await state('midnight', 'ar', { accent: 'violet' });
    await shot('03-midnight-ar-violet-home');
    await openCustomize('theme'); await shot('04-midnight-ar-violet-customizer-theme'); await closeCustomize();

    await state('soft', 'ar', { accent: 'violet', tint: 'medium' });
    await shot('05-tint-light-ar-violet-home');
    await openCustomize('theme'); await shot('06-tint-light-ar-violet-customizer-theme'); await closeCustomize();

    await state('midnight', 'ar', { accent: 'violet', tint: 'medium' });
    await shot('07-tint-black-ar-violet-home');

    await state('soft', 'ar', { accent: 'amber' });
    await shot('08-soft-ar-gold-home');
    await openCustomize('theme'); await shot('09-soft-ar-gold-customizer-theme'); await closeCustomize();

    await state('midnight', 'en', { accent: 'amber' });
    await shot('10-midnight-en-gold-home');

    await state('soft', 'en', { accent: 'violet' });
    await openCustomize('theme'); await shot('11-soft-en-violet-customizer-theme'); await closeCustomize();
    await js(`kex.openSettings('system')`); await waitFor(`Boolean(document.querySelector('.kx-settings-main'))`, 'settings'); await shot('12-soft-en-settings-system'); await closeCustomize();
    await goHome();

    await state('soft', 'ar', { accent: 'violet' }, { highContrast: true });
    await shot('13-soft-ar-high-contrast-home');
    await openCustomize('theme'); await shot('14-soft-ar-high-contrast-customizer'); await closeCustomize();

    await state('midnight', 'ar', { accent: 'violet' }, { highContrast: true });
    await shot('15-midnight-ar-high-contrast-home');

    // Surface tint in light and dark, and layout options.
    await state('soft', 'ar', { accent: 'violet', tint: 'none' });
    await openCustomize('theme'); await shot('16-tint-none-theme'); await closeCustomize();
    await state('soft', 'ar', { accent: 'violet', tint: 'medium' });
    await shot('17-tint-clear-home');
    await state('midnight', 'ar', { accent: 'violet', tint: 'medium' });
    await shot('18-tint-smoked-dark-home');

    await state('soft', 'en', { accent: 'violet', density: 'comfortable', radius: 'round' });
    await shot('19-soft-en-pill-comfortable-home');
    await openCustomize('layout'); await shot('20-soft-en-layout'); await closeCustomize();

    // Expanded customizer sections and the theme switch itself.
    await state('soft', 'ar', { accent: 'amber', density: 'normal', radius: 'soft' });
    await openCustomize('colors'); await shot('21-soft-ar-gold-colors'); await closeCustomize();
    await state('midnight', 'ar', { accent: 'violet' });
    await openCustomize('colors'); await shot('22-midnight-ar-violet-colors'); await closeCustomize();
    await state('soft', 'en', { accent: 'violet' });
    await openCustomize('cards'); await shot('23-soft-en-cards'); await closeCustomize();
    await state('soft', 'ar', { accent: 'violet', tint: 'medium' });
    await openCustomize('background'); await shot('24-tint-light-ar-background'); await closeCustomize();
    await js(`kex.openSettings('system')`); await waitFor(`Boolean(document.querySelector('.kx-settings-main'))`, 'tint settings light'); await shot('27-tint-light-settings'); await goHome();
    await state('midnight', 'ar', { accent: 'violet', tint: 'medium' });
    await js(`kex.openSettings('system')`); await waitFor(`Boolean(document.querySelector('.kx-settings-main'))`, 'tint settings black'); await shot('28-tint-black-settings'); await goHome();
    await state('midnight', 'ar', { accent: 'amber' });
    await openCustomize('theme'); await shot('25-midnight-ar-gold-theme-expanded'); await closeCustomize();
    await state('soft', 'ar', { accent: 'violet' });
    await openCustomize('theme'); await shot('26-soft-ar-violet-theme-expanded'); await closeCustomize();

    console.log('AUDIT DONE', OUT);
    app.exit(0);
  } catch (error) {
    console.error('AUDIT FAILED', error.stack);
    app.exit(1);
  }
})();
