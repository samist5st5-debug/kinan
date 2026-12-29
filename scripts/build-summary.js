'use strict';
// Build-time only: on-device article summarization. The worker is plain Node.js (no download,
// no native build), so this only copies it from its versioned source into build/summary-engine,
// where extraResources packs it as resources/summary-engine. In development the app falls back
// to the versioned source itself (local-summarize.js workerPath), so `npm start` works without
// a build step. The copy is verified: what lands in build/ must hash the same as the source.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
function stageSummaryWorker(root) {
  const source = path.join(root, 'electron', 'summary-engine', 'summarizer-worker.js');
  const build = path.join(root, 'build');
  const output = path.join(build, 'summary-engine');
  for (const directory of [build, output]) {
    fs.mkdirSync(directory, {recursive: true});
    if (!fs.lstatSync(directory).isDirectory()) throw Error('not an owned build directory: ' + directory);
  }
  const candidateDir = fs.mkdtempSync(path.join(output, '.summary-worker-'));
  const candidate = path.join(candidateDir, 'summarizer-worker.js');
  const target = path.join(output, 'summarizer-worker.js');
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  try {
    fs.copyFileSync(source, candidate, fs.constants.COPYFILE_EXCL);
    if (hash(candidate) !== hash(source)) throw Error('summary worker copy does not match its source');
    // Replace only the generated worker. No sweep of build/ or output/.
    fs.renameSync(candidate, target);
    return target;
  } finally { fs.rmSync(candidateDir, {recursive: true, force: true}); }
}

if (require.main === module) {
  stageSummaryWorker(path.join(__dirname, '..'));
  console.log('summary engine ready: build/summary-engine/summarizer-worker.js');
}
module.exports = {stageSummaryWorker};
