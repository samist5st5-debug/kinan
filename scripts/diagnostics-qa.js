'use strict';
// Diagnostics bundle: allowlisted fields only, local account names removed,
// secrets and URL query values redacted, and the log tail parsed and counted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildDiagnostics, readLogTail, countKinds, scrubText, MAX_LOG_LINES } = require('../electron/diagnostics.js');

const home = 'C:\\Users\\PrivatePerson';
const userData = home + '\\AppData\\Roaming\\KINAN Browser';
const bundle = buildDiagnostics({
  app: { version: '0.9.58', packaged: true, channel: 'stable' },
  runtime: { platform: 'win32', arch: 'x64', processMemoryMB: 120, processCount: 4 },
  profile: { status: 'ready', safeMode: true, recovered: false, path: userData + '\\kinan-data.json' },
  services: [{ id: 'kinan.adblock', category: 'browser', scope: 'app', enabled: true, state: 'ready' }],
  logs: {
    path: userData + '\\logs\\kinan.log',
    entries: [{ at: '2026-11-08T00:00:00.000Z', kind: 'warn', message: 'open ' + userData + '\\x https://a.example/page?token=secret' }]
  },
  settings: { language: 'ar', token: 'top-secret', nested: { password: 'hunter2' } },
  flags: ['--kinan-safe-mode'],
  windows: { count: 1, tabs: 3, privateWindows: 0 }
}, { home, userData });

const text = JSON.stringify(bundle);
assert.ok(!text.includes('PrivatePerson'), 'the account name is removed from every path');
assert.ok(!text.includes('top-secret') && !text.includes('hunter2'), 'secret values are redacted');
assert.ok(!text.includes('?token='), 'URL query values are removed');
assert.equal(bundle.profile.path, '<userData>/kinan-data.json');
assert.equal(bundle.logs.path, '<userData>/logs/kinan.log');
assert.equal(bundle.profile.safeMode, true);
assert.equal(bundle.services.length, 1);
assert.equal(bundle.windows.tabs, 3);
assert.equal(bundle.logs.entries.length, 1);
assert.deepEqual(bundle.logs.counts, { warn: 1 });

assert.equal(scrubText('C:\\Users\\Other\\file.txt', { home }), '<home>\\file.txt');
const bearer = scrubText('Authorization: Bearer abc.def', { home });
assert.ok(!bearer.includes('abc.def'), 'a bearer value is redacted');
assert.equal(scrubText('password=hunter2', { home }), 'password=[redacted]');
const legacy = buildDiagnostics({logs:{entries:[
  {kind:'warn',message:'Authorization: Basic synthetic-auth\nCookie: one=synthetic-cookie; two=synthetic-extra\nrefresh_token=synthetic-refresh'},
  {kind:'error',message:'Load https://fake:synth-pass@host.example/synthetic-path?x=synthetic-query#synthetic-anchor'}
]}}, {home,userData});
const legacyText=JSON.stringify(legacy);
assert(!/synthetic-|synth-pass/.test(legacyText),'shared support bundle strips private fields from older raw logs');
assert.deepEqual(legacy.logs.entries.map(row=>row.message),[
  'Authorization=[redacted]\nCookie=[redacted]\nrefresh_token=[redacted]',
  'Load https://host.example'
]);
assert.deepEqual(legacy.logs.counts,{warn:1,error:1});

const localFiles = buildDiagnostics({ logs: { entries: [
  { kind: 'tab-renderer-gone', message: 'crashed 1 file:///C:/Users/Synthetic%20Account/Documents/synthetic-private.txt' },
  { kind: 'tab-renderer-gone', message: 'crashed 1 file://synthetic-server/synthetic-share/synthetic-private.txt' }
] } }, { home, userData });
assert.deepEqual(localFiles.logs.entries.map((row) => row.message), ['crashed 1 [file]', 'crashed 1 [file]']);

// Shareable diagnostics (round 3): a fake log entry carrying a local path and a file URL. What
// succeeded: the support copy hides the private account path in both forms and keeps the error code.
const supportEntry = buildDiagnostics({
  app: { version: '0.9.58' }, runtime: {}, profile: {}, services: [], settings: {}, flags: [], windows: {},
  logs: { path: userData + '\\logs\\kinan.log', entries: [
    { at: '2026-11-08T00:00:00.000Z', kind: 'error',
      message: 'EACCES open ' + userData + '\\kinan-data.json via file:///C:/Users/PrivatePerson/Documents/secret.txt' },
    { at: '2026-11-08T00:00:01.000Z', kind: 'error',
      message: 'EACCES open file:///C:/Users/OtherPerson/Documents/secret.txt' }
  ] }
}, { home, userData });
const supportText = JSON.stringify(supportEntry);
assert.ok(!supportText.includes('PrivatePerson') && !supportText.includes('OtherPerson'),
  'the support copy hides the private account in a local path and in a file URL');
assert.ok(supportText.includes('EACCES'), 'the error code stays in the support copy');
assert.ok(supportEntry.logs.entries[0].message.includes('<userData>'),
  'the userData path is replaced by its placeholder');

// Additional support paths lose both folder and filename, while error codes remain readable.
const pathCases = [
  ['EACCES open D:\\Private\\secret.txt', 'EACCES open <path>'],
  ["EACCES open 'D:\\Private Person\\private file.txt'", "EACCES open '<path>'"],
  ['EACCES open \\\\server\\share\\dir\\private-file.txt', 'EACCES open <unc>'],
  ['EACCES open \\\\server\\share', 'EACCES open <unc>'],
  ["EACCES open '\\\\server name\\share\\private file.txt'", "EACCES open '<unc>'"],
  ['EACCES open /home/privateperson/private-file.txt', 'EACCES open <home>'],
  ["EACCES open '/home/private person/private file.txt'", "EACCES open '<home>'"],
  ['see https://example.com/home/user/page and http://a.example/x/D:/Private/file', 'see https://example.com and http://a.example']
];
for(const [input,expected] of pathCases)assert.equal(scrubText(input,{home,userData}),expected);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-diagnostics-'));
try {
  const log = path.join(dir, 'kinan.log');
  fs.writeFileSync(log, ['{"at":"1","kind":"warn","message":"one"}', '{"at":"2","kind":"error","message":"two"}', 'not json'].join('\n') + '\n');
  const entries = readLogTail([log]);
  assert.equal(entries.length, 3);
  assert.equal(entries[2].kind, 'log');
  assert.equal(entries[2].message, 'not json');
  assert.deepEqual(countKinds(entries), { warn: 1, error: 1, log: 1 });
  assert.ok(MAX_LOG_LINES >= 100);
  console.log('PASS diagnostics: allowlist, path and secret redaction, URL query removal, log tail and kind counts.');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
