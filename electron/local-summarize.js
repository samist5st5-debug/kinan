'use strict';
// On-device article summarization for reader mode. The engine is a worker thread of the main
// process (electron/summary-engine/summarizer-worker.js), separate from the translation worker:
// the translation worker already holds ~330 MB, so a summary never runs inside it. The worker
// starts on the first summary and stops after 60 idle seconds, and at once when free memory runs
// low or the PC sleeps/locks (trim()), mirroring local-translate.js exactly in shape so the two
// engines are read, tested and reasoned about the same way.
//   - v1 is EXTRACTIVE (the worker picks the article's own sentences). It needs no model
//     download and works offline in Arabic and English. See the worker header and
//     docs/LOCAL-SUMMARIZE.ar.md for why no abstractive model ships yet, and what is missing.
//   - the abstractive model pipeline lives in electron/summary-models.js (download, SHA-256
//     verify, atomic install). When its runtime is vendored, the worker gains a `loadModel`
//     message and this module gains a `model` option; summarize() itself does not change.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const IDLE_MS = 60 * 1000;
const MAX_TEXT = 300000;      // at most about fifty full worker chunks per article
const MAX_CHUNK = 6000;       // characters per worker call; a long article is chunked at sentence ends
const MAX_SENTENCES = 5;      // sentences in the finished summary
const CHUNK_SENTENCES = 3;    // sentences kept per chunk before the final pass
const MIN_TEXT = 600;         // characters; shorter than this there is nothing to summarize
const PRESSURE_CHECK_MS = 15 * 1000;
// Low memory: less than 768 MB or 8% of RAM free. An idle engine is unloaded then instead of waiting for its timer.
const lowMemory = (free, total) => free < Math.max(768e6, 0.08 * total);

function componentRoot({ app, appRoot }) {
  if (app?.isPackaged) return path.join(process.resourcesPath || '', 'summary-engine');
  return path.join(appRoot || path.join(__dirname, '..'), 'build', 'summary-engine');
}

// Where the worker file actually is. The packaged app reads it from resources/summary-engine
// (scripts/build-summary.js copies it there); in development that folder may not exist yet, and
// the versioned source next to this file is the same file, so it is used instead.
function workerPath(root) {
  const built = path.join(root, 'summarizer-worker.js');
  if (fs.existsSync(built)) return built;
  return path.join(__dirname, 'summary-engine', 'summarizer-worker.js');
}

function createLocalSummarizer({ root, WorkerClass = require('node:worker_threads').Worker, idleMs = IDLE_MS, freeMemory = () => os.freemem(), totalMemory = () => os.totalmem(), pressureCheckMs = PRESSURE_CHECK_MS } = {}) {
  let worker = null, timer = null, serial = 0, current = null;
  const pending = new Map();
  let pressureTimer = null;
  const available = () => fs.existsSync(workerPath(root));
  function watchPressure() {
    if (pressureTimer || !pressureCheckMs) return;
    pressureTimer = setInterval(() => { let low = false; try { low = lowMemory(freeMemory(), totalMemory()); } catch {} if (low) trim(); }, pressureCheckMs);
    pressureTimer.unref?.();
  }
  function touch() {
    clearTimeout(timer); timer = null;
    timer = setTimeout(() => { if (current) touch(); else stop(); }, idleMs); timer.unref?.();
  }
  // stop(reason): the worker goes and every waiting call is rejected with reason (or with
  // 'summarizer stopped'). A worker `exit` that nobody asked for does the same (the
  // translation engine once let its queue freeze on a silent exit).
  function stop(reason) {
    clearTimeout(timer); timer = null;
    const error = reason || Object.assign(Error('summarizer stopped'), { name: 'SummarizerStopped' });
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
    if (worker) { const w = worker; worker = null; try { w.terminate(); } catch {} }
    if (pressureTimer) { clearInterval(pressureTimer); pressureTimer = null; }
  }
  // trim(): unload the engine when nothing is running. Returns whether one was loaded.
  function trim() { if (!worker || current) return false; stop(); return true; }
  const running = () => !!worker;
  function call(name, args) {
    // A job cancelled between chunks reaches here with no worker: it fails as cancelled, not
    // as a null-pointer crash on a terminated worker.
    if (!worker) return Promise.reject(current?.exited || Object.assign(Error('cancelled'), { cancelled: true, name: 'SummarizerCancelled' }));
    return new Promise((resolve, reject) => {
      const id = ++serial;
      const timeout = setTimeout(() => stop(Error('summarization timed out')), 120000);
      pending.set(id, {
        resolve(value) { clearTimeout(timeout); resolve(value); },
        reject(error) { clearTimeout(timeout); reject(error); }
      });
      try { worker.postMessage({ id, name, args }); } catch (error) { stop(error); }
    });
  }
  async function start() {
    if (worker) return;
    if (!available()) throw Object.assign(Error('summarizer unavailable'), { name: 'SummarizerUnavailable' });
    const w = worker = new WorkerClass(workerPath(root)); watchPressure();
    w.on('message', ({ id, result, error } = {}) => {
      const entry = pending.get(id); if (!entry) return; pending.delete(id);
      if (error) entry.reject(Object.assign(Error(error.message || 'summarization failed'), { name: error.name || 'Error' }));
      else entry.resolve(result);
    });
    const gone = error => {
      if (worker !== w) return;
      if (current) current.exited = error;
      stop(error);
    };
    w.on('error', gone);
    w.on('exit', () => gone(Object.assign(Error('summarizer worker exited'), { name: 'SummarizerExited' })));
    await call('initialize', {});
  }
  // Split a long article into chunks that end on a sentence, so no chunk cuts a sentence in half.
  function chunkText(text) {
    const chunks = [];
    let rest = String(text || '');
    while (rest.length > MAX_CHUNK) {
      let cut = -1;
      for (const mark of ['. ', '! ', '؟ ', '? ', '… ', '.\n', '!\n', '؟\n', '?\n', '…\n']) {
        const at = rest.lastIndexOf(mark, MAX_CHUNK - mark.length);
        if (at > MAX_CHUNK * 0.5) cut = Math.max(cut, at + mark.length);
      }
      if (cut < 0) cut = MAX_CHUNK;
      // Never split a surrogate pair between two worker calls.
      if (/[\uD800-\uDBFF]/.test(rest[cut - 1])) cut--;
      chunks.push(rest.slice(0, cut)); rest = rest.slice(cut);
    }
    if (rest.trim()) chunks.push(rest);
    return chunks;
  }
  // summarize(text, lang, onProgress): the finished summary, {sentences, lang, method, chunks}.
  // onProgress({done, total, stage}) fires after each chunk so the reader button can show how
  // far along it is. One job at a time: a second call while one runs is rejected, the caller
  // (reader-summarize) cancels first. cancel() stops the job and rejects it with cancelled:true.
  function summarize(text, lang, onProgress) {
    if (current) return Promise.reject(Object.assign(Error('a summary is already running'), { name: 'SummarizerBusy' }));
    const value = String(text || '');
    if (value.length > MAX_TEXT) return Promise.reject(Object.assign(Error('article too long to summarize'), { name: 'SummarizerTooLong' }));
    if (value.trim().length < MIN_TEXT) return Promise.reject(Object.assign(Error('article too short to summarize'), { name: 'SummarizerTooShort' }));
    const job = (async () => {
      await start(); touch();
      const chunks = chunkText(value);
      // One chunk is the whole summary (5 sentences); several chunks are first reduced to 3
      // sentences each and then reduced once more, so a long article still ends at 5.
      const perChunk = chunks.length > 1 ? CHUNK_SENTENCES : MAX_SENTENCES;
      const parts = [];
      for (let i = 0; i < chunks.length; i++) {
        const part = await call('summarize', { text: chunks[i], maxSentences: perChunk });
        parts.push(...(part?.sentences || []));
        touch();
        if (onProgress) await onProgress({ done: i + 1, total: chunks.length, stage: 'chunk' });
      }
      let sentences = parts;
      if (chunks.length > 1 && parts.length > MAX_SENTENCES) {
        const joined = parts.join(' ');
        const again = await call('summarize', { text: joined, maxSentences: MAX_SENTENCES });
        sentences = again?.sentences?.length ? again.sentences : parts.slice(0, MAX_SENTENCES);
        touch();
      }
      if (!sentences.length) throw Object.assign(Error('no sentences suitable for a summary'), { name: 'SummarizerNoSentences' });
      if (onProgress) await onProgress({ done: chunks.length, total: chunks.length, stage: 'done' });
      return { sentences: sentences.slice(0, MAX_SENTENCES), lang: lang || detectSummaryLanguage(value), method: 'extractive', chunks: chunks.length };
    })();
    current = { job: null };
    const guarded = job.then(
      result => { current = null; touch(); return result; },
      error => { current = null; throw error; });
    current.job = guarded;
    return guarded;
  }
  function cancel() {
    if (!current && !worker) return false;
    stop(Object.assign(Error('cancelled'), { cancelled: true, name: 'SummarizerCancelled' }));
    return true;
  }
  return { available, summarize, cancel, stop, trim, running, pressureTimerActive: () => !!pressureTimer, root, workerPath: () => workerPath(root) };
}

// The article's language, from its script: Arabic script wins, otherwise Latin letters read as
// English. Anything else is not something this engine can summarize well, and the caller is told.
function detectSummaryLanguage(text) {
  const value = String(text || '').slice(0, 6000);
  const letters = (value.match(/\p{L}/gu) || []).length;
  if (letters < 20) return null;
  const arabic = (value.match(/\p{Script=Arabic}/gu) || []).length;
  if (arabic / letters > 0.3) return 'ar';
  if ((value.match(/[A-Za-z]/g) || []).length / letters > 0.8) return 'en';
  return null;
}

module.exports = { createLocalSummarizer, componentRoot, detectSummaryLanguage, lowMemory, MIN_TEXT, IDLE_MS };
