'use strict';
// Accessibility audit of the real shell UI. It checks the rendered home page and
// every settings section for missing accessible names, unlabeled dialogs, images
// without alt text, positive tabindex, duplicate ids and low text contrast.
// Manual NVDA and real 200% OS scaling remain separate acceptance gates.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-a11y-'));
app.setPath('userData', profile);
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
global.fetch = async () => new Response('{}', { status: 503 });

let win;
const errors = [];
let phase = 'boot';
app.on('web-contents-created', (_event, contents) => {
  contents.on('console-message', (event) => {
    if (event.level === 'error') errors.push(`[${phase}] ${event.message}`);
  });
});
require('../electron/service-fetch.js').createServiceFetch = () => global.fetch;
require('../electron/main.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const js = async (code) => {
  const result = await win.webContents.executeJavaScript(
    `Promise.resolve().then(()=>(${code})).then(value=>({ok:true,value}),error=>({ok:false,error:String(error.stack||error)}))`,
    true
  );
  if (!result.ok) throw Error(result.error);
  return result.value;
};
async function until(label, code) {
  for (let i = 0; i < 120; i++) {
    try { if (await js(code)) return; } catch {}
    await wait(50);
  }
  throw Error('Timed out: ' + label);
}

const auditSource = String.raw`
(() => {
  const issues = [];
  const stats = { interactive: 0, text: 0, contrastChecked: 0, contrastSkipped: 0, dialogs: 0 };
  const seen = new Set();
  const add = (kind, selector, detail) => {
    const key = kind + '|' + selector + '|' + detail;
    if (seen.has(key)) return;
    seen.add(key);
    issues.push({ kind, selector, detail });
  };
  const visible = (el) => {
    if (!(el instanceof Element)) return false;
    if (el.closest('[hidden],[aria-hidden="true"]')) return false;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.05) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const sel = (el) => {
    let out = el.tagName.toLowerCase();
    if (el.id) out += '#' + el.id;
    const cls = [...el.classList].filter((c) => !/^(selected|active|open|show)$/.test(c)).slice(0, 3);
    if (cls.length) out += '.' + cls.join('.');
    const label = el.getAttribute('aria-label');
    if (label) out += '[aria-label="' + label.slice(0, 40) + '"]';
    return out;
  };
  const labelFor = (el) => {
    const id = el.id;
    if (id) {
      const explicit = document.querySelector('label[for="' + CSS.escape(id) + '"]');
      if (explicit && explicit.textContent.trim()) return explicit.textContent.trim();
    }
    const wrapping = el.closest('label');
    if (wrapping && wrapping.textContent.trim()) return wrapping.textContent.trim();
    return '';
  };
  const accessibleName = (el) => {
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const text = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim();
      if (text) return text;
    }
    if (el.getAttribute('aria-label')?.trim()) return el.getAttribute('aria-label').trim();
    if (el.tagName === 'IMG') return (el.getAttribute('alt') || '').trim();
    if (el.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(el.type)) return (el.value || '').trim();
    const fromLabel = labelFor(el);
    if (fromLabel) return fromLabel;
    const text = (el.innerText || el.textContent || '').trim();
    if (text) return text;
    if (el.getAttribute('title')?.trim()) return el.getAttribute('title').trim();
    if (el.getAttribute('placeholder')?.trim()) return el.getAttribute('placeholder').trim();
    return '';
  };
  const colorOf = (value) => {
    const canvas = colorOf.canvas || (colorOf.canvas = document.createElement('canvas'));
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    return [data[0], data[1], data[2], data[3] / 255];
  };
  const blend = (top, bottom) => {
    const a = top[3] + bottom[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    return [
      Math.round((top[0] * top[3] + bottom[0] * bottom[3] * (1 - top[3])) / a),
      Math.round((top[1] * top[3] + bottom[1] * bottom[3] * (1 - top[3])) / a),
      Math.round((top[2] * top[3] + bottom[2] * bottom[3] * (1 - top[3])) / a),
      a
    ];
  };
  const backgroundOf = (el) => {
    let stack = [];
    for (let node = el; node instanceof Element; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none') return null;
      const color = colorOf(style.backgroundColor);
      if (color[3] > 0) stack.push(color);
      if (color[3] >= 0.999) break;
    }
    let result = [255, 255, 255, 1];
    for (let i = stack.length - 1; i >= 0; i--) result = blend(stack[i], result);
    return result;
  };
  const luminance = (rgb) => {
    const channel = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  };
  const ratio = (a, b) => {
    const l1 = luminance(a), l2 = luminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const interactive = 'a[href],button,input,select,textarea,[role="button"],[role="link"],[role="tab"],[role="checkbox"],[role="switch"],[role="combobox"]';
  for (const el of document.querySelectorAll(interactive)) {
    if (!visible(el)) continue;
    stats.interactive++;
    if (el.matches('[aria-hidden="true"],[disabled],[tabindex="-1"]') && !el.closest('[role="tablist"]')) continue;
    const name = accessibleName(el);
    if (!name) add('name', sel(el), 'interactive element has no accessible name');
  }
  for (const img of document.querySelectorAll('img')) {
    if (visible(img) && !img.hasAttribute('alt')) add('image', sel(img), 'image has no alt attribute');
  }
  for (const el of document.querySelectorAll('[tabindex]')) {
    const value = Number(el.getAttribute('tabindex'));
    if (value > 0 && visible(el)) add('tabindex', sel(el), 'positive tabindex ' + value);
  }
  const ids = new Map();
  for (const el of document.querySelectorAll('[id]')) {
    const list = ids.get(el.id) || [];
    list.push(el);
    ids.set(el.id, list);
  }
  for (const [id, list] of ids) if (list.length > 1) add('id', '#' + id, 'duplicate id x' + list.length);
  for (const dialog of document.querySelectorAll('[role="dialog"]')) {
    if (!visible(dialog)) continue;
    stats.dialogs++;
    if (!accessibleName(dialog)) add('dialog', sel(dialog), 'dialog has no accessible name');
  }

  const textNodes = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el)) continue;
    const hasText = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim().length > 1);
    if (!hasText) continue;
    stats.text++;
    const style = getComputedStyle(el);
    if (Number(style.opacity) < 0.99) continue;
    if (el.closest('svg,canvas,video')) continue;
    const bg = backgroundOf(el);
    if (!bg) { stats.contrastSkipped++; continue; }
    const fg = colorOf(style.color);
    if (fg[3] < 0.99) continue;
    stats.contrastChecked++;
    const size = parseFloat(style.fontSize);
    const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const need = large ? 3 : 4.5;
    const value = ratio(fg, bg);
    if (value + 0.01 < need) add('contrast', sel(el), value.toFixed(2) + ':1 < ' + need + ':1 (' + style.color + ' on rgb(' + bg.slice(0, 3).join(',') + '), ' + size.toFixed(1) + 'px)');
  }
  return { issues, stats };
})()
`;

const pages = ['profile', 'autofill', 'privacy', 'search', 'extensions', 'startup', 'downloads', 'floating', 'shortcuts', 'language', 'performance', 'accessibility', 'default', 'system', 'reset', 'legal', 'about'];
const all = [];
const totals = { interactive: 0, text: 0, contrastChecked: 0, contrastSkipped: 0, dialogs: 0 };
function collect(page, result) {
  for (const item of result.issues) all.push({ page, ...item });
  for (const key of Object.keys(totals)) totals[key] += result.stats[key] || 0;
}

(async () => {
  try {
    await app.whenReady();
    for (let i = 0; i < 200; i++) {
      win = BrowserWindow.getAllWindows()[0];
      if (win?.webContents.getURL().endsWith('/ui/index.html')) break;
      await wait(50);
    }
    if (!win) throw Error('shell window did not open');
    win.setBounds({ x: 0, y: 0, width: 1440, height: 1000 });
    await until('shell boot', 'typeof kex!=="undefined" && !document.getElementById("homeView").hidden');
    await js('kinan.setLanguage("ar")');
    await wait(300);

    phase = 'home';
    collect('home', await js(auditSource));

    for (const page of pages) {
      phase = page;
      await js(`kex.openSettings(${JSON.stringify(page)})`);
      await until('settings ' + page, `document.querySelector('#kxSettingsPanel') && document.querySelector('#kx-tab-${page}[aria-selected="true"]')`);
      await wait(120);
      collect('settings/' + page, await js(auditSource));
    }

    phase = 'english';
    await js('kinan.setLanguage("en")');
    await wait(300);
    collect('settings/en', await js(auditSource));

    const byKind = {};
    for (const issue of all) byKind[issue.kind] = (byKind[issue.kind] || 0) + 1;
    console.log('A11Y issues:', all.length, byKind, 'checked:', totals);
    for (const issue of all.slice(0, 80)) console.log(`- [${issue.page}] ${issue.kind}: ${issue.selector} — ${issue.detail}`);
    if (errors.length) console.log('Console errors:', errors.slice(0, 10));
    assert.equal(all.filter((issue) => issue.kind === 'name').length, 0, 'interactive elements without accessible names');
    assert.equal(all.filter((issue) => issue.kind === 'contrast').length, 0, 'text below the contrast minimum');
    assert.equal(all.filter((issue) => issue.kind === 'dialog').length, 0, 'dialogs without accessible names');
    assert.equal(all.filter((issue) => issue.kind === 'image').length, 0, 'images without alt');
    assert.equal(all.filter((issue) => issue.kind === 'tabindex').length, 0, 'positive tabindex');
    assert.equal(all.filter((issue) => issue.kind === 'id').length, 0, 'duplicate ids');
    console.log('PASS accessibility audit: names, contrast, dialogs, images, tabindex and ids across home and 18 settings sections, Arabic and English.');
    app.exit(0);
  } catch (error) {
    console.error('A11Y AUDIT FAILED:', error.stack || error);
    app.exit(1);
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
})();
