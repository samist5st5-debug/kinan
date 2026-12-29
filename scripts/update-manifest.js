'use strict';
// Build latest.json and latest.json.sig for a built installer. The signature is
// detached and covers the exact manifest bytes. Upload both files next to the
// installer; the app verifies the signature before it trusts any URL or hash.
// Usage:
//   node scripts/update-manifest.js --installer dist\KINAN-Browser-Setup-v0.9.58-x64.exe \
//     --base-url https://updates.example.com/stable --key ..\kinan-update-signing-key.pem
const fs = require('node:fs');
const path = require('node:path');
const { sha256File, signManifest, parseVersion } = require('../electron/update-manifest.js');

const options = Object.create(null);
const optionNames = new Set(['installer', 'base-url', 'key', 'out', 'channel', 'version', 'notes', 'notes-file', 'minimum-version']);
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i], key = arg.slice(2), value = process.argv[++i];
  if (!arg.startsWith('--') || !optionNames.has(key) || Object.hasOwn(options, key) || !value || value.startsWith('--'))
    throw Error('Unknown, repeated or valueless option: ' + arg);
  options[key] = value;
}
if (!options.installer || !options['base-url']) throw Error('--installer and --base-url are required');
if (options.notes && options['notes-file']) throw Error('Choose either --notes or --notes-file');
const MAX_NOTES_BYTES = 16 * 1024;
function readNotes(file) {
  const fd = fs.openSync(path.resolve(file), 'r');
  try {
    if (!fs.fstatSync(fd).isFile()) throw Error('Release notes must be a file');
    const buffer = Buffer.alloc(MAX_NOTES_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = fs.readSync(fd, buffer, length, buffer.length - length, null);
      if (!read) break;
      length += read;
    }
    if (length > MAX_NOTES_BYTES) throw Error('Release notes exceed ' + MAX_NOTES_BYTES + ' bytes');
    return buffer.toString('utf8', 0, length).trim();
  } finally { fs.closeSync(fd); }
}
const installer = path.resolve(options.installer || '');
const baseUrl = String(options['base-url'] || '').replace(/\/+$/, '');
const keyFile = path.resolve(options.key || process.env.KINAN_UPDATE_KEY || path.join(__dirname, '..', '..', 'kinan-update-signing-key.pem'));
const outDir = path.resolve(options.out || path.dirname(installer));
const channel = options.channel || 'stable';

(async () => {
if (!fs.existsSync(installer)) { console.error('Installer not found: ' + installer); process.exit(1); }
if (!/^https:\/\//.test(baseUrl) && !/^file:\/\//.test(baseUrl)) { console.error('--base-url must be https:// (file:// only for local QA)'); process.exit(1); }
const name = path.basename(installer);
const match = /^KINAN-Browser-Setup-v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)-(x64|arm64|ia32)\.exe$/.exec(name);
if (!match) { console.error('Installer name does not match KINAN-Browser-Setup-v<version>-<arch>.exe'); process.exit(1); }
const version = options.version || match[1];
if (!parseVersion(version)) throw Error('Invalid version: ' + version);
if (version !== match[1]) throw Error('--version must match the installer filename');
if (options['minimum-version'] && !parseVersion(options['minimum-version'])) throw Error('Invalid --minimum-version');
if (!['stable', 'beta', 'dev'].includes(channel)) { console.error('Invalid channel: ' + channel); process.exit(1); }
const notes = options.notes ? String(options.notes) : (options['notes-file'] ? readNotes(options['notes-file']) : '');
if (Buffer.byteLength(notes) > MAX_NOTES_BYTES) throw Error('Release notes exceed ' + MAX_NOTES_BYTES + ' bytes');
const manifest = {
  schema: 1,
  app: 'kinan-browser',
  channel,
  version,
  arch: match[2],
  file: name,
  url: baseUrl + '/' + encodeURIComponent(name),
  sha256: await sha256File(installer),
  size: fs.statSync(installer).size,
  publishedAt: new Date().toISOString()
};
if (notes) manifest.notes = notes;
if (options['minimum-version']) manifest.minimumVersion = options['minimum-version'];
const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
const signature = signManifest(bytes, fs.readFileSync(keyFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'latest.json'), bytes);
fs.writeFileSync(path.join(outDir, 'latest.json.sig'), signature);
console.log('Manifest: ' + path.join(outDir, 'latest.json'));
console.log('Signature: ' + path.join(outDir, 'latest.json.sig'));
console.log('Version: ' + version + ' ' + manifest.arch + ' ' + manifest.sha256 + ' ' + manifest.size + ' bytes');
})().catch((error) => { console.error('UPDATE MANIFEST FAILED:', error); process.exitCode = 1; });
