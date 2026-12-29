'use strict';
// Runtime dependency audit. Fails on high/critical advisories by default;
// `--warn` prints them without failing, and `--omit dev` is always used because
// dev-only build tools are not shipped (Electron, which is shipped, is checked by engine-audit.js).
// Network access is required.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { auditEngine } = require('./engine-audit.js');

const root = path.join(__dirname, '..');
const warnOnly = process.argv.includes('--warn');
const auditArgs = ['audit', '--json', '--omit', 'dev'];
const result = process.platform === 'win32'
  ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm ' + auditArgs.join(' ')], { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  : spawnSync('npm', auditArgs, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
let report;
try { report = JSON.parse(result.stdout || '{}'); } catch {
  console.error('Could not parse npm audit output');
  if (!warnOnly) process.exit(1);
  process.exit(0);
}
const levels = ['info', 'low', 'moderate', 'high', 'critical'];
const vulnerabilities = report?.vulnerabilities || {};
const counts = report?.metadata?.vulnerabilities || {};
const npmAvailable = !report?.error && !result.error && (result.status === 0 || Object.keys(vulnerabilities).length > 0) &&
  levels.every(level => Number.isSafeInteger(counts[level]) && counts[level] >= 0);
const severe = Object.entries(vulnerabilities).filter(([, item]) => ['high', 'critical'].includes(item.severity));
const summary = levels.map(level => level + '=' + (npmAvailable ? counts[level] : 'unknown')).join(' ');
console.log('Dependency audit: ' + summary);
for (const [name, item] of severe) console.log('- ' + item.severity + ': ' + name + (item.via?.length ? ' (' + item.via.map((via) => typeof via === 'string' ? via : via.title).filter(Boolean).join('; ') + ')' : ''));
if (report?.error) console.error('npm audit error: ' + JSON.stringify(report.error));
if (result.status !== 0 && !Object.keys(vulnerabilities).length) {
  console.error('npm audit failed: ' + (result.stderr || 'unknown error').trim().slice(0, 500));
  if (!warnOnly) process.exit(1);
}
if (severe.length && !warnOnly) {
  console.error('FAIL dependency audit: ' + severe.length + ' high/critical runtime advisories');
  process.exit(1);
}
(async () => {
  let engine;
  try {
    engine = await auditEngine(require(path.join(root, 'node_modules', 'electron', 'package.json')).version);
  } catch (error) {
    engine = { failures: ['engine check could not run: ' + error.message], warnings: [] };
  }
  if (engine.version) console.log('Engine: Electron ' + engine.version + ', Chromium ' + (engine.chrome || 'unknown'));
  for (const line of engine.warnings) console.log('- warning: ' + line);
  for (const line of engine.failures) console.log('- ' + line);
  if (engine.failures.length && !warnOnly) {
    console.error('FAIL dependency audit: engine');
    process.exit(1);
  }
  // --warn deliberately leaves the exit policy unchanged, not the reported result.
  const findings = severe.length > 0 || counts.high > 0 || counts.critical > 0 || engine.failures.length > 0;
  const verdict = findings ? 'findings' : !npmAvailable ? 'incomplete' : 'clear';
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'dependency-audit.json'), JSON.stringify({ checkedAt: new Date().toISOString(), verdict, npmAvailable, counts: npmAvailable ? counts : null, severe: severe.map(([name]) => name), engine }, null, 2) + '\n');
  if (verdict === 'findings') {
    console.warn('WARNING dependency audit: runtime or engine findings; see the audit report.');
    if (!warnOnly) process.exitCode = 1;
  }
  else if (verdict === 'incomplete') {
    console.warn('INCOMPLETE dependency audit: npm result unavailable; cannot report a pass.');
    if (!warnOnly) process.exitCode = 1;
  }
  else console.log('PASS dependency audit: no high/critical runtime advisories or engine failures.');
})();
