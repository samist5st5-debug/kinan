'use strict';
// Theme matrix: each of the eight accents, in light and in dark, with the surface tint at its two ends (the default soft tint runs in the later states).
// For each state the real shell is painted and the text of the tabs, the address field and the bookmarks bar is
// measured against what is actually behind it on screen (the captured pixels).
// Text must reach 4.5:1 (WCAG AA). Runs with a throwaway profile.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-theme-matrix-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
// A window covered by another one stops painting on Windows: pixel reads then return the previous frame.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');
require('../electron/main.js');

const pause = ms => new Promise(r => setTimeout(r, ms));
const MIN = 4.5;
const TARGETS = {
  // The strip's tabs are icon tiles (no name) since the Zen redesign: the current tab's name is read in the side list.
  currentTab: '#verticalTabs .tab.current .tabname',
  address: '#address',
  bookmarks: '#bookmarkBar :is(button,a,span):not([hidden])'
};
// Icons on the tab strip itself (window buttons, new tab, tab list) and the toolbar icons, which rest in the theme's
// --icon-ink, are non-text UI: 3:1 (WCAG 1.4.11).
// Islands: a background tab is an icon circle (no name), so its icon is measured at the icon threshold.
const ICONS = { currentTabIcon: '.tabstrip:not(#verticalTabs) .tab.current .tab-symbol', tabIcon: '.tabstrip .tab:not(.current) .tab-symbol', windowClose: '#windowClose', newTab: '#newtab', tabList: '#tabSearchButton',
  home: '#home', split: '#splitToolbar', downloads: '#downloadsToolbar', bookmark: '#bookmark', menu: '#mainmenu' };
const ICON_MIN = 3;
let w;
const js = code => w.webContents.executeJavaScript(code, true);
const lum = c => { const f = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const over = (fg, bg) => fg[3] >= 1 ? fg : [0, 1, 2].map(i => fg[i] * fg[3] + bg[i] * (1 - fg[3]));

// The colour that fills most of a captured box is what the text sits on; glyph pixels are a minority.
function backdrop(image) {
  const { width, height } = image.getSize();
  const px = image.toBitmap(); // BGRA
  const counts = new Map();
  let best = null, top = 0;
  for (let i = 0; i < width * height * 4; i += 4) {
    const key = (px[i + 2] >> 3) << 10 | (px[i + 1] >> 3) << 5 | (px[i] >> 3);
    const n = (counts.get(key) || 0) + 1; counts.set(key, n);
    if (n > top) { top = n; best = [px[i + 2], px[i + 1], px[i]]; }
  }
  return best;
}

(async () => {
  try {
    await app.whenReady();
    for (let n = 0; n < 400 && !w; n++) {
      w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().endsWith('/ui/index.html'));
      if (!w) await pause(50);
    }
    if (!w) throw Error('shell window not found');
    for (let n = 0; n < 600; n++) {
      try { if (await js(`typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'`)) break; } catch {}
      await pause(50);
    }
    const failures = [];
    let checks = 0, states = 0;
    // Old data still works: a profile saved before the new colours, a v1 theme pack and a
    // Chrome theme manifest. The profile is written raw and the window reloaded, so the real start-up migration runs.
    // It runs first, on the fresh profile, and writes both stores the shell reads at start-up.
    // Start-up still saves on its own for a moment: such a save landing after the old data is written replaced it.
    for (let n = 0; n < 200; n++) { if (await js(`uiPreferencesRestored`)) break; await pause(50); }
    await pause(1500);
    await js(`(()=>{const old={theme:'soft',look:{accent:'orchid'},savedThemes:[{id:'old-gold',name:'قديمة',theme:'soft',look:{accent:'gold'}}]};
      localStorage.setItem('kinan-home-v1',JSON.stringify(old));
      return api.uiPreferencesSet({theme:'soft',dashboardLayout:{look:old.look}})})()`);
    await pause(300);
    if (!await js(`(localStorage.getItem('kinan-home-v1')||'').includes('orchid')`)) throw Error('the old profile was overwritten before the reload');
    w.webContents.reload();
    for (let n = 0; n < 600; n++) {
      await pause(50);
      try { if (await js(`typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'`)) break; } catch {}
    }
    const legacy = await js(`(()=>{const out={};const accent=()=>getComputedStyle(document.body).getPropertyValue('--accent-base').trim();
      out.profile={theme:pref.theme,accent:pref.look.accent};
      const saved=pref.savedThemes.find(t=>t.id==='old-gold');out.saved=saved&&saved.look.accent;
      kex.openCustomize('studio');const btn=document.querySelector('#customizeModal [data-kx-action="studio-apply"][data-kx-studio="old-gold"]');
      if(btn){btn.click();out.savedApplied={accent:pref.look.accent,theme:pref.theme}}
      document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
      const v1={schemaVersion:1,id:'ocean-night',name:{ar:'ليل المحيط',en:'Ocean night'},theme:'midnight',colors:{seed:'#102A43',accent:'#2CB1BC'},source:'kinan'};
      out.v1=kex.applyThemePack(KINAN_THEME_PACKS.normalize(v1),{notify:false});out.v1Accent=accent();out.v1Theme=pref.theme;
      const chrome=KINAN_THEME_PACKS.fromChrome({name:'Blue Sky',theme:{colors:{frame:[30,60,120],toolbar:[40,80,160]}}});
      out.chrome=!!chrome&&kex.applyThemePack(chrome,{format:'chrome',notify:false});out.chromeAccent=accent();
      return out})()`);
    const expectLegacy = (ok, label) => { checks++; if (!ok) failures.push('legacy: ' + label + ' ' + JSON.stringify(legacy)); };
    expectLegacy(require('../ui/theme-preferences.js').colors.includes(legacy.profile.accent), 'an old accent maps to one of the sky gradients');
    expectLegacy(legacy.profile.accent === 'duskViolet', 'orchid becomes Dusk Violet');
    expectLegacy(legacy.saved === 'goldenHour', 'a saved theme with gold reads as Golden Hour');
    expectLegacy(legacy.savedApplied && legacy.savedApplied.accent === 'goldenHour' && legacy.savedApplied.theme === 'soft', 'the old saved theme applies');
    expectLegacy(legacy.v1 === true && legacy.v1Theme === 'midnight' && /2cb1bc/i.test(legacy.v1Accent), 'a v1 pack applies with its colours');
    expectLegacy(legacy.chrome === true && legacy.chromeAccent && legacy.chromeAccent !== legacy.v1Accent, 'a Chrome theme manifest applies');

    w.setBounds({ x: 0, y: 0, width: 1280, height: 800 });
    // Measure each state as it settles, not mid-transition: the tab ink fades between states (from the previous
    // state's gradient ink, for one), and a slow run read that half-way colour as the final one.
    await js(`(()=>{const st=document.createElement('style');st.id='kx-matrix-no-transitions';st.textContent='*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(st)})()`);
    await js(`pref.bookmarkBarVisible=true;save();kinan.newTab("kinan://home");kinan.newTab("kinan://settings")`);
    await pause(1200);
    // Design v2: brightness x tint x accent (the 18 ready themes are gone; gradients and custom colors run after the tones). KINAN_MATRIX_ACCENTS=a,b runs only those.
    const onlyAccents = (process.env.KINAN_MATRIX_ACCENTS || '').split(',').filter(Boolean);
    const measure = extra => js(`(()=>{const out={};const T=${JSON.stringify({ ...TARGETS, ...ICONS, ...extra })};
      const I=${JSON.stringify(ICONS)};
      for(const [k,sel] of Object.entries(T)){const el=[...document.querySelectorAll(sel)].find(e=>e.offsetWidth&&(I[k]||(e.value||e.textContent).trim()));
        if(!el)continue;const r=el.getBoundingClientRect(),s=getComputedStyle(el);
        const cv=document.createElement('canvas').getContext('2d');cv.fillStyle=s.color;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;
        out[k]={x:Math.floor(r.left),y:Math.floor(r.top),width:Math.ceil(r.width),height:Math.ceil(r.height),color:[d[0],d[1],d[2],d[3]/255]}}
      return out})()`);
    const check = async (label, boxes, keys) => {
      for (const key of keys) {
        const min = ICONS[key] ? ICON_MIN : MIN, b = boxes[key];
        if (!b) { failures.push(`${label} ${key}: not on screen`); continue; }
        const bg = backdrop(await w.webContents.capturePage({ x: b.x, y: b.y, width: Math.max(1, b.width), height: Math.max(1, b.height) }));
        const value = ratio(over(b.color, bg), bg);
        checks++;
        if (value < min) failures.push(`${label} ${key}: ${value.toFixed(2)}:1 (rgb(${b.color.slice(0, 3)}) on rgb(${bg}))`);
      }
    };
    // Every key is measured in the top strip, then the current tab's name in the side list, in the same theme state.
    const side = on => js(`pref.verticalTabs=${on};pref.verticalTabsIcons=false;save();kex.appearance();refresh()`);
    const checkState = async (label, extra, more = []) => {
      await check(label, await measure(extra), [...Object.keys(TARGETS).filter(k => k !== 'currentTab'), ...more, ...Object.keys(ICONS)]);
      await side(true); await pause(500);
      await check(label, await measure({}), ['currentTab']);
      await side(false); await pause(300);
    };
    const accents = await js(`[...KINAN_THEME.colors]`);
    for (const accent of accents.filter(a => !onlyAccents.length || onlyAccents.includes(a))) {
      for (const dark of [false, true]) for (const tint of ['none', 'medium']) {
        await js(`(()=>{pref.theme=${dark}?"midnight":"soft";pref.look.accent="${accent}";pref.look.tint="${tint}";save();applyTheme();kex.appearance();})()`);
        await pause(700); // software-rendered blur layers and the 120-220ms colour transitions need time to settle before pixels are read
        states++;
        await checkState(`${accent} ${dark ? 'dark' : 'light'} tint:${tint}`, {});
      }
    }
    // Dark tones x the strongest tint: each of the three dark tones keeps its own depth, with light ink: text at 4.5:1 and
    // icons at 3:1 on the captured pixels.
    const TONES = ['standard', 'dim', 'gray'];
    let toneStates = 0;
    for (const tone of TONES) {
      await js(`(()=>{pref.theme="midnight";pref.look.accent="duskViolet";pref.look.tint="medium";pref.look.darkTone="${tone}";save();applyTheme();kex.appearance();})()`);
      await pause(700); // software-rendered blur layers and the 120-220ms colour transitions need time to settle before pixels are read
      const st = await js(`({dark:document.body.classList.contains('dark')})`);
      const label = `dark ${tone} x tint`;
      checks++;
      if (!st.dark) failures.push(`${label}: not a plain dark window (${JSON.stringify(st)})`);
      toneStates++;
      await checkState(label, { settingsNav: '.kx-settings-nav button:not(.selected)' }, ['settingsNav']);
    }
    // Round 2: the three gradients (one hue) and custom colors shown as picked. Each state keeps text 4.5:1 and icons
    // 3:1; with the gradients on, the main button really carries a gradient and a switch that is on stays flat (C1-C4).
    const extraStates = [];
    for (const [accent, custom] of [['duskViolet', ''], ['goldenHour', ''], ['custom', '#fbcfe8'], ['custom', '#ffd400'], ['custom', '#0b1f4d']])
      for (const dark of [false, true]) for (const gradients of [false, true]) extraStates.push({ accent, custom, dark, gradients });
    for (const s of extraStates) {
      await js(`(()=>{pref.theme=${s.dark}?"midnight":"soft";pref.look.darkTone="standard";pref.look.tint="soft";pref.look.accent="${s.accent}";${s.custom ? `pref.look.customColor="${s.custom}";pref.look.customAccent="${s.custom}";` : ''}
        for(const k of KINAN_THEME.GRADIENTS)pref.look[k]=${s.gradients};save();applyTheme();kex.appearance();})()`);
      await pause(700); // software-rendered blur layers and the 120-220ms colour transitions need time to settle before pixels are read
      states++;
      const label = `${s.custom || s.accent} ${s.dark ? 'dark' : 'light'} gradients:${s.gradients}`;
      await checkState(label, {});
      if (s.gradients) {
        // Checked switches and primary buttons share the same gradient.
        const g = await js(`(()=>{const b=document.body.dataset,i=document.createElement('label'),p=document.createElement('button');i.className='kx-toggle';i.innerHTML='<input type="checkbox" role="switch" checked>';p.className='primary';p.textContent='x';document.body.append(i,p);
          const sw=getComputedStyle(i.firstChild).backgroundImage,btn=getComputedStyle(p).backgroundImage;i.remove();p.remove();return{data:b.lookAccentGradient+b.lookLoadingGradient,btn,sw}})()`);
        checks++;
        if (g.data !== 'truetrue' || !/gradient/.test(g.btn) || g.sw !== g.btn) failures.push(`${label}: gradients not applied (${JSON.stringify(g)})`);
      }
      if (s.custom) {
        // The picked color itself is the fill where WCAG allows it (a pale color on dark surfaces stays as picked).
        const fill = await js(`getComputedStyle(document.body).getPropertyValue('--accent').trim()`);
        checks++;
        if (s.dark && s.custom === '#fbcfe8' && fill.toLowerCase() !== '#fbcfe8') failures.push(`${label}: custom fill changed to ${fill}`);
      }
    }
    // ---------- ي4: one fabric. Every ي1 combination and ready gradient, in light, dark (dim) and midnight: no colour step
    // across any edge where two parts of the shell touch (pixels on both sides), and every line of text drawn in each part
    // reads at 4.5:1 on what is really behind it; the side panel's icons at 3:1. KINAN_MATRIX_FABRIC=text runs matching sets only.
    const fabric = await require('./theme-matrix-fabric.js')({ w, js, pause, ratio, over, failures, accents: accents.filter(a => !onlyAccents.length || onlyAccents.includes(a)) });
    checks += fabric.checks;
    await js(`(()=>{pref.theme="soft";pref.look.accent="duskViolet";for(const k of KINAN_THEME.GRADIENTS)pref.look[k]=false;save();applyTheme();kex.appearance();})()`);

    if (failures.length) {
      console.error('FAIL theme matrix: ' + failures.length + ' of ' + checks + ' checks below ' + MIN + ':1');
      for (const f of failures) console.error('  ' + f);
      app.exit(1); return;
    }
    console.log('PASS theme matrix: ' + accents.length + ' accents x light/dark x tint = ' + states + ' states, ' + checks + ' checks: text at ' + MIN + ':1 on tabs, address and bookmarks, strip and toolbar icons at ' + ICON_MIN + ':1; ' + toneStates + ' dark tone states; ' + fabric.summary + '; an old profile, an old saved theme, a v1 pack and a Chrome theme still apply.');
    app.exit(0);
  } catch (error) {
    console.error('THEME MATRIX FAILED', error && error.stack || error);
    app.exit(1);
  }
})();
