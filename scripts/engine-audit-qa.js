'use strict';
// The engine part of the dependency audit (engine-audit.js), with a fixed release index. No network.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { assessEngine, auditEngine } = require('./engine-audit.js');
const releases = [['47.0.0-nightly.1', 'n'], ['45.2.1', '156.0.1'], ['45.5.0', '156.0.9'], ['45.10.0', '156.1.0'], ['44.3.0', '150.0.1'], ['43.1.0', '148.0.1'], ['42.9.0', '146.0.1']]
  .map(([version, chrome]) => ({ version, chrome }));
const behind = assessEngine({ installed: '45.2.1+wvcus', releases, advisories: {} });
assert.equal(behind.version, '45.2.1');
assert.equal(behind.chrome, '156.0.1');
assert.deepEqual(behind.latest, { version: '45.10.0', chrome: '156.1.0' }, 'the newest by number, not by text');
assert.deepEqual(behind.failures, [], 'behind in the same major is not a failure');
assert.match(behind.warnings.join(), /behind 45\.10\.0/);
assert.deepEqual(assessEngine({ installed: '45.10.0', releases, advisories: {} }).warnings, []);
assert.match(assessEngine({ installed: '42.9.0', releases, advisories: {} }).failures.join(), /no longer supported/);
const bad = assessEngine({ installed: '45.10.0', releases, advisories: { electron: [{ severity: 'high', title: 'X' }, { severity: 'low', title: 'Y' }] } });
assert.equal(bad.failures.length, 1);
assert.equal(bad.warnings.length, 1);
assert.match(assessEngine({ installed: '99.0.0', releases, advisories: {} }).failures.join(), /not in the release index/);
(async () => {
  const asked = [];
  const result = await auditEngine('45.2.1+wvcus', async (url, init) => { asked.push([url, init?.body]); return { ok: true, json: async () => (init?.body ? {} : releases) }; });
  assert.equal(result.failures.length, 0);
  assert.equal(asked[1][1], '{"electron":["45.2.1"]}', 'only the engine version is sent');
  await assert.rejects(auditEngine('45.2.1', async () => ({ ok: false, status: 503 })), /503/);
  assert(fs.readFileSync(path.join(__dirname, 'dependency-audit.js'), 'utf8').includes('auditEngine('), 'the dependency audit runs the engine check');
  console.log('PASS engine audit: version and Chromium, unsupported major, advisories, behind-patch warning, failed lookups.');
})().catch((error) => { console.error(error); process.exit(1); });
