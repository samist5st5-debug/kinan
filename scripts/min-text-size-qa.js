'use strict';
// No readable text in the shell's style sheets is set below 11px. Each exception is a badge reviewed on its own: a
// mark inside a shape of a fixed size, where 11px would cover the icon or not fit.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const KEEP = [
  /\.nav-badge$/, // a count on a toolbar icon's corner
  /\.tab-search-action\.has-overflow::after$/, // the same, on the tab search button
  /\.popup-blocked-key\[data-count\]::after$/, // the same, on the blocked pop-up key
  /\.file-badge b$/, // the extension letters drawn inside a 27px file icon
  /^\.k-hint$/, // the "?" mark in its circle
  /\.group-face-more$/, // the "+N" count in the last 10px cell of a folded tab group's favicon grid (rail folder tile)
  /\.kd3-site i$/, // the asking site's initial inside its 14px chip under a dialog title (dialogs v3, 2026-12-16)
];
const dir = path.join(__dirname, '..', 'ui'), small = [];
for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.css'))) {
  const css = fs.readFileSync(path.join(dir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const selector = rule[1].replace(/\s+/g, ' ').trim();
    for (const declaration of rule[2].matchAll(/(?:^|;)\s*font(?:-size)?\s*:\s*([^;]+)/g)) {
      if (declaration[1].includes('calc(')) continue;
      const size = /(?<![\w.])(\d+(?:\.\d+)?)px/.exec(declaration[1]);
      if (size && +size[1] > 0 && +size[1] < 11 && !KEEP.some((re) => re.test(selector))) small.push(name + ' ' + selector + ' ' + size[1] + 'px');
    }
  }
}
assert.deepEqual(small, [], 'text below 11px:\n' + small.join('\n'));
console.log('PASS minimum text size: 11px in every style sheet, ' + KEEP.length + ' reviewed badges aside.');
