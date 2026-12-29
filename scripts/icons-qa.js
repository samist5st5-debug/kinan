'use strict';
// KINAN icons QA: run from the repo root with `node scripts/icons-qa.js`.
// Fails if text glyphs are still used as icons, if an unknown icon name is referenced,
// or if the icon library is not loaded before the UI scripts.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const ui = path.join(root, 'ui');
global.window = global;
require(path.join(ui, 'kinan-icons.js'));
const known = new Set(global.KinanIcons.names());

const GLYPHS = '⌕←→☆★◇⚙☷☀◈◷↓↑✦⌂▤◉▰▸▾⋯▦●○↗↶▥＋▣⌄☰↻›☁☂❄⌖✎◴⌨文⌁◎ⓘ↥◐⌫⏻⛶×−';
const files = [...fs.readdirSync(ui),...fs.readdirSync(path.join(ui,'features')).map(f=>'features/'+f)] /* + split plan phase 3 parts */.filter(f => /\.(js|html)$/.test(f) && f !== 'kinan-icons.js' && f !== 'i18n.js');
const problems = [];

for (const f of files) {
  // The trailing \r of a CRLF checkout has to go before the comment is stripped: `.` never matches \r, so
  // /\/\/.*$/ matched nothing on Windows and every glyph inside a comment was reported as leftover markup.
  const lines = fs.readFileSync(path.join(ui, f), 'utf8').split('\n').map(line => line.replace(/\r$/, ''));
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '');
    for (const ch of GLYPHS) if (code.includes(ch)) problems.push(`${f}:${i + 1} leftover glyph "${ch}"`);
    for (const m of code.matchAll(/KinanIcons\.(?:svg|el)\(\s*['"]([a-z0-9-]+)['"]/g)) if (!known.has(m[1])) problems.push(`${f}:${i + 1} unknown icon "${m[1]}"`);
    for (const m of code.matchAll(/data-icon=["']([a-z0-9-]+)["']/g)) if (!known.has(m[1])) problems.push(`${f}:${i + 1} unknown icon "${m[1]}"`);
  });
}

const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
const lib = html.indexOf('kinan-icons.js'), firstUi = html.search(/<script src="(?!kinan-icons)[^"]+\.js"/);
if (lib < 0) problems.push('index.html does not load kinan-icons.js');
else if (firstUi >= 0 && lib > firstUi) problems.push('kinan-icons.js must load before the other UI scripts');
if (!html.includes('kinan-icons.css')) problems.push('index.html does not load kinan-icons.css');

// Icon style (Sami, review 5): a thin 1.25 line in a strong ink at rest, the accent on hover/focus and when active,
// a stronger tone on hover, motion that respects reduced motion. Style lives only in kinan-icons.css.
const css = fs.readFileSync(path.join(ui, 'kinan-icons.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const need = (re, what) => { if (!re.test(css)) problems.push('kinan-icons.css: ' + what); };
need(/:root\s+svg\.ki\{stroke-width:var\(--ki-stroke,1\.25\)\}/, 'default stroke must be var(--ki-stroke,1.25) on :root svg.ki');
need(/\.ki-tone-line\{[^}]*stroke-width:var\(--ki-tone-stroke,1\.25\)/, 'tone-line stroke must default to 1.25');
// The drawn line at rest follows the theme (owner 2026-12-06): --ki-ink is the theme's --icon-ink, declared on body
// (where the theme sets it), not the fixed #111 / #f4f5f7 that repainted every toolbar icon black or white whatever the
// theme colour. High contrast keeps --text. Runtime: scripts/icon-ink-runtime.js (drawn colour = --icon-ink, contrast).
need(/:where\(body\)\{--ki-ink:var\(--icon-ink,var\(--text,currentColor\)\);/, 'rest ink follows the theme (--ki-ink:var(--icon-ink) on body)');
if (/--ki-ink:#|--ki-ink:rgb|--ki-ink:white|--ki-ink:black/i.test(css)) problems.push('kinan-icons.css: --ki-ink must not be a fixed colour');
if (/:root\{[^}]*--ki-ink/.test(css)) problems.push('kinan-icons.css: --ki-ink must not be declared on :root (it would ignore the theme ink)');
// The hover/active ink is declared on body, where the theme sets --accent (on :root it froze at the default violet).
need(/:where\(body\)\{[^}]*--ki-hover:var\(--accent/, 'accent hover variable on body, not :root');
if(/:root\{[^}]*--ki-hover/.test(css))problems.push('kinan-icons.css: --ki-hover must not be declared on :root (it would ignore the theme accent)');
need(/body\.private-mode\)\{--ki-hover:/, 'dark, midnight and private keep their own hover ink (their rest ink is the dark --icon-ink)');
need(/body\.kx-high-contrast\)\{--ki-ink:var\(--text,currentColor\)/, 'high contrast rests in --text');
need(/body\.kx-high-contrast \.ki[^{]*\{--ki-stroke:1\.75/, 'high contrast keeps a heavier line');
need(/\.ki\{color:var\(--ki-ink\)\}/, 'icons in controls take the ink at rest');
need(/:hover \.ki\{\s*color:var\(--ki-hover\);--ki-tone:\.28\}/, 'hover turns the line accent and the tone .28');
need(/:focus-visible \.ki\{color:var\(--ki-hover\);--ki-tone:\.28\}/, 'keyboard focus matches hover');
need(/\[aria-pressed="true"\][^{]*\{color:var\(--ki-hover\);--ki-tone:\.36\}/, 'active/pressed state in accent with a stronger tone');
need(/\.nav-bookmark\.is-saved \.ki\{color:var\(--ki-hover\)/, 'saved star filled in the accent');
need(/transition:color var\(--t-quick\) var\(--ease-settle\)/, 'colour transition on the motion tokens');
need(/@media \(prefers-reduced-motion:reduce\)\{\s*\.ki,\.ki \*\{animation:none!important;transition:none!important\}/, 'reduced motion turns motion off');
need(/\[dir="rtl"\] \.ki-flip\{transform:scaleX\(-1\)\}/, 'RTL mirror for flip icons');
if (/stroke-width:\s*2(\.\d)?\b/.test(css)) problems.push('kinan-icons.css: a 2px-or-heavier stroke is back');
const events = require('./ui-source.js').partSource('app-events.js');
if (!/ICON_MOTIONS=\{[^}]*'sticky-note':'pop'/.test(events)) problems.push('app-events.js: icon motions on toggles are missing');
if (!/KinanIcons\.play\(button,'drop'\)/.test(require('./ui-source.js').partSource('app-toolbar.js'))) problems.push('app-toolbar.js: a new download must drop the arrow');
// Icon colour follows the theme (Sami, 2026-11-15): toolbar, tab-strip and quick-sidebar icons rest in --icon-ink, a
// theme-tinted ink defined for light, dark (with the dark tone), and plain --text in
// high contrast; they take the accent on hover and keyboard focus. No neutral --muted/--text rest colour, no fixed hex.
const cssOf = f => fs.readFileSync(path.join(ui, f), 'utf8').replace(/\r\n/g, '\n');
const v2 = cssOf('experience-v2.css'), ts = cssOf('theme-system.css'), kiCss = cssOf('kinan-icons.css');
const restRule = sel => { const m = new RegExp('(?:^|\\n|\\})' + sel.replace(/[.#()[\]]/g, '\\$&') + '\\{([^}]*)\\}').exec(v2); return m ? m[1] : ''; };
for (const sel of ['.tab-action', '#quickSidebar button']) {
  if (!/color:var\(--icon-ink\)/.test(restRule(sel))) problems.push(`${sel} must rest in var(--icon-ink)`);
  if (!/color:var\(--accent-text\)/.test(restRule(sel + ':hover'))) problems.push(`${sel}:hover must take var(--accent-text)`);
}
if (!/\.toolbar-button\{[^}]*color:var\(--icon-ink\)/.test(v2)) problems.push('.toolbar-button must rest in var(--icon-ink)');
if (!v2.includes('.toolbar-button:hover{background:var(--hover-bg);color:var(--accent-text)}')) problems.push('.toolbar-button:hover must take var(--accent-text)');
if (!v2.includes(':is(.toolbar-button,.tab-action,#quickSidebar button):focus-visible{color:var(--accent-text)}')) problems.push('icons take the accent on keyboard focus');
for (const [name, re] of [
  ['light', /--icon-ink:oklch\(from var\(--accent-base\) \.42 /],
  ['dark (follows the dark tone)', /--icon-ink:oklch\(from var\(--accent-base\) calc\(\.84 \+ var\(--dark-lift\)/],
  ['high contrast', /body\.kx-high-contrast\{[^}]*--icon-ink:var\(--text\)/]]) if (!re.test(ts)) problems.push('--icon-ink missing for ' + name);
for (const [f, src] of [['experience-v2.css', v2], ['theme-system.css', ts]])
  for (const m of src.matchAll(/(\.toolbar-button|\.tab-action|#quickSidebar button)[^{}]*\{[^}]*\bcolor:(#[0-9a-f]{3,8}|rgb\(|white|black)/gi))
    if (!/windowClose|nav-update/.test(m[0])) problems.push(`${f}: fixed icon colour in "${m[0].slice(0, 80)}"`);
// Warnings keep their own colours.
if (!kiCss.includes('.nav-downloads.has-failed .ki{animation:ki-shake var(--t-slower) var(--ease-settle) 1;--ki-accent:var(--danger)')) problems.push('failed download keeps its red');

for (const n of [16, 24, 32, 48, 64, 128, 256]) if (!fs.existsSync(path.join(root, 'assets', 'brand', `icon-${n}.png`))) problems.push(`missing assets/brand/icon-${n}.png`);

if (problems.length) { console.error('KINAN icons QA failed:\n  ' + problems.join('\n  ')); process.exit(1); }
console.log(`KINAN icons QA passed: ${known.size} icons, ${files.length} UI files clean; toolbar, tab-strip and sidebar icons rest in the theme's --icon-ink (light, dark tones, high contrast) and take the accent on hover and focus.`);
