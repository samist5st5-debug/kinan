'use strict';
// The update check through the app's real network path (Electron session.fetch via service-fetch.js), against a
// local feed whose latest.json and installer are behind redirects, as GitHub's releases/latest/download is.
// 0.9.71 failed every check because session.fetch rejects redirect:'manual' ("Redirect was cancelled"); the Node
// fetch used by update-service-qa.js never showed it.
const { app, session } = require('electron');
const assert = require('node:assert/strict');
const crypto = require('node:crypto'), fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const { createUpdateService } = require('../electron/update-service.js');
const { createServiceFetch } = require('../electron/service-fetch.js');
const { signManifest } = require('../electron/update-manifest.js');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-update-feed-')));
app.whenReady().then(async () => {
  const dir = app.getPath('userData');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyFile = path.join(dir, 'public.pem');
  fs.writeFileSync(publicKeyFile, publicKey.export({ type: 'spki', format: 'pem' }));
  const installer = crypto.randomBytes(256 * 1024);
  const file = 'KINAN-Browser-Setup-v9.9.9-x64.exe';
  let port = 0, hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const at = `http://127.0.0.1:${port}`;
    if (req.url === '/latest/latest.json') { res.writeHead(302, { location: at + '/v9.9.9/latest.json' }); return res.end(); }
    if (req.url === '/latest/latest.json.sig') { res.writeHead(302, { location: at + '/v9.9.9/latest.json.sig' }); return res.end(); }
    if (req.url === '/v9.9.9/latest.json') return res.end(manifest);
    if (req.url === '/v9.9.9/latest.json.sig') return res.end(signManifest(manifest, privateKey));
    if (req.url === '/v9.9.9/' + file) { res.writeHead(302, { location: at + '/assets/' + file }); return res.end(); }
    if (req.url === '/assets/' + file) return res.end(installer);
    res.writeHead(404); res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  const manifest = Buffer.from(JSON.stringify({
    schema: 1, app: 'kinan-browser', channel: 'stable', version: '9.9.9', arch: 'x64', file,
    url: `http://127.0.0.1:${port}/v9.9.9/${file}`, sha256: crypto.createHash('sha256').update(installer).digest('hex'), size: installer.length
  }));
  try {
    const service = createUpdateService({
      currentVersion: '0.9.73', arch: 'x64', getFeedUrl: () => `http://127.0.0.1:${port}/latest`,
      fetchImpl: createServiceFetch(session), userData: dir, publicKeyFile, allowLocal: true
    });
    const checked = await service.check({ userInitiated: true });
    assert.equal(checked.phase, 'available', 'the check follows the feed redirect through session.fetch (' + checked.error + ')');
    const downloaded = await service.download();
    assert.equal(downloaded.phase, 'ready', 'the installer download follows its redirect and matches SHA-256 (' + downloaded.error + ')');
    assert(hits.includes('/assets/' + file), 'the redirected installer was fetched');
    console.log('PASS update feed runtime: check and download through Electron session.fetch across redirects.');
    app.exit(0);
  } catch (error) {
    console.error('UPDATE FEED RUNTIME FAILED', error && error.stack || error);
    app.exit(1);
  } finally { server.close(); }
});
