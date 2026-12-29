'use strict';
// Unit checks for the update manifest: version ordering, manifest validation,
// detached Ed25519 signatures and SHA-256 installer verification. The real
// update flow is exercised by scripts/update-runtime.js.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  parseVersion, compareVersions, validateManifest, verifyDetached, signManifest,
  readPublicKey, sha256File, SCHEMA
} = require('../electron/update-manifest.js');

assert.deepEqual(parseVersion('1.2.3'), { parts: [1, 2, 3], pre: [] });
assert.equal(parseVersion('1.2'), null);
assert.ok(compareVersions('0.9.58', '0.9.57') > 0);
assert.ok(compareVersions('0.9.57', '0.9.57') === 0);
assert.ok(compareVersions('1.0.0-beta.1', '1.0.0') < 0);
assert.ok(compareVersions('1.0.0-beta.2', '1.0.0-beta.1') > 0);
assert.ok(compareVersions('1.0.0-beta.10', '1.0.0-beta.2') > 0);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-update-manifest-'));
(async () => {
try {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicFile = path.join(dir, 'update-public-key.pem');
  fs.writeFileSync(publicFile, publicKey.export({ type: 'spki', format: 'pem' }));
  assert.equal(readPublicKey(publicFile).type, 'public');

  const installer = path.join(dir, 'KINAN-Browser-Setup-v0.9.58-x64.exe');
  fs.writeFileSync(installer, Buffer.from('kinan installer fixture\n'.repeat(20)));
  const digest = crypto.createHash('sha256').update(fs.readFileSync(installer)).digest('hex');
  assert.equal(await sha256File(installer), digest);

  const manifest = {
    schema: SCHEMA,
    app: 'kinan-browser',
    channel: 'stable',
    version: '0.9.58',
    arch: 'x64',
    file: path.basename(installer),
    url: 'https://updates.kinan.example/' + path.basename(installer),
    sha256: digest,
    size: fs.statSync(installer).size,
    publishedAt: '2026-11-08T00:00:00Z',
    notes: 'test release',
    minimumVersion: '0.9.50'
  };
  const has = (errors, expected) => assert.ok(errors.includes(expected), 'expected ' + JSON.stringify(expected) + ' in ' + JSON.stringify(errors));
  assert.deepEqual(validateManifest(manifest, { version: '0.9.57', arch: 'x64', channel: 'stable' }), []);
  assert(compareVersions('1.0.0-2','1.0.0-10a')<0,'numeric identifiers precede identifiers with letters');
  const local={...manifest,url:'http://127.0.0.1/'+manifest.file};
  has(validateManifest(local,{version:'0.9.57',arch:'x64'}),'installer url must use https');
  assert.deepEqual(validateManifest(local,{version:'0.9.57',arch:'x64',allowLocal:true}),[]);
  has(validateManifest(manifest, { version: '0.9.57', arch: 'arm64', channel: 'stable' }), 'wrong architecture');
  has(validateManifest(manifest, { version: '0.9.58', arch: 'x64', channel: 'stable' }), 'manifest is not newer than the running version');
  has(validateManifest({ ...manifest, url: 'http://updates.kinan.example/file.exe' }, { version: '0.9.57', arch: 'x64', channel: 'stable' }), 'installer url must use https');
  has(validateManifest({ ...manifest, file: 'KINAN-Browser-Setup-v0.9.58-x64.exe.bak' }, { version: '0.9.57', arch: 'x64', channel: 'stable' }), 'invalid installer name');
  has(validateManifest({ ...manifest, sha256: 'abc' }, { version: '0.9.57', arch: 'x64', channel: 'stable' }), 'invalid sha256');
  has(validateManifest(manifest, { version: '0.9.40', arch: 'x64', channel: 'stable' }), 'running version is below minimumVersion');

  const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  const signature = signManifest(bytes, privateKey);
  assert.equal(verifyDetached(bytes, signature, publicKey), true);
  assert.equal(verifyDetached(Buffer.from(bytes.toString().replace('0.9.58', '0.9.59')), signature, publicKey), false);
  assert.equal(verifyDetached(bytes, 'not-base64', publicKey), false);
  assert.equal(verifyDetached(bytes, signature, crypto.generateKeyPairSync('ed25519').publicKey), false);

  const tampered = Buffer.from(fs.readFileSync(installer));
  tampered[0] ^= 0xff;
  assert.notEqual(crypto.createHash('sha256').update(tampered).digest('hex'), digest);
  console.log('PASS update manifest: version ordering, schema validation, HTTPS/local URL policy, detached Ed25519 signatures and SHA-256 verification.');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
})().catch((error) => { console.error('UPDATE MANIFEST QA FAILED:', error); process.exitCode = 1; });
