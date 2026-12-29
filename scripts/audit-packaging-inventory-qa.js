'use strict';

// Source-only inventory test: exercise electron-builder's actual matcher with
// benign stand-ins. No runtime downloads, installer, or native build required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {FileMatcher} = require('app-builder-lib/out/fileMatcher');
const {build} = require('../package.json');
const {TOOLS} = require('./build-vpn');
const {ENGINE, MODELS, fileName} = require('./build-translation');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-package-qa-'));
const inventory = (source, patterns, required, rejected, observed = []) => {
  const filter = new FileMatcher(source, path.join(temp, 'destination'), value => value, patterns).createFilter();
  const included = relative => {
    const parts = relative.split('/');
    let full = source;
    return parts.every(part => {
      full = path.join(full, part);
      return filter(full, fs.statSync(full));
    });
  };
  for (const relative of required) assert(included(relative), relative + ' must be packaged');
  for (const relative of rejected) assert(!included(relative), relative + ' must not be packaged');
  return observed.filter(included);
};
const resource = (from, to, required, rejected) => {
  const entry = build.extraResources.find(item => item.to === to);
  assert.equal(entry?.from, from);
  const source = path.join(temp, from);
  for (const relative of [...required, ...rejected]) {
    const file = path.join(source, relative);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, 'fixture\n');
  }
  inventory(source, entry.filter, required, rejected);
};

try {
  const html = fs.readFileSync(path.join(root, 'ui/index.html'), 'utf8');
  assert.match(html, /src="kinan-experience\.js"/);
  const settingsSources = fs.readdirSync(path.join(root, 'ui/settings')).map(file => 'ui/settings/' + file);
  inventory(root, build.files,
    ['package.json', 'electron/main.js', 'electron/internal-addons.js', 'ui/index.html',
      'ui/kinan-experience.js', 'ui/settings-cards.css', 'assets/kinan-mark.svg',
      'vendor/pdf/pdfjs/pdf.worker.min.mjs'],
    [...settingsSources, 'scripts/build-settings.js', 'scripts/build-vpn.js']);

  // Fake application tree (audit A-7.14): expected runtime files are packaged, while stale build
  // outputs and temporary files outside the included roots are not. A temporary file left inside an
  // included root (electron/, ui/, assets/, vendor/) is matched by the current patterns, so the
  // producers and a clean checkout must never leave one there. Observe that gap without requiring it.
  const fakeApp = path.join(temp, 'fake-app');
  const fakeFiles = [
    'package.json', 'electron/main.js', 'ui/index.html', 'ui/theme-system.css', 'assets/kinan-mark.svg',
    'vendor/qr/jsQR.js', 'electron/stale-output.tmp',
    'dist/KINAN-Browser-Setup-v0.0.0-x64.exe', 'dist/win-unpacked/KINAN Browser.exe', 'build/icon.ico',
    'build/vpn/wireguard.exe', 'scripts/qa.js', 'ui/settings/01-core.js', 'docs/RELEASE_NOTES.md',
    'package-lock.json', 'electron/main.js.bak.orig', 'ui/index.html~', 'assets/kinan-mark.svg.tmp', 'electron/main.js.bak', 'assets/kinan-mark.svg.old', 'vendor/qr/jsQR.js.orig', 'electron/debug.log', 'ui/index.html.swp'
  ];
  for (const relative of fakeFiles) {
    const file = path.join(fakeApp, relative);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, 'fixture\n');
  }
  const temporaryFiles = inventory(fakeApp, build.files,
    ['package.json', 'electron/main.js', 'ui/index.html', 'ui/theme-system.css', 'assets/kinan-mark.svg',
      'vendor/qr/jsQR.js'],
    ['dist/KINAN-Browser-Setup-v0.0.0-x64.exe', 'dist/win-unpacked/KINAN Browser.exe', 'build/icon.ico',
      'build/vpn/wireguard.exe', 'scripts/qa.js', 'ui/settings/01-core.js', 'docs/RELEASE_NOTES.md',
      'package-lock.json'],
    ['electron/stale-output.tmp', 'electron/main.js.bak.orig', 'ui/index.html~', 'assets/kinan-mark.svg.tmp', 'electron/main.js.bak', 'assets/kinan-mark.svg.old', 'vendor/qr/jsQR.js.orig', 'electron/debug.log', 'ui/index.html.swp']);
  assert.deepEqual(temporaryFiles, [], 'temporary or backup files in packaged source roots must be excluded');

  resource('build/vpn', 'vpn',
    ['wireguard.exe', 'wg.exe', 'KINAN VPN Broker.exe', 'wireproxy.exe',
      'wireproxy-LICENSE.txt', 'wireproxy-provenance.json', 'LICENSE.txt', 'provenance.json',
      'wireguard-tools-' + TOOLS.commit + '.zip'],
    ['old-tool.exe', 'wireguard-tools-old.zip', 'builder.log', 'cache/staging.tmp',
      'wireguard.exe.bak', 'wg.tmp', 'provenance.json.old', 'wireproxy.exe~']);

  const models = Object.entries(MODELS).flatMap(([pair, model]) =>
    ['model', 'lex', 'vocab'].map(part => 'models/' + pair + '/' + fileName(part, model.key)));
  resource('build/translation', 'translation',
    ['manifest.json', 'LICENSE-MPL-2.0.txt', 'NOTICE.txt', ...ENGINE.files.map(file => 'engine/' + path.basename(file)), ...models],
    ['engine/stale.js', 'models/ar-en/stale.gz', 'models/stale/model.gz', 'cache.tar.gz',
      'manifest.json.bak', 'engine/translator-worker.js.map', 'engine/bergamot-translator-worker.wasm.tmp',
      'models/ar-en/model.aren.intgemm.alphas.bin.gz.old', 'models/en-ar/vocab.enar.spm.gz~']);
  resource('build/summary-engine', 'summary-engine', ['summarizer-worker.js'],
    ['stale-worker.js', 'summarizer-worker.js.bak', 'summarizer-worker.tmp.js']);
  resource('build/snap', 'snap', ['KINAN Snap.exe'], ['stale.exe', 'KINAN Snap.exe.old', 'KINAN Snap.tmp.exe']);
  const icons = fs.readdirSync(path.join(root, 'windows/jumplist')).filter(file => file.endsWith('.ico'));
  assert(icons.length);
  resource('windows/jumplist', 'jumplist', icons, ['cache.txt', 'stale.ico.bak', 'stale.png']);
  console.log('packaging inventory QA passed (electron-builder file matcher; source fixtures only)');
} finally {
  fs.rmSync(temp, {recursive: true, force: true});
}
