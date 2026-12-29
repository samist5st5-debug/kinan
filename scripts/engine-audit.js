'use strict';
// The shipped engine, for dependency-audit.js. Electron is a dev dependency (so "--omit dev" skips it) installed from
// castlabs' git, which npm audit does not read: its version is checked here against Electron's public release index
// and npm's advisories for "electron".
// Fails on: a major Electron no longer supports (it supports the latest three), or a high/critical advisory. A newer
// release in the same major is reported, not failed: the engine upgrade is the owner's decision.
const RELEASES = 'https://releases.electronjs.org/releases.json';
const ADVISORIES = 'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk';
const SUPPORTED_MAJORS = 3;
const stable = (version) => /^\d+\.\d+\.\d+$/.test(version);
const parts = (version) => version.split('.').map(Number);
const compare = (a, b) => { const x = parts(a), y = parts(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

function assessEngine({ installed, releases, advisories }) {
  const version = String(installed || '').split('+')[0];
  const list = (releases || []).filter((r) => stable(r.version)).sort((a, b) => compare(b.version, a.version));
  const own = list.find((r) => r.version === version);
  if (!own) return { version, chrome: '', latest: null, failures: ['Electron ' + version + ' is not in the release index'], warnings: [] };
  const majors = [...new Set(list.map((r) => parts(r.version)[0]))].slice(0, SUPPORTED_MAJORS);
  const latest = list.find((r) => parts(r.version)[0] === parts(version)[0]);
  const failures = [], warnings = [];
  if (!majors.includes(parts(version)[0])) failures.push('Electron ' + parts(version)[0] + ' is no longer supported (supported: ' + majors.join(', ') + ')');
  for (const item of advisories?.electron || []) {
    const line = item.severity + ': electron ' + version + ' (' + item.title + ')';
    (['high', 'critical'].includes(item.severity) ? failures : warnings).push(line);
  }
  if (latest.version !== version) warnings.push('Electron ' + version + ' (Chromium ' + own.chrome + ') is behind ' + latest.version + ' (Chromium ' + latest.chrome + ')');
  return { version, chrome: own.chrome, latest: { version: latest.version, chrome: latest.chrome }, failures, warnings };
}

async function auditEngine(installed, fetchImpl = fetch) {
  const json = async (url, init) => {
    const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw Error('HTTP ' + response.status + ' ' + url);
    return response.json();
  };
  const version = String(installed || '').split('+')[0];
  const [releases, advisories] = await Promise.all([json(RELEASES),
    json(ADVISORIES, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ electron: [version] }) })]);
  return assessEngine({ installed, releases, advisories });
}
module.exports = { assessEngine, auditEngine };
