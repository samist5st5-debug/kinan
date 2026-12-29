'use strict';
// Run with the project's electron scripts/site-prompt-runtime.js
// Windows 437efdd6, package 45.5.0+wvcus (runtime 45.5.0): expected
// "prompt() is not supported." for /A, /B and /B/B after A closes.
// This checks DOM focus only. No prompt opens to accept, cancel or close.
// See site-dialogs-runtime.js at 23b10364 for alert and confirm coverage.
const {app, BrowserWindow, dialog} = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kinan-prompt-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('no-proxy-server');
const server = require('node:http').createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><input><button>Ask</button><script>
    const field = document.querySelector('input');
    document.querySelector('button').onclick = () => {
      field.focus();
      const id = location.pathname;
      let result;
      try { result = 'returned ' + prompt(id, id); }
      catch (e) { result = e.message; }
      setTimeout(() => {
        field.value += id;
        window.reply = [result, field.value, document.activeElement === field];
      }, 0);
    };
  </script>`);
});
function finish(error) {
  if (error) console.error(error);
  server.close();
  app.exit(error ? 1 : 0);
}
dialog.showErrorBox = (title, detail) => finish(Error(title + ' ' + detail));
setTimeout(() => finish(Error('Prompt probe timed out')), 20000);
server.on('error', finish);
async function open(id) {
  const win = new BrowserWindow({show: false, webPreferences: {sandbox: true}});
  await win.loadURL('http://127.0.0.1:' + server.address().port + '/' + id);
  return win;
}
async function probe(win, expected) {
  const answer = await win.webContents.executeJavaScript(`
    new Promise(resolve => {
      window.reply = null;
      document.querySelector('button').click();
      function poll() { if (window.reply) resolve(window.reply); else setTimeout(poll, 20); }
      poll();
    })`, true);
  console.log(JSON.stringify(answer));
  assert.deepEqual(answer, ['prompt() is not supported.', expected, true]);
}
async function run() {
  console.log('Electron', process.versions.electron);
  require('electron').session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    callback({cancel: new URL(details.url).hostname !== '127.0.0.1'});
  });
  const [a, b] = await Promise.all([open('A'), open('B')]);
  await Promise.all([probe(a, '/A'), probe(b, '/B')]);
  a.destroy();
  assert.equal(a.isDestroyed(), true);
  await probe(b, '/B/B');
  console.log('PASS unsupported prompt, responsive isolated pages');
  finish();
}
server.listen(0, '127.0.0.1', () => app.whenReady().then(run).catch(finish));
