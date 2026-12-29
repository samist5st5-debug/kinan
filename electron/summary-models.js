'use strict';
// Summary models: the abstractive model, downloaded only when its runtime exists, so the
// installer stays the same size. The download, hash check and atomic install follow
// language-packs.js (.part folder renamed into place only whole),
// because a half-written 419 MB model must never look installed.
//   - The pinned model is houssamDev/arabic_t5_small_summarizer on Hugging Face: a T5-small
//     model fine-tuned for Arabic summarization on XLSum, 438,836,648 bytes of weights.
//     Its weights hash below is the file's real LFS SHA-256, read from the Hugging Face API
//     (api/models/houssamDev/arabic_t5_small_summarizer/tree/main) on 2026-12-10. The small
//     files carry no SHA-256 there (the API gives a git SHA-1 for them), so they are checked
//     by exact byte size and by parsing as JSON; the installer records the SHA-256 it saw on
//     the first download in model.json and checks later loads against it.
//   - The model does NOT run in v1: it is PyTorch/safetensors, and this repository vendors no
//     ONNX runtime that can load it (no onnxruntime, no @huggingface/transformers in
//     package.json). install() works and is tested, but nothing in the app calls it until the
//     runtime is vendored (scripts/build-summary.js would gain the runtime, mirroring
//     scripts/build-translation.js for the Bergamot engine). Downloading 419 MB the app cannot
//     run would be a worse lie than offering nothing. runtimeAvailable() says so plainly.
//   - License: not verified from the model card. Check it before the runtime lands; a model
//     whose licence forbids redistribution cannot ship in the installer either way.
// The only hosts contacted are huggingface.co and its CDN, and only after the user agrees.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const MODEL = Object.freeze({
  id: 'arabic-t5-small', source: 'houssamDev/arabic_t5_small_summarizer', task: 'summarization', lang: 'ar',
  files: Object.freeze({
    'model.safetensors': Object.freeze({ size: 438836648, sha256: 'f31f1ae1ca4bf96ca06a4543a915b2f047702e7f652d8b470a71b93d01948c80' }),
    'tokenizer.json': Object.freeze({ size: 4243368 }),
    'config.json': Object.freeze({ size: 780 }),
    'generation_config.json': Object.freeze({ size: 142 }),
    'special_tokens_map.json': Object.freeze({ size: 2543 }),
    'tokenizer_config.json': Object.freeze({ size: 20837 }),
  }),
});
const TOTAL_SIZE = Object.values(MODEL.files).reduce((n, f) => n + f.size, 0);

// Return a stream; signal (an AbortSignal) stops it with error.cancelled.
function httpsGet(url, { maxBytes = 1024 * 1024 * 1024, redirects = 3, signal = null } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(Error('cancelled'), { cancelled: true }));
    const req = require('node:https').get(url, { headers: { 'user-agent': 'KINAN-Browser' }, timeout: 60000 }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        const next = new URL(res.headers.location, url);
        if (next.protocol !== 'https:') return reject(Error('insecure redirect'));
        return resolve(httpsGet(next.href, { maxBytes, redirects: redirects - 1, signal }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(Error('HTTP ' + res.statusCode)); }
      if (Number(res.headers['content-length']) > maxBytes) { res.destroy(); return reject(Error('wrong size')); }
      resolve(res);
    });
    const abort = () => req.destroy(Object.assign(Error('cancelled'), { cancelled: true }));
    signal?.addEventListener('abort', abort, { once: true });
    req.on('close', () => signal?.removeEventListener('abort', abort));
    req.on('timeout', () => req.destroy(Error('timeout'))); req.on('error', reject);
  });
}

function createSummaryModels({ dir, get = httpsGet, model = MODEL } = {}) {
  const busy = new Map();
  const host = 'https://huggingface.co/' + model.source + '/resolve/main/';
  const totalSize = Object.values(model.files).reduce((n, f) => n + f.size, 0);
  // The abstractive runtime is not vendored: no ONNX runtime in package.json, no build step
  // for one. The model can be downloaded and verified, but it cannot run yet.
  const runtimeAvailable = () => false;
  const runtimeReason = () => 'no-onnx-runtime';
  const offer = () => ({ id: model.id, source: model.source, lang: model.lang, size: totalSize, runtime: runtimeAvailable() });
  const modelDir = path.join(dir, model.id);
  // Open regular files only and verify through their handles. A growing file is
  // never read past the expected size plus a single EOF check.
  async function readBounded(name, limit, consume, expected = null) {
    const location = path.join(modelDir, name);
    const before = await fs.promises.lstat(location);
    if (!before.isFile() || before.size > limit || (expected !== null && before.size !== expected)) throw Error('invalid model file');
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
    const handle = await fs.promises.open(location, flags);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev || opened.size !== before.size) throw Error('model file changed');
      const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, limit + 1));
      let offset = 0;
      while (offset <= before.size) {
        const {bytesRead} = await handle.read(buffer, 0, Math.min(buffer.length, before.size - offset + 1), offset);
        if (!bytesRead) break;
        offset += bytesRead;
        if (offset > before.size) throw Error('model file grew');
        consume(buffer.subarray(0, bytesRead));
      }
      const after = await fs.promises.lstat(location);
      if (!after.isFile() || offset !== before.size || after.ino !== opened.ino || after.dev !== opened.dev ||
          after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) throw Error('model file changed');
    } finally { await handle.close(); }
  }
  async function installed() {
    try {
      const manifest = [];
      await readBounded('model.json', 64 * 1024, bytes => manifest.push(Buffer.from(bytes)));
      const record = JSON.parse(Buffer.concat(manifest).toString('utf8'));
      if (record?.id !== model.id || record.source !== model.source || !record.files) return null;
      for (const [name, file] of Object.entries(model.files)) {
        const saved = record.files[name];
        if (saved?.file !== name || typeof saved.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(saved.sha256) ||
            (file.sha256 && saved.sha256 !== file.sha256)) return null;
        const hash = crypto.createHash('sha256');
        await readBounded(name, file.size, bytes => hash.update(bytes), file.size);
        if (hash.digest('hex') !== (file.sha256 || saved.sha256)) return null;
      }
      return record;
    } catch { return null; }
  }
  async function install(onProgress, { signal = null } = {}) {
    if (busy.has(model.id)) return busy.get(model.id).job;
    const control = new AbortController();
    const abort = () => control.abort();
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const job = (async () => {
      const target = modelDir, temp = target + '.part';
      fs.rmSync(temp, { recursive: true, force: true }); fs.mkdirSync(temp, { recursive: true });
      const files = {}; let received = 0;
      const onBytes = n => { received += n; onProgress?.({ received: Math.min(received, totalSize), total: totalSize }); };
      try {
        for (const [name, file] of Object.entries(model.files)) {
          control.signal.throwIfAborted();
          const dest = path.join(temp, name);
          const targetFile = await fs.promises.open(dest, 'wx', 0o600);
          const hash = crypto.createHash('sha256'); let size = 0;
          try {
            const data = await get(host + name, { signal: control.signal, maxBytes: file.size });
            for await (const chunk of Buffer.isBuffer(data) ? [data] : data) {
              control.signal.throwIfAborted();
              size += chunk.byteLength;
              if (size > file.size) throw Error('downloaded ' + name + ' has the wrong size');
              hash.update(chunk); await targetFile.writeFile(chunk); onBytes(chunk.byteLength);
            }
          } finally { await targetFile.close(); }
          control.signal.throwIfAborted();
          if (size !== file.size) throw Error('downloaded ' + name + ' has the wrong size');
          const sha256 = hash.digest('hex');
          if (file.sha256 && sha256 !== file.sha256) throw Error('downloaded ' + name + ' does not match its hash');
          if (name.endsWith('.json')) JSON.parse(await fs.promises.readFile(dest, 'utf8'));
          files[name] = { file: name, sha256 };
        }
        control.signal.throwIfAborted();
        const record = { id: model.id, source: model.source, files };
        fs.writeFileSync(path.join(temp, 'model.json'), JSON.stringify(record, null, 1));
        fs.rmSync(target, { recursive: true, force: true }); fs.renameSync(temp, target);
        return record; // Every byte was hashed during download; no second read after promotion.
      } catch (error) {
        fs.rmSync(temp, { recursive: true, force: true });
        if (control.signal.aborted) throw Object.assign(Error('cancelled'), { cancelled: true });
        throw error;
      }
    })().finally(() => { signal?.removeEventListener('abort', abort); busy.delete(model.id); fs.rmSync(modelDir + '.part', { recursive: true, force: true }); });
    busy.set(model.id, { job, control }); return job;
  }
  function cancel() { const entry = busy.get(model.id); if (!entry) return false; entry.control.abort(); return true; }
  const downloading = () => busy.has(model.id);
  function remove() { fs.rmSync(modelDir, { recursive: true, force: true }); return true; }
  return { offer, installed, install, cancel, downloading, remove, runtimeAvailable, runtimeReason, dir, MODEL: model };
}

module.exports = { createSummaryModels, MODEL, TOTAL_SIZE, httpsGet };
