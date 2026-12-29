'use strict';
// Produce a CycloneDX SBOM for the runtime dependency tree and SHA-256 checksums
// for every built EXE. Runs after `npm run dist` (postdist) or standalone:
//   node scripts/generate-sbom.js [dist-dir] [sbom-dir]
// The checksums belong beside the programs, because they are what verifies the file you are about to run.
// The SBOM is a build record nobody opens by hand, so it is written to docs/ and dist/ keeps only the two
// EXEs and the one checksum file.
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { addPackagedRuntime } = require('./sbom-runtime');

const root = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'dist'));
const sbomOut = path.resolve(process.argv[3] || path.join(root, 'docs'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(sbomOut, { recursive: true });

const npmArgs = ['sbom', '--sbom-format', 'cyclonedx', '--package-lock-only', '--omit', 'dev', '--offline'];
const raw = process.platform === 'win32'
  ? execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm ' + npmArgs.join(' ')], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
  })
  : execFileSync('npm', npmArgs, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const sbom = addPackagedRuntime(JSON.parse(raw), root, pkg);
const sbomFile = path.join(sbomOut, 'sbom.cdx.json');
fs.writeFileSync(sbomFile, JSON.stringify(sbom, null, 2) + '\n');
const components = Array.isArray(sbom.components) ? sbom.components.length : 0;
if (!components) throw Error('SBOM has no components');

const files = fs.readdirSync(out).filter((name) => /\.exe$/i.test(name)).sort();
const lines = [];
for (const name of files) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(path.join(out, name)));
  lines.push(hash.digest('hex') + '  ' + name);
}
if (lines.length) fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
console.log('SBOM: ' + sbomFile + ' (' + components + ' runtime components; source/staging inventory)');
if (lines.length) console.log('Checksums: ' + path.join(out, 'SHA256SUMS.txt') + ' (' + lines.length + ' EXE)');
