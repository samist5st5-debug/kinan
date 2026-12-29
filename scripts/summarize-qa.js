'use strict';
// Local summarizer QA. Runs with Node.js only; doesn't build an EXE or send data anywhere.
// What it proves: the extractive worker picks the article's own sentences (Arabic and English),
// in order, deterministically; a long article is chunked with progress; a running job can be
// cancelled and a dead worker rejects instead of freezing; the model pipeline downloads,
// verifies by SHA-256 and installs atomically (with a tiny stand-in model); and every channel,
// policy line, preload method, i18n key, icon and reader button the feature adds is present.
// What it cannot prove (Windows only): the summary panel in a real reader tab, the button in
// the live toolbar, and the abstractive model, which has no runnable ONNX build yet.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const { createLocalSummarizer, detectSummaryLanguage, componentRoot } = require('../electron/local-summarize.js');
const { createSummaryModels, MODEL, TOTAL_SIZE } = require('../electron/summary-models.js');

const AR = 'أعلنت وكالة الفضاء عن اكتشاف جديد يتعلق بكوكب المريخ بعد سنوات من البحث والتحليل الدقيق للبيانات القادمة من المركبات الفضائية. ' +
 'وأوضحت الوكالة أن المركبة الجوالة عثرت على آثار لمياه سائلة قديمة في منطقة لم تكن تخضع للدراسة من قبل. ' +
 'ويقول العلماء إن هذا الاكتشاف قد يغير فهمهم لتاريخ الكوكب الأحمر وإمكانية وجود حياة عليه في الماضي البعيد. ' +
 'وقد استغرق تحليل العينات أكثر من عامين، وشارك فيه باحثون من عدة دول حول العالم. ' +
 'وتخطط الوكالة لإرسال مهمة جديدة خلال السنوات المقبلة لجمع عينات إضافية من المنطقة نفسها. ' +
 'وقال مدير المهمة إن النتائج الأولية فاقت كل التوقعات، وإن الفريق يعمل الآن على تأكيدها بتجارب مستقلة. ' +
 'وتشير البيانات إلى أن المياه كانت تتدفق على سطح الكوكب قبل مليارات السنين، عندما كان مناخه أكثر دفئا. ' +
 'ويرى بعض الباحثين أن هذه النتائج تدعم فرضية وجود محيطات قديمة غطت مساحات واسعة من المريخ. ' +
 'أما الفريق الآخر فيرى أن الأدلة ما زالت غير حاسمة، وأن هناك حاجة إلى مزيد من القياسات المباشرة. ' +
 'وستنشر الدراسة كاملة في مجلة علمية محكمة خلال الأشهر المقبلة، بعد مراجعة الأقران. ' +
 'ويأمل العلماء أن يساعد هذا الاكتشاف في تحديد مواقع الهبوط للمهام البشرية المستقبلية إلى المريخ. ' +
 'وقد رحبت الأوساط العلمية بالنتائج، ووصفتها بأنها خطوة مهمة في استكشاف الكواكب.';
const EN = 'The city council announced a new plan to expand the public library network after years of requests from residents across the districts. ' +
 'Officials said the plan would add six new branches and extend opening hours at the existing ones. ' +
 'The mayor described the libraries as the heart of every neighbourhood, and said the investment would pay for itself in education. ' +
 'Funding for the project comes from a mix of municipal bonds and a grant from the national cultural fund. ' +
 'Construction on the first two branches is expected to begin in the spring, with doors opening the following year. ' +
 'Each new branch will include study rooms, a children\'s section, and free internet access for all visitors. ' +
 'Local teachers welcomed the announcement, saying that students had been waiting for quiet study space for a long time. ' +
 'Critics of the plan argue that the money should have gone to road repairs, which they call a more urgent need. ' +
 'The council replied that the library budget is separate, and that road funding was increased in the same session. ' +
 'Residents will be able to vote on the final branch locations in a public consultation next month. ' +
 'The library service expects visits to rise by a third once the new branches open their doors. ' +
 'A spokesperson said the full timetable would be published on the council website this week.';

function checkExtractive(text, lang, label) {
  return (async () => {
    const s = createLocalSummarizer({ root: path.join(root, 'build', 'summary-engine') });
    assert.equal(s.available(), true, label + ': worker available');
    const first = await s.summarize(text, lang);
    assert.equal(first.method, 'extractive', label + ': method is extractive');
    assert.equal(first.lang, lang, label + ': language kept');
    assert.ok(first.sentences.length >= 3 && first.sentences.length <= 5, label + ': 3-5 sentences, got ' + first.sentences.length);
    // Every sentence is a sentence from the article, in the article's order, with no repeats.
    let at = -1;
    for (const sentence of first.sentences) {
      const pos = text.indexOf(sentence);
      assert.ok(pos >= 0, label + ': summary sentence is from the article: ' + sentence);
      assert.ok(pos > at, label + ': summary keeps article order');
      at = pos;
    }
    assert.equal(new Set(first.sentences).size, first.sentences.length, label + ': no repeated sentence');
    const second = await s.summarize(text, lang);
    assert.deepEqual(second.sentences, first.sentences, label + ': deterministic');
    assert.equal(s.running(), true, label + ': worker stays up after a summary');
    s.stop();
    assert.equal(s.running(), false, label + ': stop unloads the worker');
    assert.equal(s.cancel(), false, label + ': cancel with nothing running is false');
  })();
}

async function main() {
  assert.ok(componentRoot({}).endsWith('summary-engine'), 'componentRoot ends with summary-engine');
  assert.equal(detectSummaryLanguage(AR), 'ar', 'Arabic detected');
  assert.equal(detectSummaryLanguage(EN), 'en', 'English detected');
  assert.equal(detectSummaryLanguage('12345'), null, 'too little text detects nothing');

  await checkExtractive(AR, 'ar', 'Arabic');
  await checkExtractive(EN, 'en', 'English');

  // Too short: nothing to summarize.
  {
    const s = createLocalSummarizer({ root: path.join(root, 'build', 'summary-engine') });
    await assert.rejects(s.summarize('خبر قصير.', 'ar'), e => e.name === 'SummarizerTooShort');
    await assert.rejects(s.summarize('a'.repeat(300001), 'en'), e => e.name === 'SummarizerTooLong');
    assert.equal(s.running(),false,'invalid length does not start a worker');
    await assert.rejects(s.summarize('1234 '.repeat(150), 'en'), e => e.name === 'SummarizerNoSentences');
    s.stop();
  }

  // A long article is chunked, with progress after each chunk, and still ends at 5 sentences.
  {
    const long = (AR + ' ').repeat(9);
    assert.ok(long.length > 6000, 'long fixture really is long: ' + long.length);
    const s = createLocalSummarizer({ root: path.join(root, 'build', 'summary-engine') });
    const seen = [];
    const out = await s.summarize(long, 'ar', p => { seen.push(p); });
    assert.ok(out.chunks > 1, 'long article chunked: ' + out.chunks);
    assert.ok(seen.length >= out.chunks, 'progress fired per chunk');
    assert.ok(seen.every(p => p.done >= 1 && p.done <= p.total), 'progress counts are sane');
    assert.ok(out.sentences.length <= 5, 'chunked summary is still 5 sentences at most');
    s.stop();
  }

  // A worker that never answers: a second job is refused, cancel rejects the first as cancelled.
  class SilentWorker {
    constructor() { this.handlers = {}; SilentWorker.instances.push(this); }
    on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); return this; }
    emit(ev, arg) { for (const fn of this.handlers[ev] || []) fn(arg); }
    postMessage(msg) { if (msg.name === 'initialize') queueMicrotask(() => this.emit('message', { id: msg.id, result: { ok: true } })); }
    terminate() { this.emit('exit'); }
  }
  SilentWorker.instances = [];
  {
    const s = createLocalSummarizer({ root: path.join(root, 'build', 'summary-engine'), WorkerClass: SilentWorker, idleMs: 60000 });
    const first = s.summarize(AR, 'ar');
    first.catch(() => {});
    await assert.rejects(s.summarize(AR, 'ar'), e => e.name === 'SummarizerBusy');
    assert.equal(s.cancel(), true, 'cancel reports a job was running');
    await assert.rejects(first, e => e.cancelled === true, 'cancelled job rejects as cancelled');
    assert.equal(s.running(), false, 'worker is gone after cancel');
  }

  // A worker that exits without answering: the waiting call rejects instead of freezing.
  class DyingWorker {
    constructor() { this.handlers = {}; DyingWorker.instances.push(this); }
    on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); return this; }
    emit(ev, arg) { for (const fn of this.handlers[ev] || []) fn(arg); }
    postMessage() {}
    terminate() {}
  }
  DyingWorker.instances = [];
  {
    const s = createLocalSummarizer({ root: path.join(root, 'build', 'summary-engine'), WorkerClass: DyingWorker, idleMs: 60000 });
    const job = s.summarize(AR, 'ar');
    job.catch(() => {});
    DyingWorker.instances[0].emit('exit');
    await assert.rejects(job, e => e.name === 'SummarizerExited', 'dead worker rejects the job');
    assert.equal(s.running(), false, 'worker is gone after exit');
  }

  // The model pipeline, with a tiny stand-in model: full install, verify, list, remove.
  {
    const sha = text => crypto.createHash('sha256').update(text).digest('hex');
    const tiny = {
      id: 'test-tiny', source: 'test/test-tiny', lang: 'ar',
      files: {
        'model.safetensors': { size: 4, sha256: sha('test') },
        'config.json': { size: 2 },
      },
    };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-summary-qa-'));
    try {
      const get = async url => {
        if (url.endsWith('model.safetensors')) return Buffer.from('test');
        if (url.endsWith('config.json')) return Buffer.from('{}');
        throw Error('unexpected url ' + url);
      };
      const models = createSummaryModels({ dir, get, model: tiny });
      assert.equal(models.runtimeAvailable(), false, 'abstractive runtime is not vendored');
      assert.equal(models.runtimeReason(), 'no-onnx-runtime', 'runtime gap is named');
      assert.equal(models.offer().size, 6, 'offer sizes the model');
      const progress = [];
      const record = await models.install(p => progress.push(p));
      assert.equal(record.id, 'test-tiny', 'install returns the record');
      assert.ok(progress.length && progress.at(-1).received === 6, 'progress reaches the total');
      assert.ok(await models.installed(), 'installed lists the model');
      assert.ok(fs.existsSync(path.join(dir, 'test-tiny', 'model.safetensors')), 'weights are on disk');
      // Abort immediately after the last staged JSON has been read, with an older model installed.
      const abortDuringValidation = new AbortController();
      const readFile = fs.promises.readFile;
      const oldModel = path.join(dir, 'test-tiny', 'model.json');
      const originalRecord = fs.readFileSync(oldModel);
      fs.promises.readFile = async function (file, ...args) {
        const value = await readFile.call(this,file,...args);
        if (file === path.join(dir,'test-tiny.part','config.json')) abortDuringValidation.abort();
        return value;
      };
      try {
        await assert.rejects(models.install(null,{signal:abortDuringValidation.signal}),e=>e.cancelled===true);
      } finally { fs.promises.readFile = readFile; }
      assert.deepEqual(fs.readFileSync(oldModel),originalRecord);
      assert.ok(await models.installed(),'aborted validation preserves the previous model');
      assert.ok(!fs.existsSync(path.join(dir,'test-tiny.part')));
      assert.ok(models.remove(), 'remove works');
      assert.equal(await models.installed(), null, 'removed model is gone');
      // A wrong hash is refused and nothing half-written is kept.
      const badHash = createSummaryModels({ dir, get: async url => url.endsWith('model.safetensors') ? Buffer.from('evil') : Buffer.from('{}'), model: tiny });
      await assert.rejects(badHash.install(), /does not match its hash/);
      assert.equal(fs.existsSync(path.join(dir, 'test-tiny', 'model.json')), false, 'failed install leaves no record');
      // A wrong size is refused too.
      const badSize = createSummaryModels({ dir, get: async url => url.endsWith('model.safetensors') ? Buffer.from('x') : Buffer.from('{}'), model: tiny });
      await assert.rejects(badSize.install(), /wrong size/);

      // The normal downloader takes a stream, including when the response length was not declared.
      const streamed = createSummaryModels({ dir, model: tiny, get: async function* (url, {maxBytes}) {
        if(url.endsWith('model.safetensors')){
          assert.equal(maxBytes,4);yield Buffer.from('te');yield Buffer.from('st');
        }else{assert.equal(maxBytes,2);yield Buffer.from('{}');}
      }});
      await streamed.install();
      assert.ok(await streamed.installed());
      const weights=path.join(dir,'test-tiny','model.safetensors');
      const config=path.join(dir,'test-tiny','config.json');
      fs.writeFileSync(weights,'evil');
      assert.equal(await streamed.installed(),null,'same-size weights corruption fails the pinned hash');
      fs.writeFileSync(weights,'test');
      fs.writeFileSync(config,'[]');
      assert.equal(await streamed.installed(),null,'same-size valid JSON corruption fails the recorded hash');
      fs.writeFileSync(config,'{}');
      assert.ok(await streamed.installed(),'restored bytes pass verification');
      fs.truncateSync(path.join(dir,'test-tiny','model.safetensors'),1);
      assert.equal(await streamed.installed(),null,'a truncated cached model no longer looks installed');
      streamed.remove();
      const oversized = createSummaryModels({ dir, model: tiny, get: async function* () {
        yield Buffer.from('test');yield Buffer.from('extra');
      }});
      await assert.rejects(oversized.install(),/wrong size/);
      assert.ok(!fs.existsSync(path.join(dir,'test-tiny.part')),'an oversized stream leaves no part folder');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // The pinned real model: weights hash and size are the values read from Hugging Face.
  assert.equal(MODEL.files['model.safetensors'].sha256, 'f31f1ae1ca4bf96ca06a4543a915b2f047702e7f652d8b470a71b93d01948c80', 'pinned weights hash');
  assert.equal(MODEL.files['model.safetensors'].size, 438836648, 'pinned weights size');
  assert.equal(TOTAL_SIZE, 443104318, 'pinned total size');

  // The build step: the worker copies byte-identical, and the packager is told to ship it.
  execFileSync(process.execPath, [path.join(__dirname, 'build-summary.js')], { stdio: 'inherit' });
  const built = path.join(root, 'build', 'summary-engine', 'summarizer-worker.js');
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(built)).digest('hex'),
    crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'electron', 'summary-engine', 'summarizer-worker.js'))).digest('hex'),
    'built worker matches its source');
  fs.rmSync(path.join(root, 'build', 'summary-engine'), { recursive: true, force: true });
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts['dist:dir'].includes('node scripts/build-summary.js'), 'dist:dir builds the summary engine');
  assert.ok((pkg.build?.extraResources || []).some(r => r.from === 'build/summary-engine' && r.to === 'summary-engine'), 'extraResources ships the summary engine');

  // Wiring: every channel, policy line, preload method, i18n key, icon and button.
  for (const name of ['reader-summarize', 'reader-summary-cancel']) {
    assert.ok(read('electron/channel-policy.js').includes("'" + name + "':{private:'session',writes:'none'}"), 'policy has ' + name);
    const contract = JSON.parse(read('scripts/contracts/private-channels.json'));
    assert.equal(contract[name]?.module, 'page-tools-ipc.js', 'contract has ' + name);
    assert.equal(contract[name]?.writesProfile, false, 'contract: ' + name + ' writes nothing');
    assert.ok(read('electron/preload.js').includes("'" + name + "'"), 'preload lists ' + name);
    assert.ok(read('electron/page-tools-ipc.js').includes("handle('" + name + "'"), 'page-tools-ipc handles ' + name);
  }
  assert.ok(read('electron/preload.js').includes('onReaderSummaryProgress'), 'preload forwards summary progress');
  for(const file of ['electron/preload.js','electron/page-tools-ipc.js','electron/channel-policy.js','scripts/contracts/private-channels.json'])
    assert.ok(!read(file).includes('reader-summary-state'),'unused one-shot status query was not retained');
  const reader=read('ui/features/reader-panel.js');
  assert.ok(reader.includes('api.readerSummarize()')&&reader.includes('api.readerSummaryCancel()')&&reader.includes('api.onReaderSummaryProgress?.('),'reader actions and ongoing status still have the live route');
  for (const key of ['readerSummarize', 'readerSummarizeStop', 'readerSummarizeHint', 'readerSummaryTitle', 'readerSummaryNote', 'readerSummaryRunning', 'readerSummaryFailed', 'readerSummaryTooShort', 'readerSummaryCancelled', 'readerSummaryUnavailable']) {
    const hits = (read('ui/i18n.js').match(new RegExp('"' + key + '":', 'g')) || []).length;
    assert.equal(hits, 2, 'i18n key ' + key + ' exists in ar and en (found ' + hits + ')');
  }
  assert.ok(read('ui/kinan-icons.js').includes('"summarize":['), 'summarize icon exists');
  // Owner 2026-12-11 item 4: the action lives in the reader settings (Aa), never as an address-bar button.
  assert.ok(!read('ui/index.html').includes('id="readerSummarize"') && !/<form id="addressForm"[^]*?data-icon="summarize"[^]*?<\/form>/.test(read('ui/index.html')), 'the address bar has no summary button');
  assert.ok(/function readerSettingsMarkup[^]*summaryAction\(\)/.test(require('./ui-source.js').partSource('app-panels.js')) && require('./ui-source.js').partSource('app-panels.js').includes('data-reader-summary'), 'the reader settings carry the summary action');
  assert.ok(/\[data-reader-summary\]'\)\)\{closeReaderSettings\(\);void summarizeReader\(\)/.test(require('./ui-source.js').partSource('app-panels.js')), 'the action runs the summary');
  // Owner 2026-12-11 (mockup A + the chip of C): the panel's first control is the labelled «أبرز الجمل» button with its
  // hint, the bottom row keeps only print and exit; and a chip above the article's title runs the same summary.
  const panels = require('./ui-source.js').partSource('app-panels.js');
  assert.ok(/'<div class="site-info-body reader-settings">'\+summaryAction\(\)\+/.test(panels), 'the summary button is the first control of the reader settings');
  assert.ok(/'<div class="reader-actions k-ib-row">'\+icon\('data-reader-print'[^\n]*icon\('data-reader-exit'[^\n]*'<\/div><\/div>';/.test(panels) && !/reader-actions k-ib-row">'\+summaryAction/.test(panels), 'the bottom row keeps only print and exit');
  assert.ok(/class="reader-summary-lead[^]{0,400}rs-label[^]{0,200}readerSummarizeHint/.test(panels), 'the button carries its label and hint');
  assert.ok(read('ui/i18n.js').includes('"readerSummarizeHint":"ملخّص سريع لأهم ما في المقال"') && read('ui/i18n.js').includes('"readerSummarizeHint":"A quick summary of the article\'s key points"'), 'the hint in ar and en');
  assert.ok(/api\.onReaderSummaryRequest\?\.\([^\n]*summarizeReader\(\)/.test(panels), 'the chip\'s request runs summarizeReader()');
  assert.ok(read('electron/preload.js').includes("ipcRenderer.on('kinan:reader-summary-request'"), 'preload forwards the chip\'s request');
  const READER = require(path.join(root, 'electron', 'reader-mode.js'));
  assert.equal(typeof READER.SUMMARY_URL, 'string', 'reader-mode exports the chip\'s address');
  assert.ok(/^https:\/\/[a-z-]+\.invalid\//.test(READER.SUMMARY_URL), 'the chip\'s address is a reserved .invalid one');
  const doc = READER.renderDocument({ article: { title: 'T', html: '<p>x</p>', words: 10 }, url: 'https://example.com/a', prefs: {}, labels: { summarize: 'أبرز الجمل' } });
  assert.ok(doc.includes('data-reader-summary-chip') && doc.includes('href="' + READER.SUMMARY_URL + '"') && doc.includes('class="ki ki-summarize"'), 'the reader page has the chip, its address and the library icon');
  assert.ok(doc.indexOf('data-reader-summary-chip') < doc.indexOf('<h1 class="title"'), 'the chip sits above the title');
  assert.ok(!READER.renderDocument({ article: { title: 'T', html: '<p>x</p>' }, url: 'https://example.com/a', prefs: {}, labels: {} }).includes('data-reader-summary-chip'), 'no label, no chip');
  const tabs = read('electron/tabs-controller.js');
  assert.ok(/on\('will-navigate',\(event,dest\)=>\{\s*if\(dest===READER\.SUMMARY_URL\)/.test(tabs), 'will-navigate catches the chip first');
  assert.ok(/setWindowOpenHandler\(details => \{[^]{0,200}READER\.SUMMARY_URL/.test(tabs), 'a Ctrl/middle click on the chip opens no tab');
  assert.ok(tabs.includes("'kinan:reader-summary-request'"), 'main tells the window');
  assert.ok(read('electron/reader-mode.js').includes('reader-summary'), 'reader page renders the summary panel');
  assert.ok(read('docs/LOCAL-SUMMARIZE.ar.md').includes('استخلاصي'), 'summary doc states the extractive limit');

  console.log('PASS summarize: extractive worker (ar/en), chunking, cancel, dead-worker rejection, model pipeline, wiring.');
}

main().catch(error => { console.error(error); process.exit(1); });
