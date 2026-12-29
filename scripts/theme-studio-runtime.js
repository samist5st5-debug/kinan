'use strict';
// Theme Studio runtime: launches the real KINAN shell with a throwaway profile, imports a Theme Pack through the
// same renderer entry point the file dialog uses, checks the persisted theme/look and the rendered tokens, opens the
// studio in Arabic and English, adapts a Chrome manifest, and finally checks reset-to-default. Screenshots go to the
// OS temp folder. It never touches the user's profile and it never opens a file dialog.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const OUT = path.join(os.tmpdir(), 'kinan-theme-studio');
fs.mkdirSync(OUT, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-theme-studio-profile-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
require('../electron/main.js');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];
const exceptions = [];
let win;
const js = code => win.webContents.executeJavaScript(code, true);
function check(condition, message) {
  if (!condition) failures.push(message);
}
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
  const result = await win.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  const buffer = Buffer.from(result.data, 'base64');
  if (buffer.length < 2000) throw Error('empty capture: ' + name);
  fs.writeFileSync(path.join(OUT, name + '.png'), buffer);
  console.log('SHOT', name, buffer.length + ' bytes');
}
async function openCustomize(section = 'theme') {
  await js(`kex.openCustomize(${JSON.stringify(section)})`);
  await waitFor(`Boolean(document.querySelector('#customizeModal .kx-studio[data-kx-studio-page]'))`, 'Customize window');
  await pause(250);
  await js(`(()=>{document.querySelectorAll('#customizeModal .kx-group-toggle[aria-expanded="false"]').forEach(b=>b.click())})()`);
  await pause(250);
}

(async () => {
  try {
    await app.whenReady();
    for (let n = 0; n < 400; n++) {
      win = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().endsWith('/ui/index.html'));
      if (win) break;
      await pause(50);
    }
    if (!win) throw Error('shell window not found');
    win.setBounds({ x: 0, y: 0, width: 1440, height: 1000 });
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Runtime.enable');
    win.webContents.debugger.on('message', (_event, method, params) => {
      if (method === 'Runtime.exceptionThrown') exceptions.push(params?.exceptionDetails?.text || 'exception');
    });
    await waitFor(`typeof browser!=='undefined' && !!browser.activeId && typeof kex!=='undefined' && typeof KINAN_THEME_PACKS==='object'`, 'renderer ready');

    // The Customize window (feat/customize-studio): brightness lives in آ«Brightness & colorsآ», the ready-made
    // looks in آ«Themesآ» (آ«ط§ظ„ط³ظ…ط§طھآ»).
    await openCustomize('looks');
    check(await js(`activeModal==='kinan-customize'&&!document.querySelector('#customizeModal .modal .kx-studio-preview')&&!browser.tabs.some(t=>t.url==='kinan://customize')`), 'customization is the Customize window with no live preview, not a tab page');
    // A row of the list may show one line under its name: the section's current value (2026-11-25), never a description.
    // So it changes when the value does; the page head still has no subtitle.
    check(await js(`!document.querySelector('#customizeModal .kx-studio-head p')&&[...document.querySelectorAll('#customizeModal .kx-studio-nav small')].every(s=>s.parentElement.classList.contains('kx-custom-row-text')&&s.parentElement.querySelectorAll('small').length===1)`), 'section names carry no subtitle');
    const rowValue=()=>js(`document.querySelector('#customizeModal .kx-studio-nav [data-kx-custom="modes"] small')?.textContent`);
    const lightValue=await rowValue();await js(`setTheme('midnight')`);await pause(300);await openCustomize('looks');
    const darkValue=await rowValue();check(lightValue===await js(`t('kxThemeLight')`)&&darkValue===await js(`t('kxThemeDark')`), 'the line under a section name is its current value: '+lightValue+' / '+darkValue);
    await js(`setTheme('soft')`);await pause(300);await openCustomize('looks');
    // Toolbar (sami, 2026-11-18): Bars, then the Sidebar card (visibility and position, no on/off switch), then
    // Extensions; the old side panel ids open Toolbar. No subtitle, note or tip anywhere in the window.
    // sami, 2026-11-25: Bars, Sidebar and Toolbar (the icons) are three sections; the old ids open Toolbar or Sidebar.
    for (const [alias, title, group] of [['sidebar', 'kxStudioToolbar', 'kxIconsTitle'], ['toolbar', 'kxStudioToolbar', 'kxIconsTitle'], ['sidepanel', 'kxSidePanelTitle', 'kxSidePanelTitle'], ['side-panel', 'kxSidePanelTitle', 'kxSidePanelTitle'], ['quicksidebar', 'kxSidePanelTitle', 'kxSidePanelTitle']]) {
      await openCustomize(alias);
      // The page head: its parent's name above (kx-crumb), then the page's own title.
      check(await js(`document.querySelector('#customizeModal .kx-studio-head h2').lastChild.textContent===t('${title}')&&!!document.querySelector('#customizeModal .kx-studio-head .kx-crumb')?.textContent.trim()&&[...document.querySelectorAll('#customizeModal section.kx-group')].map(g=>g.dataset.kxGroup).join()==='${group}'`), alias + ' opens ' + title);
    }
    await openCustomize('sidepanel');
    check(await js(`document.querySelectorAll('#customizeModal [data-kx-sidebar-mode]').length===3&&document.querySelectorAll('#customizeModal [data-kx-sidebar-side]').length===2&&!document.querySelector('#customizeModal [data-kx-pref=sidebarVisible]')&&!!document.querySelector('#customizeModal [data-kx-studio-default="sidepanel"]')`), 'Sidebar: visibility and position, no on/off switch');
    await openCustomize('tabs');
    check(await js(`!document.querySelector('#customizeModal [data-kx-look-tabs],#customizeModal [data-kx-look-tab-gradient],#customizeModal [data-kx-look-radius]')&&!!document.querySelector('#customizeModal [data-kx-pref=tabSearchButton]')&&!!document.querySelector('#customizeModal [data-kx-action=tabs-side]')`), 'Tabs holds the behaviour and the position; corners live in Corners and spacing');
    await openCustomize('corners');
    check(await js(`!!document.querySelector('#customizeModal [data-kx-look-radius]')&&!!document.querySelector('#customizeModal [data-kx-look-density]')`), 'Corners and spacing');
    // Every option once: across all sections no pref key or look attribute is drawn twice, no two names repeat, and
    // there is no subtitle, note or tip.
    const audit = await js(`(()=>{const ids=[...document.querySelectorAll('#customizeModal .kx-studio-nav [data-kx-custom]')].map(b=>b.dataset.kxCustom),keys={},names={},extra=[];
      const txt=e=>e.textContent.replace(/\\s+/g,' ').trim();
      for(const id of ids){kex.openCustomize(id);const root=document.querySelector('#customizeModal .kx-studio-cards');
       (names[txt(document.querySelector('#customizeModal .kx-studio-head h2').lastChild)]??=[]).push(id);
       for(const e of root.querySelectorAll('.kx-head-title,.kx-toggle>span:first-child,.kx-seg-row>span:first-child,.kx-select>span:first-child,.kx-range>span:first-child,.kx-row-label'))(names[txt(e)]??=[]).push(id);
       for(const e of root.querySelectorAll('[data-kx-pref],[data-hb-visible],[data-kn-pref],[data-kx-toolbar-toggle]')){const a=[...e.attributes].find(x=>/^data-(kx-pref|hb-visible|kn-pref|kx-toolbar-toggle)$/.test(x.name));(keys[a.name+'='+a.value]??=new Set()).add(id)}
       for(const e of root.querySelectorAll('*'))for(const a of e.attributes)if(/^data-kx-(look|sidebar)-/.test(a.name))(keys[a.name]??=new Set()).add(id);
       if(root.querySelector('.kx-head-sub,.k-hint,.kx-hint-src,.kx-hint-pending,.kx-row-label small'))extra.push(id)}
      return{keys:Object.entries(keys).filter(([,v])=>v.size>1).map(([k])=>k),names:Object.entries(names).filter(([k,v])=>k&&v.length>1&&!(k===t('kxHomeColor')&&v.join()==='colors,background')).map(([k])=>k),extra}})()`);
    check(audit.keys.length === 0, 'an option is drawn in two sections: ' + audit.keys.join(', '));
    check(audit.names.length === 0, 'two sections, cards or options share a name: ' + audit.names.join(', '));
    check(audit.extra.length === 0, 'a subtitle, note or tip is in the Customize window: ' + audit.extra.join(', '));
    await openCustomize('modes');
    const switchState = await js(`(()=>{const nodes=[...document.querySelectorAll('#customizeModal [data-kx-theme]')];
     return{ids:nodes.map(n=>n.dataset.kxTheme)}})()`);
    check(switchState.ids.join(',') === 'soft,midnight,system', 'the theme switch must offer exactly the three brightnesses: ' + switchState.ids.join(','));
    // The three brightness buttons split the pill evenly: equal widths and no empty slot at either end.
    const fit = await js(`(()=>{const t=document.querySelector('#customizeModal .kx-mode-tiles').getBoundingClientRect();const b=[...document.querySelectorAll('#customizeModal .kx-mode-tiles .kx-mode-tile')].map(x=>x.getBoundingClientRect());
     const w=b.map(r=>r.width);return{spread:Math.max(...w)-Math.min(...w),left:Math.min(...b.map(r=>r.left))-t.left,right:t.right-Math.max(...b.map(r=>r.right))}})()`);
    check(fit.spread <= 1 && Math.abs(fit.left - fit.right) <= 2, 'the brightness tiles are not even and centred in their row: ' + JSON.stringify(fit));
    await openCustomize('modes');
    check(await js(`document.querySelector('#customizeModal [data-kx-custom="modes"]')?.getAttribute('aria-current')==='page'`), 'the Modes page is not marked current');
    await js(`setTheme('soft')`);
    // Surface tint: four choices in Colours (owner 2026-12-22), each writing look.tint, the data
    // attribute and the --tint-k that theme-system.css scales every surface by. Brightness is never touched.
    await openCustomize('colors');
    for (const [tint, k] of [['none', '0'], ['medium', '2.4'], ['strong', '5.5'], ['soft', '1']]) {
      await js(`document.querySelector('#customizeModal [data-kx-look-tint="${tint}"]').click()`);await pause(250);
      const tinted = await js(`(()=>({look:pref.look.tint,data:document.body.dataset.lookTint,k:getComputedStyle(document.body).getPropertyValue('--tint-k').trim(),dark:document.body.classList.contains('dark')}))()`);
      check(tinted.look === tint && tinted.data === tint && tinted.k === k, 'tint ' + tint + ' is not applied: ' + JSON.stringify(tinted));
      check(tinted.dark === false, 'tint ' + tint + ' changed the brightness');
    }
    await js(`setTheme('midnight')`);
    await pause(350);
    check(await js(`document.body.classList.contains('dark')`), 'dark brightness must apply');
    await js(`setTheme('soft')`);
    await pause(300);
    // Colors page (2026-11-25): the eight gradient chips plus custom, then KINAN's gradient picker and My gradients.
    await js(`kex.openCustomize('colors')`);await pause(300);
    const chips = await js(`[...document.querySelectorAll('#customizeModal .kx-gchip')].map(b=>({id:b.dataset.kxLookAccent,bg:getComputedStyle(b.querySelector('.kx-gchip-dot')).backgroundImage}))`);
    check(chips.map(x => x.id).join(',') === 'firstLight,astroDawn,sunsetFire,afternoonGold,goldenHour,midnight,duskViolet,highNoon,steelSky,emberRose,violetNight,cottonCandy,meadow,lagoon,graphiteMist,goldenTan,plum,fairRosy,olive,periwinkle,duskSky,asilGold,custom', 'colors page must show the eight colors, the light ones, the greys, black and custom: ' + chips.map(x => x.id));
    check(chips.filter(x => x.id !== 'custom').every(x => /linear-gradient/.test(x.bg)), 'every colour chip shows its gradient');
    check(await js(`(()=>{const l=pref.look,d=document.body.dataset;return l.accentGradient===true&&!('tabGradient' in l)&&l.loadingGradient===true&&d.lookAccentGradient==='true'})()`),'gradients must default on');
    // The picker holds the points of the colour in use: three for a ready one, so a new dot starts from the custom chip.
    check(await js(`document.querySelectorAll('#customizeModal .kx-grad-dot').length===KINAN_THEME.SETS[pref.look.accent].stops.length`), 'a ready colour loads its points into the picker');
    await js(`document.querySelector('#customizeModal [data-kx-look-accent="custom"]').click()`);await pause(300);
    await js(`document.querySelector('#customizeModal [data-kx-grad-op="add"]').click()`);await pause(200);
    check(await js(`pref.look.accent==='custom'&&pref.look.customGradient.length===2&&document.querySelectorAll('#customizeModal .kx-grad-dot').length===2&&!!document.body.style.getPropertyValue('--hue-b')`), 'adding a dot makes a two-colour custom gradient and recolours the shell');
    await js(`document.querySelector('#customizeModal [data-kx-grad-op="save"]').click()`);await pause(300);
    check(await js(`pref.look.savedGradients.length>=1&&!!document.querySelector('#customizeModal [data-kx-grad-saved]')`), 'the gradient is kept in My gradients');
    await shot('04-colors-page');
    await js(`document.querySelector('#customizeModal [data-kx-look-accent="duskViolet"]').click()`);await pause(200);
    const bars = () => js(`(()=>{const cs=e=>getComputedStyle(e),a=c=>{const m=c.match(/[\\d.]+/g)||[];return m.length>3?+m[3]:1};
      const tab=document.querySelector('.tabstrip .tab.current'),other=document.querySelector('.tabstrip .tab:not(.current)'),r=tab.getBoundingClientRect();
      return{strip:cs(document.querySelector('.tabstrip')).boxShadow,nav:a(cs(document.querySelector('.navigation')).backgroundColor),
        cur:a(cs(tab).backgroundColor),other:other?a(cs(other).backgroundColor):null,otherBorder:other?cs(other).borderTopWidth:null,
        bm:a(cs(document.querySelector('.bookmark-bar')).backgroundColor),w:Math.round(r.width),h:Math.round(r.height),radius:cs(tab).borderTopLeftRadius}})()`);
    await js(`kinan.newTab()`);await pause(800);
    // Owner 2026-12-21: «بدون» keeps the windows and surfaces neutral while the bars wear the set's soft colour (a wash set and
    // a set with its own sky); «خفيفة» and «قوية» add colour to both, step by step. Read on real pixels: the most common colour
    // of the top bars, and a probe painted with the menus' surface token.
    const barColour = async () => {
      const r = await js(`(()=>{const b=document.getElementById('browserChrome').getBoundingClientRect();return{x:Math.round(b.left),y:Math.round(b.top),width:Math.round(b.width),height:Math.round(b.height)}})()`);
      const img = await win.webContents.capturePage(r), bmp = img.toBitmap(), seen = new Map();
      for (let i = 0; i < bmp.length; i += 4) { const key = bmp[i + 2] + ',' + bmp[i + 1] + ',' + bmp[i]; seen.set(key, (seen.get(key) || 0) + 1); }
      const rgb = [...seen.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
      return { rgb, spread: Math.max(...rgb) - Math.min(...rgb) };
    };
    const surfaceColour = async () => {
      await js(`(()=>{let p=document.getElementById('kxTintProbe');if(!p){p=document.createElement('div');p.id='kxTintProbe';document.body.appendChild(p)}
        p.style.cssText='position:fixed;left:0;top:300px;width:40px;height:40px;z-index:2147483647;background:var(--surface)';return 1})()`);await pause(120);
      const img = await win.webContents.capturePage({ x: 10, y: 310, width: 20, height: 20 }), bmp = img.toBitmap();
      const rgb = [bmp[2], bmp[1], bmp[0]];
      return { rgb, spread: Math.max(...rgb) - Math.min(...rgb) };
    };
    for (const accent of ['duskViolet', 'duskSky']) {
      const seen = {};
      for (const tint of ['none', 'soft', 'medium', 'strong']) {
        await js(`pref.look.accent='${accent}';pref.look.tint='${tint}';save();applyTheme()`);await pause(350);
        seen[tint] = { bar: await barColour(), surface: await surfaceColour() };
      }
      check(seen.none.bar.spread >= 5, 'tint «none» must still colour the bars of ' + accent + ': ' + JSON.stringify(seen.none.bar));
      check(seen.none.surface.spread <= 1, 'tint «none» must keep the surfaces neutral for ' + accent + ': ' + JSON.stringify(seen.none.surface));
      check(seen.soft.bar.spread > seen.none.bar.spread && seen.medium.bar.spread > seen.soft.bar.spread && seen.strong.bar.spread > seen.medium.bar.spread, 'each level adds colour to the bars of ' + accent + ': ' + JSON.stringify(seen));
      check(seen.soft.surface.spread >= seen.none.surface.spread && seen.strong.surface.spread > seen.soft.surface.spread, 'the levels add colour to the surfaces of ' + accent + ': ' + JSON.stringify(seen));
    }
    await js(`document.getElementById('kxTintProbe')?.remove()`);
    await js(`pref.look.accent='duskViolet';save();applyTheme()`);await pause(200);
    await js(`pref.look.tint='none';save();applyTheme()`);await pause(250);
    const solidBars = await bars();
    // Design v2 «ب» (sami, 2026-11-23): the bars are one surface, so no line under the tab row.
    check(!/inset/.test(solidBars.strip), 'single-surface bars draw no line under the tab row: ' + solidBars.strip);
    await js(`pref.look.tint='strong';save();applyTheme()`);await pause(350);
    const tintBars = await bars();
    check(tintBars.w === solidBars.w && tintBars.h === solidBars.h, 'the surface tint changed the tab size: ' + JSON.stringify([solidBars, tintBars]));
    await js(`pref.look.tint='soft';save();applyTheme()`);await pause(200);

    // Settings offers the same three brightness choices as Customize.
    await js(`closeDialog()`);
    await js(`kex.openSettings('appearance')`);
    await waitFor(`Boolean(document.querySelector('#settingsView [data-kx-action="customize"]'))`, 'Settings > Appearance');
    const settingsPage = await js(`(()=>({
     controls:document.querySelectorAll('#settingsView [data-kx-theme]').length,
     tab:!!document.querySelector('[data-kx-section="appearance"]')}))()`);
    check(settingsPage.controls === 3, 'Settings > Appearance shows three brightness choices');
    check(settingsPage.tab, 'Appearance is missing from the settings navigation');
    await shot('00-settings-appearance');
    // The shortcut opens the same Customize window as Home's button, over the browser (never a tab, never in Settings).
    await js(`document.querySelector('#settingsView [data-kx-action="customize"]').click()`);
    await waitFor(`activeModal==='kinan-customize'&&Boolean(document.querySelector('#customizeModal .kx-studio'))`, 'Settings shortcut opens Customize');
    check(await js(`!document.querySelector('#settingsView .kx-studio')&&!browser.tabs.some(t=>t.url==='kinan://customize')`), 'the Settings shortcut must open the Customize window, not a page');
    await js(`closeDialog()`);
    await js(`kex.openSettings('profile')`);
    await pause(300);

    // The shared model is loaded in the real shell and the studio is visible only inside Appearance.
    check(await js(`typeof KINAN_THEME_PACKS.normalize==='function' && typeof KINAN_THEME_PACKS.parse==='function'`), 'theme pack API missing');
    await openCustomize('studio');
    check(await js(`Boolean(document.querySelector('#customizeModal [data-kx-action="theme-import"]'))`), 'import button missing');
    check(await js(`Boolean(document.querySelector('#customizeModal [data-kx-action="theme-export"]'))`), 'export button missing');
    check(await js(`document.querySelector('#customizeModal .kx-theme-studio-actions')?.closest('.kx-group')?.querySelector('h3')?.textContent.trim().length>0`), 'studio group missing');

    // Apply a dark pack with a separate seed/accent pair through the same path used after a file import.
    const pack = await js(`KINAN_THEME_PACKS.normalize({schemaVersion:1,id:'qa-ocean',name:{ar:'ظ…ط­ظٹط· ظ„ظٹظ„ظٹ',en:'Ocean night'},
     theme:'midnight',colors:{seed:'#102A43',accent:'#2CB1BC'},look:{density:'compact',radius:'round',tabs:'pill'},source:'kinan'})`);
    check(!!pack, 'runtime pack failed to normalize');
    const applied = await js(`kex.applyThemePack(${JSON.stringify(pack)},{notify:false})`);
    check(applied === true, 'applyThemePack refused a valid pack');
    await pause(500);
    const state = await js(`(()=>({
     theme:pref.theme,seed:pref.look.customColor,accent:pref.look.customAccent,accentChoice:pref.look.accent,
     density:pref.look.density,radius:pref.look.radius,tabs:pref.look.tabs,
     themeName:pref.look.themeName,dark:document.body.classList.contains('dark'),
     seedVar:getComputedStyle(document.body).getPropertyValue('--seed').trim(),
     accentVar:getComputedStyle(document.body).getPropertyValue('--accent-base').trim(),
     densityData:document.body.dataset.lookDensity,radiusData:document.body.dataset.lookRadius,
     saved:(()=>{try{const p=JSON.parse(localStorage.getItem('kinan-home-v1'));return{theme:p.theme,custom:p.look.customColor,accent:p.look.customAccent,themeName:p.look.themeName}}catch{return null}})()
    }))()`);
    check(state.theme === 'midnight', 'theme not applied: ' + state.theme);
    check(state.accentChoice === 'custom', 'accent did not switch to custom');
    // Only the accent travels: the pack's seed is not a surface colour any more, so the stored custom colour and
    // both rendered tokens are the accent and the fixed neutral seed.
    check(state.seed === '#102a43' && state.accent === '#2cb1bc', 'the pack seed and accent were not stored');
    check(state.density === 'compact' && state.radius === 'round', 'look options not applied');
    check(state.tabs === undefined, 'unexpected tabs key');
    check(state.dark === true, 'dark class not applied');
    check(state.seedVar.toLowerCase() === '#102a43' && state.accentVar.toLowerCase() === '#2cb1bc', 'tokens not rendered');
    check(state.densityData === 'compact' && state.radiusData === 'round', 'look data attributes not rendered');
    check(state.themeName === 'ظ…ط­ظٹط· ظ„ظٹظ„ظٹ', 'imported name not kept: ' + state.themeName);
    check(state.saved?.theme === 'midnight' && state.saved?.custom === '#102a43' && state.saved?.accent === '#2cb1bc', 'pack not saved to the local profile');

    // The studio shows the imported name and stays readable in Arabic; then switch to English without losing it.
    await openCustomize('studio');
    check(await js(`document.querySelector('#customizeModal .kx-theme-last')?.textContent.includes('ظ…ط­ظٹط· ظ„ظٹظ„ظٹ')`), 'last imported name not shown');
    await shot('01-studio-ar-imported');
    await js(`setLanguage('en')`);
    await pause(350);
    await openCustomize('studio');
    check(await js(`document.querySelector('#customizeModal .kx-theme-last')?.textContent.includes('ظ…ط­ظٹط· ظ„ظٹظ„ظٹ')`), 'last imported name lost in English');
    await shot('02-studio-en-imported');

    // A Chrome manifest produces a valid pack at runtime; the renderer applies it like any other theme.
    const chromePack = await js(`KINAN_THEME_PACKS.fromChrome({manifest_version:3,name:'Paper light',theme:{colors:{frame:[248,248,246],toolbar:[240,240,238]}}})`);
    check(!!chromePack, 'Chrome manifest adaptation failed at runtime');
    const chromeApplied = await js(`kex.applyThemePack(${JSON.stringify(chromePack)},{notify:false,format:'chrome'})`);
    check(chromeApplied === true, 'Chrome pack refused');
    await pause(400);
    check(await js(`pref.theme==='soft' && document.body.classList.contains('dark')===false`), 'Chrome light theme did not select the light theme');

    // Export round-trip in the renderer: state â†’ pack â†’ JSON â†’ pack.
    const roundtrip = await js(`(()=>{
     const pack=KINAN_THEME_PACKS.fromState({theme:pref.theme,look:pref.look,name:{ar:'ط«ظٹظ… ط§ظ„ط§ط®طھط¨ط§ط±',en:'Test theme'}});
     const parsed=KINAN_THEME_PACKS.parse(KINAN_THEME_PACKS.toJson(pack));
     return{ok:parsed.ok,theme:parsed.pack?.theme,seed:parsed.pack?.colors.seed,accent:parsed.pack?.colors.accent};
    })()`);
    check(roundtrip.ok && roundtrip.theme === 'soft' && /^#[0-9a-f]{6}$/.test(roundtrip.seed) && /^#[0-9a-f]{6}$/.test(roundtrip.accent), 'export round-trip failed');

    // Reset appearance keeps the reset path honest: no imported accent or name survives.
    // My themes: the current look saved under a name comes back after other changes, and can be deleted.
    await openCustomize('studio');
    await js(`(()=>{document.getElementById('kxStudioName').value='ط³ظ…ط© ط§ظ„ط§ط®طھط¨ط§ط±';document.querySelector('#customizeModal [data-kx-action="theme-save"]').click()})()`);
    await pause(400);
    const saved = await js(`(()=>({n:pref.savedThemes.length,name:pref.savedThemes[0]?.name,theme:pref.savedThemes[0]?.theme,rows:document.querySelectorAll('#customizeModal .kx-saved-theme').length,stored:JSON.parse(localStorage.getItem('kinan-home-v1')).savedThemes?.length}))()`);
    check(saved.n === 1 && saved.name === 'ط³ظ…ط© ط§ظ„ط§ط®طھط¨ط§ط±' && saved.rows === 1 && saved.stored === 1, 'saving the current look failed: ' + JSON.stringify(saved));
    const before = await js(`JSON.stringify({theme:pref.theme,accent:pref.look.accent})`);
    await js(`setTheme(pref.theme==='soft'?'midnight':'soft')`);await pause(250);
    await openCustomize('studio');
    await js(`document.querySelector('#customizeModal [data-kx-action="studio-apply"]').click()`);await pause(500);
    check(await js(`JSON.stringify({theme:pref.theme,accent:pref.look.accent})`) === before, 'applying a saved theme did not restore it');
    await shot('03a-my-themes');
    await js(`document.querySelector('#customizeModal [data-kx-action="studio-delete"]').click()`);await pause(400);
    check(await js(`pref.savedThemes.length===0&&!document.querySelector('#customizeModal .kx-saved-theme')`), 'deleting a saved theme failed');
    // An empty name is refused.
    await js(`(()=>{document.getElementById('kxStudioName').value='   ';document.querySelector('#customizeModal [data-kx-action="theme-save"]').click()})()`);await pause(250);
    check(await js(`pref.savedThemes.length===0`), 'an empty theme name was saved');

    // Reset asks for a second press, then returns every look option to its default.
    await openCustomize('reset');
    await js(`document.querySelector('#customizeModal [data-kx-action="reset-appearance-ask"]').click()`);
    await pause(200);
    check(await js(`document.querySelector('#customizeModal [data-kx-action="reset-appearance-ask"]').dataset.kxArmed==='1'`), 'the first press must only arm the reset');
    await js(`document.querySelector('#customizeModal [data-kx-action="reset-appearance-ask"]').click()`);
    await pause(600);
    const reset = await js(`(()=>({theme:pref.theme,accent:pref.look.accent,customAccent:pref.look.customAccent,name:pref.look.themeName}))()`);
    check(reset.theme === 'soft' && reset.accent === 'firstLight' && reset.customAccent === '' && reset.name === '', 'reset did not clear the imported look');
    await shot('03-studio-after-reset');
    await js(`closeDialog()`);

    check(exceptions.length === 0, 'renderer exceptions: ' + exceptions.join('; '));
    if (failures.length) throw Error(failures.join('\n'));
    console.log('PASS theme studio: pack applied, persisted, rendered, exported, Chrome theme adapted, reset clean. Screenshots in ' + OUT);
    app.exit(0);
  } catch (error) {
    console.error('THEME STUDIO FAILED', error.stack);
    app.exit(1);
  }
})();
