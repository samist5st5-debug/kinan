'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {FileMatcher} = require('app-builder-lib/out/fileMatcher');
const {Minimatch} = require('minimatch');
const pkg = require('../package.json');
const {runtimeCatalog, addPackagedRuntime} = require('./sbom-runtime');
const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-runtime-sbom-'));
const evidence = file => file.properties.find(prop => prop.name === 'kinan:evidence').value;
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

try {
  const dist = path.join(tmp, 'dist');
  const docs = path.join(tmp, 'docs');
  execFileSync(process.execPath, [path.join(__dirname, 'generate-sbom.js'), dist, docs], {cwd: root, stdio: 'pipe'});
  const bom = JSON.parse(fs.readFileSync(path.join(docs, 'sbom.cdx.json'), 'utf8'));
  assert.equal(bom.bomFormat, 'CycloneDX');
  const appRef = bom.metadata.component['bom-ref'];
  const deps = bom.dependencies.find(node => node.ref === appRef).dependsOn;
  const runtime = id => bom.components.find(component => component['bom-ref'] === 'kinan-runtime:' + id);
  for (const packageName of ['@ghostery/adblocker', 'yauzl']) {
    const dep = bom.components.find(component => component.name === packageName);
    assert(dep && deps.includes(dep['bom-ref']));
  }
  assert.equal(runtime('electron').version, pkg.devDependencies.electron.split('#v')[1]);
  assert(!bom.components.some(component => component.name === 'electron-builder'));
  for (const component of bom.components.filter(component => component['bom-ref'].startsWith('kinan-runtime:'))) {
    assert(deps.includes(component['bom-ref']));
    assert(bom.dependencies.some(node => node.ref === component['bom-ref']));
  }
  const jsqr = runtime('jsqr').components[0];
  assert.equal(evidence(jsqr), 'source-input');
  assert.equal(jsqr.hashes[0].content, hash(path.join(root, 'vendor/qr/jsQR.js')));
  const electron = runtime('electron').components[0];
  assert.equal(evidence(electron), 'declared-only');
  assert(!electron.hashes);

  // Exercise both generated states with controlled fixture bytes, no real native tools.
  const fixture = path.join(tmp, 'project');
  const catalog = runtimeCatalog(root, pkg);
  const files = catalog.flatMap(component => component.files).filter(file => file.input);
  assert.equal(new Set(files.map(file => file.target)).size, files.length);
  const appFilter = new FileMatcher(root, path.join(tmp, 'packed'), value => value, pkg.build.files).createFilter();
  for (const file of files) {
    if (file.target.startsWith('resources/app.asar/')) {
      const source = path.join(root, file.input);
      assert(appFilter(source, fs.statSync(source)), file.input + ' excluded by app packaging');
    }
    if (file.generated && file.input !== 'build/snap/KINAN Snap.exe') continue;
    const target = path.join(fixture, file.input);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    if (file.generated) {
      const bytes = Buffer.alloc(150000, 0x41);
      bytes.write('distinct fixture tail', bytes.length - 24);
      fs.writeFileSync(target, bytes);
    }
    else fs.copyFileSync(path.join(root, file.input), target);
  }

  // Cross-check every extraResources filter in both directions, so a change
  // to packaging or catalog cannot silently drop an expected component.
  for (const {from, to, filter} of pkg.build.extraResources) {
    const map = files.filter(file => file.target.startsWith('resources/' + to + '/'));
    assert(map.length, to);
    assert(map.every(file => file.input === from + '/' + file.target.slice(('resources/' + to + '/').length)));
    const names = map.map(file => file.input.slice((from + '/').length));
    const patterns = filter.map(pattern => new Minimatch(pattern));
    for (const name of names) assert(patterns.some(pattern => pattern.match(name)), name);
    for (const pattern of patterns) assert(names.some(name => pattern.match(name)), pattern.pattern);
  }
  const input = {metadata: {component: {'bom-ref': 'fixture'}}, components: [{name: 'fixture-dependency'}],
    dependencies: [{ref: 'fixture', dependsOn: []}]};
  const stagedPath = path.join(fixture, 'build/snap/KINAN Snap.exe');
  const readFile = fs.readFileSync;
  fs.readFileSync = function (target, ...args) {
    assert.notEqual(target, stagedPath, 'inventory must not allocate the whole staged fixture');
    return readFile.call(this, target, ...args);
  };
  let generated;
  try { generated = addPackagedRuntime(structuredClone(input), fixture, pkg); }
  finally { fs.readFileSync = readFile; }
  const findFile = name => generated.components.flatMap(component => component.components || []).find(file => file.name === name);
  const snap = findFile('resources/snap/KINAN Snap.exe');
  assert.equal(evidence(snap), 'staged-input');
  assert.equal(snap.hashes[0].content, hash(path.join(fixture, 'build/snap/KINAN Snap.exe')));
  const wg = findFile('resources/vpn/wg.exe');
  assert.equal(evidence(wg), 'declared-only');
  assert(!wg.hashes);
  // Fake samples that must stay clearly distinct (audit A-7.6). This is a source/staging inventory
  // check with fixture bytes only; it is not an inspection of the actual installer or its contents.
  const snapBytes = fs.readFileSync(stagedPath);
  const snapOf = bomDoc => bomDoc.components.flatMap(component => component.components || [])
    .find(file => file.name === 'resources/snap/KINAN Snap.exe');
  // Missing staged file: declared-only, with no hash attested for bytes that are not there.
  fs.rmSync(stagedPath);
  const missing = snapOf(addPackagedRuntime(structuredClone(input), fixture, pkg));
  assert.equal(evidence(missing), 'declared-only', 'missing staged file is declared-only');
  assert(!missing.hashes, 'missing staged file carries no hash');
  // Different bytes: the inventory hash changes with them, so a mismatch against an earlier
  // inventory is visible instead of silently reusing the old digest.
  fs.writeFileSync(stagedPath, Buffer.concat([snapBytes, Buffer.from('different fixture bytes')]));
  const mismatched = snapOf(addPackagedRuntime(structuredClone(input), fixture, pkg));
  assert.equal(evidence(mismatched), 'staged-input');
  assert.notEqual(mismatched.hashes[0].content, snap.hashes[0].content, 'changed bytes change the hash');
  assert.equal(mismatched.hashes[0].content, hash(stagedPath));
  fs.writeFileSync(stagedPath, snapBytes);
  // Extra file beside the staged one: not catalogued, and the known component is unchanged.
  const extraPath = path.join(fixture, 'build/snap/extra-fixture.exe');
  fs.writeFileSync(extraPath, 'extra fixture\n');
  const withExtra = addPackagedRuntime(structuredClone(input), fixture, pkg);
  assert(!withExtra.components.flatMap(component => component.components || [])
    .some(file => file.name.includes('extra-fixture')), 'extra file is not catalogued');
  assert.equal(snapOf(withExtra).hashes[0].content, snap.hashes[0].content, 'extra file changes nothing known');
  fs.rmSync(extraPath);
  // Missing source file: a hard error, unlike a missing staged file above.
  const sourcePath = path.join(fixture, 'vendor/qr/jsQR.js');
  const sourceBytes = fs.readFileSync(sourcePath);
  fs.rmSync(sourcePath);
  assert.throws(() => addPackagedRuntime(structuredClone(input), fixture, pkg),
    /invalid SBOM packaging input: vendor\/qr\/jsQR\.js/, 'missing source file is an error, not declared-only');
  fs.writeFileSync(sourcePath, sourceBytes);
  const read = fs.readSync;
  let changed = false;
  fs.readSync = function (...args) {
    const bytes = read.apply(this, args);
    // Change a normal fixture on its first chunk; an inconsistent digest is not evidence.
    if (!changed && args[4] === 0 && fs.fstatSync(args[0]).size === 150000) {
      fs.appendFileSync(stagedPath, '\nfixture generation changed\n');
      changed = true;
    }
    return bytes;
  };
  try {
    assert.throws(() => addPackagedRuntime(structuredClone(input), fixture, pkg), /SBOM input changed during hashing: build\/snap\//);
    assert(changed);
  } finally { fs.readSync = read; }
  console.log('PASS runtime SBOM (fixture inventory, not an installer inspection): npm graph preserved; packaging coverage, source/staged/declared evidence and missing/mismatched/extra fake samples checked offline');
} finally { fs.rmSync(tmp, {recursive: true, force: true}); }
