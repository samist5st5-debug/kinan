'use strict';
const {appSource}=require('./ui-source.js');
// Reader mode: vendored Readability present and unmodified in shape, a strict allowlist, a reader page
// that forbids every script, escaping, look settings, and the wiring. Node only; the real extraction
// in an Electron isolated world is covered by scripts/reader-mode-runtime.js (Windows).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const R=require('../electron/reader-mode.js');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');

for(const f of ['Readability.js','Readability-readerable.js','LICENSE.md','README.md'])assert(fs.existsSync(path.join(root,'electron/vendor/readability',f)),'vendored '+f);
assert(read('electron/vendor/readability/LICENSE.md').includes('Apache License'));
(async()=>{
const [extraction,readerable]=await Promise.all([R.extractionScript(),R.readerableScript()]);
new Function('return '+extraction);new Function('return '+readerable);
assert(extraction.includes('new Readability(document.cloneNode(true)'),'parses a copy; the live page is never changed');
assert(readerable.includes('isProbablyReaderable(document'));

// Allowlist: nothing that can run code or submit data survives.
for(const tag of ['script','style','iframe','object','embed','form','input','button','svg','math','template','link','meta','base','frame','video','audio'])
 assert(R.DROP.includes(tag)&&!R.KEEP.includes(tag),'dropped: '+tag);
const attrs=Object.values(R.ATTRS).flat();
assert(!attrs.some(a=>/^on|^style$|^srcset$|^class$|^id$/.test(a)),'no event, style, srcset, class or id attributes');
assert(extraction.includes("if(!images&&(u.protocol==='https:'||u.protocol==='http:'))return u.href;"),'web addresses may be linked but not loaded as images');
assert(extraction.includes("/^data:image\\/(png|jpe?g|gif|webp|avif);/i"),'data: only for raster images');

// Reader page: CSP forbids scripts, frames, forms; text is escaped.
assert.equal(R.CSP,"default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'");
const page=R.renderDocument({article:{title:'</title><script>x()</script>',byline:'<b>me</b>',siteName:'S',lang:'ar',words:450,html:'<p>ok</p>'},
 url:'https://news.example/a"onmouseover="x',prefs:{theme:'dark'},labels:{minutes:'{n} min',original:'Original'}});
assert(page.includes('<meta http-equiv="Content-Security-Policy" content="'+R.CSP+'">'));
assert(!page.includes('<script>x()</script>')&&page.includes('&lt;/title&gt;&lt;script&gt;'),'title escaped');
assert(page.includes('&lt;b&gt;me&lt;/b&gt;'),'byline escaped');
assert(page.includes('href="https://news.example/a&quot;onmouseover=&quot;x"'),'original link escaped');
assert(page.includes('<html lang="ar" dir="rtl">'),'Arabic article reads right to left');
assert(page.includes('2 min'),'reading time');
assert(page.includes('<meta name="referrer" content="no-referrer">'));

// Look settings
assert.deepEqual(R.normalizePrefs(null),{size:19,width:'normal',theme:'light',font:'sans'});
assert.deepEqual(R.normalizePrefs({size:99,width:'huge',theme:'neon',font:'x'}),{size:19,width:'normal',theme:'light',font:'sans'});
assert.deepEqual(R.normalizePrefs({size:24,width:'wide',theme:'sepia',font:'serif'}),{size:24,width:'wide',theme:'sepia',font:'serif'});
assert(R.prefsCss({theme:'dark',size:22}).startsWith(':root{--rd-bg:#17191d;')&&R.prefsCss({size:22}).includes('--rd-size:22px'));

// Wiring
const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),app=appSource(),html=read('ui/index.html');
for(const name of ['reader-toggle','reader-prefs','reader-prefs-set']){assert(main.includes("handle('"+name+"'"));assert(preload.includes("'"+name+"'"))}
assert(main.includes('const code=await READER.extractionScript();')&&main.includes('executeJavaScriptInIsolatedWorld(READER_WORLD,[{code}])'),'extraction runs in an isolated world');
assert(main.includes("const css=':root'+READER.prefsCss(p.private?p.privateReaderPrefs||store.readerPrefs:store.readerPrefs);"),'settings override the page with :root:root');
assert(main.includes('readerable:!!t.readerable, reader:!!t.reader'),'tab state carries reader flags');
assert(html.includes('id="readerToggle"')&&html.includes('id="readerSettings"')&&html.includes('id="readerPopover"'));
assert(/function hasOpenOverlay\(\)\{[\s\S]{0,300}'readerPopover'/.test(app),'settings panel raises the shell');
console.log('OK reader mode: vendored Readability 0.6.0, strict allowlist, no-script reader page, escaping, settings, wiring.');
})().catch(error=>{console.error(error);process.exitCode=1});
