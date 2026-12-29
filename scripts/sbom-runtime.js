'use strict';

// Declared Windows packaging inputs that npm's lockfile-only SBOM cannot see.
// SHA-256 identifies files present in the source/staging tree, not extracted
// bytes from a signed Windows artifact. Missing staged files are never attested.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {TOOLS} = require('./build-vpn');
const {ENGINE, MODELS, fileName} = require('./build-translation');

const property = (name, value) => ({name: 'kinan:' + name, value});
const HASH_CHUNK = 64 * 1024;
const sameInput = (a, b) => a.isFile() && b?.isFile() && a.dev === b.dev && a.ino === b.ino &&
  a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
function hashInput(file, expected, label) {
  // Read one bounded chunk at a time. If the inventory input changes mid-read,
  // fail this inventory instead of attaching evidence to mixed or stale bytes.
  const fail = () => { throw Error('SBOM input changed during hashing: ' + label); };
  const fd = fs.openSync(file, process.platform === 'win32' ? 'r' : fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
  try {
    if (!sameInput(expected, fs.fstatSync(fd))) fail();
    const hash = crypto.createHash('sha256'), buffer = Buffer.allocUnsafe(HASH_CHUNK);
    for (let at = 0; at < expected.size;) {
      const n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, expected.size - at), at);
      if (!n) fail();
      hash.update(buffer.subarray(0, n));
      at += n;
    }
    if (!sameInput(expected, fs.fstatSync(fd)) || !sameInput(expected, fs.lstatSync(file, {throwIfNoEntry: false}))) fail();
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}
const make = (id, name, {type = 'library', version, license, url, files = []} = {}) => ({
  id, type, name, version, license, url, files
});
const app = (file) => ({input: file, target: 'resources/app.asar/' + file});
const staged = (dest, file) => ({input: 'build/' + dest + '/' + file, target: 'resources/' + dest + '/' + file, generated: true});
function list(root, directory) {
  return fs.readdirSync(path.join(root, directory), {withFileTypes: true})
    .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    .flatMap(entry => {
      const relative = directory + '/' + entry.name;
      if (entry.isDirectory()) return list(root, relative);
      if (!entry.isFile()) throw Error('unexpected inventory input: ' + relative);
      return [relative];
    });
}
function runtimeCatalog(root, pkg) {
  const windowsRuntime = /^github:castlabs\/electron-releases#v(.+)$/.exec(pkg.devDependencies.electron);
  if (!windowsRuntime) throw Error('unsupported Windows runtime pin for SBOM');
  const vpn = require('./build-vpn');
  const pdf = (file) => app('vendor/pdf/' + file);
  const pdfTree = (directory) => list(root, 'vendor/pdf/' + directory).map(app);
  const library = (id, name, version, license, file) => make(id, name, {version, license, files: [file]});
  return [
    make('electron', 'castLabs Electron for Content Security', {type: 'application', version: windowsRuntime[1],
      url: 'https://github.com/castlabs/electron-releases', files: [{target: 'Windows Electron distribution', generated: true}]}),
    library('darkreader', 'Dark Reader', '4.9.135', 'MIT', app('vendor/darkreader/darkreader.js')),
    make('pdfjs', 'pdfjs-dist', {version: '6.5.438', license: 'Apache-2.0',
      files: [pdf('pdfjs/pdf.min.mjs'), pdf('pdfjs/pdf.worker.min.mjs'), ...pdfTree('pdfjs/cmaps'), ...pdfTree('pdfjs/standard_fonts')]}),
    make('pdfjs-decoders', 'PDF.js image decoder bundle', {version: '6.4.299', files: pdfTree('pdfjs/wasm')}),
    library('pdf-lib', '@cantoo/pdf-lib', '2.11.1', 'MIT', pdf('pdf-lib.min.js')),
    library('fontkit', '@pdf-lib/fontkit', '1.1.1', 'MIT', pdf('fontkit.umd.min.js')),
    library('bidi-js', 'bidi-js', '1.1.0', 'MIT', pdf('bidi.min.js')),
    library('qr-generator', 'qrcode-generator', '1.4.4', 'MIT', pdf('qrcode-generator.js')),
    library('jsqr', 'jsQR', '1.4.0', 'Apache-2.0', app('vendor/qr/jsQR.js')),
    make('fonts', 'Bundled typefaces', {type: 'data', files: [...list(root, 'assets/fonts').map(app), ...pdfTree('signature-fonts')]}),
    make('adblock-data', 'Bundled filtering lists and scriptlet resources', {type: 'data', files: list(root, 'assets/adblock').filter(file => file !== 'assets/adblock/.gitattributes').map(app)}),
    make('wireguard', 'WireGuard for Windows', {type: 'application', version: vpn.WIREGUARD_VERSION,
      url: 'https://git.zx2c4.com/wireguard-windows/', files: ['wireguard.exe', 'provenance.json', 'LICENSE.txt'].map(file => staged('vpn', file))}),
    make('wg-tools', 'wireguard-tools', {type: 'application', version: TOOLS.version, license: 'GPL-2.0-only',
      url: 'https://git.zx2c4.com/wireguard-tools/', files: ['wg.exe', 'wireguard-tools-' + TOOLS.commit + '.zip'].map(file => staged('vpn', file))}),
    make('wireproxy', 'wireproxy', {type: 'application', version: vpn.WIREPROXY.version, license: 'ISC',
      url: 'https://github.com/whyvl/wireproxy', files: ['wireproxy.exe', 'wireproxy-LICENSE.txt', 'wireproxy-provenance.json'].map(file => staged('vpn', file))}),
    make('translation', ENGINE.name, {version: ENGINE.version, license: 'MPL-2.0', url: ENGINE.source,
      files: [...ENGINE.files.map(file => 'engine/' + path.basename(file)), 'manifest.json', 'LICENSE-MPL-2.0.txt', 'NOTICE.txt'].map(file => staged('translation', file))}),
    ...Object.entries(MODELS).map(([pair, model]) => make('translation-model-' + pair, 'Firefox Translations model (' + pair + ')',
      {type: 'data', license: 'MPL-2.0', url: 'https://github.com/mozilla/translations',
       files: ['model', 'lex', 'vocab'].map(part => staged('translation', 'models/' + pair + '/' + fileName(part, model.key)))})),
    make('vpn-broker', 'KINAN VPN Broker', {type: 'application', version: pkg.version, files: [staged('vpn', 'KINAN VPN Broker.exe')]}),
    make('snap', 'KINAN Snap', {type: 'application', version: pkg.version, files: [staged('snap', 'KINAN Snap.exe')]}),
    make('recovery-key', 'KINAN Recovery Key', {type: 'application', version: pkg.version, files: [staged('recovery-key', 'KINAN Recovery Key.exe')]}),
    make('summary', 'KINAN Summary Worker', {version: pkg.version, files: [
      app('electron/summary-engine/summarizer-worker.js'), staged('summary-engine', 'summarizer-worker.js')]}),
    make('jumplist', 'KINAN Jump List icons', {type: 'data', version: pkg.version,
      files: list(root, 'windows/jumplist').filter(file => file.endsWith('.ico')).map(input => ({
        input, target: 'resources/jumplist/' + path.basename(input)
      }))})
  ];
}

function addPackagedRuntime(sbom, root, pkg) {
  const metadata = sbom.metadata;
  const appRef = metadata?.component?.['bom-ref'];
  const graph = sbom.dependencies?.find(node => node.ref === appRef);
  if (!appRef || !graph || !Array.isArray(graph.dependsOn) || !sbom.components?.length) {
    throw Error('npm SBOM is missing its application component or dependency graph');
  }
  Object.assign(metadata.component, {type: 'application', name: 'kinan-browser', description: 'KINAN Browser for Windows'});
  metadata.properties = [...(metadata.properties || []),
    property('inventory', 'npm lockfile plus Windows packaging inputs; no signed artifact inspection')];
  for (const row of runtimeCatalog(root, pkg)) {
    const ref = 'kinan-runtime:' + row.id;
    if (sbom.components.some(component => component['bom-ref'] === ref)) throw Error('duplicate SBOM component: ' + ref);
    const files = row.files.map(({input, target, generated}) => {
      const source = input && path.join(root, input);
      const stat = source ? fs.lstatSync(source, {throwIfNoEntry: false}) : undefined;
      if (stat ? !stat.isFile() : !generated) throw Error('invalid SBOM packaging input: ' + input);
      return {
        type: 'file', name: target,
        ...(stat ? {hashes: [{alg: 'SHA-256', content: hashInput(source, stat, input)}]} : {}),
        properties: [property('evidence', stat ? generated ? 'staged-input' : 'source-input' : 'declared-only'),
          ...(input ? [property('input', input)] : [])]
      };
    });
    const component = {type: row.type, name: row.name, 'bom-ref': ref, scope: 'required', components: files};
    if (row.version) component.version = row.version;
    if (row.license) component.licenses = [{license: {id: row.license}}];
    if (row.url) component.externalReferences = [{type: 'vcs', url: row.url}];
    sbom.components.push(component);
    sbom.dependencies.push({ref, dependsOn: []});
    graph.dependsOn.push(ref);
  }
  return sbom;
}
module.exports = {addPackagedRuntime, runtimeCatalog};
