'use strict';
// Theme audit 2026-12-06: static guards for the colour and target fixes. The measured contrast lives in
// scripts/theme-contrast-runtime.js (npm run check:theme) and the hit areas in scripts/tap-target-runtime.js
// (npm run check:tap-targets); this file keeps the source from drifting back without Electron.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'ui', f), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
let checks = 0;
const ok = (cond, msg) => { checks++; assert(cond, msg); };

// Item 5: state colours of the toolbar icons (the VPN warning) read theme variables, never a literal.
{
  const icons = read('kinan-icons.css');
  for (const m of icons.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim();
    if (/^:root$|^:where\(body\.dark/.test(sel)) continue; // --ki-ink: the documented light and dark icon inks
    if (sel === '.nav-downloads.has-failed .ki') continue; // its fixed red is an icons decision (scripts/icons-qa.js)
    for (const d of m[2].matchAll(/(--ki-[a-z-]+)\s*:\s*([^;]+)/g))
      ok(!/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(d[2]), `${sel} sets ${d[1]} to a literal colour (${d[2].trim()}); use a theme variable`);
  }
  ok(/\.nav-vpn\.is-warning \.ki\{[^}]*--ki-accent:var\(--warning\)/.test(icons), 'the VPN warning icon uses var(--warning)');
}

// Item 6: hit areas of at least 24x24 where the drawn control is smaller (measured by tap-target-runtime.js).
{
  const exp = read('experience-v2.css'), zen = read('zen-sheet.css'), sys = read('theme-system.css');
  ok(/\.kc-dots button\{[^}]*width:24px;height:24px/.test(exp) && !/\.kc-dots button\{[^}]*width:6px/.test(exp), 'clubs card page dots answer over 24x24 (they were 6x6)');
  ok(/\.kc-dots\{[^}]*gap:0/.test(exp), 'page dots are 24px apart');
  ok(/\.kx-grad-dot::before\{[^}]*inset:-7px/.test(zen), 'gradient picker points answer over 30x30');
  ok(/\.kc-link::before\{[^}]*inset:-3px 0/.test(exp) && /\.prayer-refresh::before\{[^}]*inset:-2px 0/.test(sys), 'Home text buttons reach 24px tall');
  ok(/#query,#kxSettingsFilter\{min-height:24px\}/.test(sys) && /input\[data-kx-grad-v\]\{min-height:24px/.test(sys), 'search fields and the brightness slider are 24px tall');
}

console.log('PASS theme audit: ' + checks + ' static checks.');
