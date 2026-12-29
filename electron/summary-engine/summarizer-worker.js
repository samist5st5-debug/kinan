'use strict';
// Summarizer worker: on-device EXTRACTIVE summarization. It runs in a worker thread of the main
// process (local-summarize.js), separate from the translation worker, so a summary never competes
// with a translation for memory. No model, no network, no download: the worker scores the
// article's own sentences (word frequency, position, redundancy) and returns the best ones in
// their original order. That is the whole of v1, on purpose:
//   - there is no small, runnable, Arabic-capable abstractive summarization model to ship.
//     The Arabic abstractive models on Hugging Face are PyTorch/safetensors, 443 MB and up,
//     with no ONNX build and no ONNX runtime vendored in this repository (see
//     electron/summary-models.js and docs/LOCAL-SUMMARIZE.ar.md). Downloading one now would
//     fetch ~419 MiB the app cannot run.
//   - an extractive summary cannot invent facts: every sentence it returns is a sentence from
//     the article. What it cannot do is rewrite or shorten a sentence, and it is weaker than
//     an abstractive model on articles whose point is spread across many sentences.
// The worker protocol mirrors translator-worker.js: {id, name, args} in, {id, result} or
// {id, error:{message, name}} out. The abstractive upgrade keeps this protocol and adds a
// `loadModel` message; the caller (local-summarize.js) does not change shape.
const {parentPort} = require('node:worker_threads');

const MIN_SENTENCE = 40;      // characters; shorter strings are headings, captions, fragments
const MAX_SENTENCE = 600;     // characters; longer strings are usually lists run together
const MIN_WORDS = 3;

// Words that carry no topic: Arabic and English. A sentence made only of these scores nothing.
const STOP = new Set(('في من إلى على أن إن ما لا لم لن لو هو هي هم هن كان كانت يكون تكون هذا هذه ذلك تلك التي الذي الذين مع عن بعد قبل عند بين كما لكن ثم أو أم إذا إذ كل أي غير دون تحت فوق نحو حيث حين منذ لقد قد هل بل إنما أما أين متى كيف كم ذو ذات أولئك هؤلاء أولئك ليس ليست كنت أصبح أمسى بات ظل ليسوا كنتم كنتن كنا تكونون يكونون إنني أننا أنت أنتم أنتن نحن أنا ' +
 'the and of to in is for on with that you this are was it as be by or from at your have not we can an a an the is are were been has had he she they we you i me my our their his her its this that these those there here what when where who which how all any some no nor but if then than so such into over under out up down only very just also more most other some such no nor not only own same too can will just should now').split(' '));

function wordsOf(sentence) {
  return (sentence.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => !STOP.has(w));
}

// Split into sentences. Arabic and Latin terminators both end one; a terminator between two
// digits (3.5) or after a single letter (an initial, «A. Smith») does not. Newlines also split:
// a headline or a list item is its own sentence even without a full stop.
function splitSentences(text) {
  const out = [];
  let start = 0;
  const flush = end => {
    const s = text.slice(start, end).replace(/\s+/g, ' ').trim();
    if (s) out.push(s);
    start = end;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') { flush(i + 1); continue; }
    if (ch !== '.' && ch !== '!' && ch !== '؟' && ch !== '?' && ch !== '…' && ch !== '。') continue;
    const prev = text[i - 1] || '', next = text[i + 1] || '';
    if (/\d/.test(prev) && /\d/.test(next)) continue;                 // 3.5, 10.2
    if (/[A-Za-z\u0600-\u06FF]/.test(prev) && (text[i - 2] === ' ' || i === 1) && /[A-Z]/.test(next)) continue; // «A. Smith»
    if (/\s/.test(next) || next === '' || next === '»' || next === '"' || next === '”') flush(i + 1);
  }
  flush(text.length);
  return out;
}

function usable(sentence) {
  if (sentence.length < MIN_SENTENCE || sentence.length > MAX_SENTENCE) return false;
  const words = sentence.split(/\s+/).filter(Boolean);
  if (words.length < MIN_WORDS) return false;
  if (/https?:\/\//.test(sentence)) return false;
  const letters = (sentence.match(/\p{L}/gu) || []).length;
  if (letters < sentence.length * 0.4) return false; // mostly digits, symbols, punctuation
  return true;
}

// Jaccard overlap of the content-word sets: near-duplicate sentences are not both kept.
function overlap(a, b) {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.max(1, a.size + b.size - shared);
}

function summarize(text, maxSentences = 5) {
  const raw = String(text || '');
  const all = splitSentences(raw).filter(usable);
  if (all.length < 3 || raw.trim().length < 600) {
    return { sentences: all.slice(0, Math.max(1, maxSentences)), total: all.length, method: 'extractive', short: true };
  }
  const freq = new Map();
  const sets = all.map(s => {
    const ws = wordsOf(s);
    for (const w of ws) freq.set(w, (freq.get(w) || 0) + 1);
    return new Set(ws);
  });
  const scored = all.map((sentence, i) => {
    const ws = sets[i];
    let score = 0;
    for (const w of ws) score += freq.get(w) || 0;
    score /= Math.sqrt(Math.max(1, [...ws].length));
    if (i < 3) score *= 1.25;                    // the lead carries the point, in news and in essays
    else if (i < all.length * 0.2) score *= 1.1;
    return { i, sentence, score, words: ws };
  }).sort((a, b) => b.score - a.score || a.i - b.i);
  // Greedy MMR: each round takes the sentence whose score, discounted by its overlap with
  // what is already picked, is highest. A hard overlap cutoff left short summaries on
  // single-topic articles (every sentence shares the topic words); the discount keeps the
  // summary at its target length while still pushing near-duplicates down.
  const picked = [];
  const remaining = [...scored];
  while (picked.length < maxSentences && remaining.length) {
    let best = null, bestScore = -1;
    for (const cand of remaining) {
      let overlapMax = 0;
      for (const p of picked) overlapMax = Math.max(overlapMax, overlap(cand.words, p.words));
      const adjusted = cand.score * (1 - 0.7 * overlapMax);
      if (adjusted > bestScore) { bestScore = adjusted; best = cand; }
    }
    picked.push(best);
    remaining.splice(remaining.indexOf(best), 1);
  }
  picked.sort((a, b) => a.i - b.i);
  return { sentences: picked.map(p => p.sentence), total: all.length, method: 'extractive', short: false };
}

parentPort.on('message', ({ id, name, args } = {}) => {
  try {
    if (name === 'initialize') return parentPort.postMessage({ id, result: { ok: true } });
    if (name === 'summarize') {
      const { text, maxSentences } = args || {};
      return parentPort.postMessage({ id, result: summarize(text, maxSentences) });
    }
    throw Error('unknown summarizer message: ' + String(name));
  } catch (error) {
    parentPort.postMessage({ id, error: { message: error?.message || 'summarizer failed', name: error?.name || 'Error' } });
  }
});
