'use strict';
// Update manifest parsing, version comparison and detached Ed25519 signature
// verification. The manifest is the exact JSON file published next to
// latest.json.sig; the signature covers those bytes, so no canonicalization is
// needed. The installer itself is verified separately by SHA-256 and size.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = 1;
const APP = 'kinan-browser';
const CHANNELS = new Set(['stable', 'beta', 'dev']);
const ARCHES = new Set(['x64', 'arm64', 'ia32']);
const SETUP = /^KINAN-Browser-Setup-v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?-(x64|arm64|ia32)\.exe$/;

function parseVersion(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(value || '').trim());
  if (!match) return null;
  return { parts: [+match[1], +match[2], +match[3]], pre: match[4] ? match[4].split('.') : [] };
}

function compareVersions(a, b) {
  const left = parseVersion(a), right = parseVersion(b);
  if (!left || !right) throw Error('Invalid version');
  for (let i = 0; i < 3; i++) if (left.parts[i] !== right.parts[i]) return left.parts[i] - right.parts[i];
  if (!left.pre.length && !right.pre.length) return 0;
  if (!left.pre.length) return 1;
  if (!right.pre.length) return -1;
  for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i++) {
    if (left.pre[i] === undefined) return -1;
    if (right.pre[i] === undefined) return 1;
    const l = /^\d+$/.test(left.pre[i]) ? +left.pre[i] : left.pre[i];
    const r = /^\d+$/.test(right.pre[i]) ? +right.pre[i] : right.pre[i];
    if (l === r) continue;
    if (typeof l === 'number' && typeof r === 'number') return l - r;
    if (typeof l === 'number') return -1;
    if (typeof r === 'number') return 1;
    return l < r ? -1 : 1;
  }
  return 0;
}

function isHttps(value) {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

function isLocalHttp(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === '[::1]' || url.hostname === 'localhost');
  } catch { return false; }
}

function isFile(value) {
  try { return new URL(value).protocol === 'file:'; } catch { return false; }
}

function validateManifest(value, options = {}) {
  const errors = [];
  const current = options.version || '0.0.0';
  const arch = options.arch || process.arch;
  const channel = options.channel || 'stable';
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['manifest is not an object'];
  if (value.schema !== SCHEMA) errors.push('unsupported schema');
  if (value.app !== APP) errors.push('wrong application id');
  if (!CHANNELS.has(value.channel) || value.channel !== channel) errors.push('wrong channel');
  if (!parseVersion(value.version)) errors.push('invalid version');
  else if (compareVersions(value.version, current) <= 0) errors.push('manifest is not newer than the running version');
  if (!ARCHES.has(arch)) errors.push('unsupported architecture');
  if (value.arch !== arch) errors.push('wrong architecture');
  if (typeof value.file !== 'string' || !SETUP.test(value.file)) errors.push('invalid installer name');
  else {
    if (value.file.split('-').at(-1) !== arch + '.exe') errors.push('installer architecture mismatch');
    const fileVersion = SETUP.exec(value.file);
    const version = fileVersion ? `${fileVersion[1]}.${fileVersion[2]}.${fileVersion[3]}${fileVersion[4] ? '-' + fileVersion[4] : ''}` : '';
    if (parseVersion(value.version) && version && version !== value.version) errors.push('installer version mismatch');
  }
  if (typeof value.url !== 'string') errors.push('missing installer url');
  else {
    if (!isHttps(value.url) && !(options.allowLocal && isLocalHttp(value.url)) && !(options.allowFile && isFile(value.url))) errors.push('installer url must use https');
    try {
      const url = new URL(value.url);
      if (path.basename(url.pathname) !== value.file) errors.push('installer url does not match file');
    } catch { errors.push('invalid installer url'); }
  }
  if (typeof value.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(value.sha256)) errors.push('invalid sha256');
  if (!Number.isSafeInteger(value.size) || value.size <= 0) errors.push('invalid size');
  if (value.publishedAt !== undefined && Number.isNaN(Date.parse(value.publishedAt))) errors.push('invalid publishedAt');
  if (value.notes !== undefined && typeof value.notes !== 'string') errors.push('invalid notes');
  if (value.minimumVersion !== undefined && !parseVersion(value.minimumVersion)) errors.push('invalid minimumVersion');
  if (value.minimumVersion && parseVersion(current) && compareVersions(current, value.minimumVersion) < 0) errors.push('running version is below minimumVersion');
  return errors;
}

function verifyDetached(bytes, signature, publicKey) {
  let sig;
  try { sig = Buffer.from(String(signature || '').trim(), 'base64'); } catch { return false; }
  if (!sig.length) return false;
  try { return crypto.verify(null, Buffer.from(bytes), publicKey, sig); } catch { return false; }
}

function signManifest(bytes, privateKey) {
  return crypto.sign(null, Buffer.from(bytes), privateKey).toString('base64') + '\n';
}

function readPublicKey(file) {
  const pem = fs.readFileSync(file, 'utf8');
  if (!/BEGIN PUBLIC KEY/.test(pem)) throw Error('Update public key is not a PEM public key');
  return crypto.createPublicKey(pem);
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

module.exports = {
  SCHEMA, APP, CHANNELS, parseVersion, compareVersions,
  validateManifest, verifyDetached, signManifest, readPublicKey, sha256File, isLocalHttp, isFile
};
