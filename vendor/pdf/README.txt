PDF editor libraries (owner approval 2026-12-08: pdfjs-dist, @cantoo/pdf-lib, @pdf-lib/fontkit, bidi-js).
Taken from the npm packages with the worker changes described (below); nothing is fetched at run time. Bundled: 2026-12-08.
Loaded only by the PDF editor page (ui/pdf-editor/), only when a PDF editor tab opens.

pdfjs/pdf.min.mjs, pdfjs/pdf.worker.min.mjs, pdfjs/cmaps/, pdfjs/standard_fonts/
    pdfjs-dist 6.5.438 (Mozilla, Apache-2.0, pdfjs/LICENSE). Reads and draws pages, text and form fields.
pdf-lib.min.js
    @cantoo/pdf-lib 2.11.1 (MIT, LICENSE-pdf-lib.md; the maintained fork of pdf-lib). Writes the edited copy.
fontkit.umd.min.js
    @pdf-lib/fontkit 1.1.1 (MIT, LICENSE-fontkit.txt). Reads system fonts, shapes Arabic, subsets the font.
bidi.min.js
    bidi-js 1.1.0 (MIT, LICENSE-bidi-js.txt). Unicode bidirectional order for mixed Arabic/English/digits.
qrcode-generator.js
    qrcode-generator 1.4.4 (Kazuhiko Arase, MIT, LICENSE-qrcode-generator.txt), qrcode.js from the npm package,
    unchanged. Draws the QR code tool's codes on the device (owner 2026-12-13); loaded at the tool's first use.
signature-fonts/
    Handwriting fonts for the signature dialog's «كتابة» tab (owner 2026-12-13), from Google Fonts (github.com/google/fonts,
    ofl/), unchanged, each under the SIL Open Font License 1.1 (its <name>-OFL.txt beside it). Arabic and Latin: Aref Ruqaa,
    Alkalami, Marhey (variable). Latin only: Dancing Script (variable), Great Vibes, Sacramento, Caveat (variable). Loaded
    only by the PDF editor page when the dialog draws a name; nothing is fetched.

SHA-256
2294a0bb8742d8948ae2d49a60cb6a3600c0b5deae6de198e57fb368d1b79ba9  pdf-lib.min.js
d8df561b9fba98e24f2e5130e40948809281bbbc55a20c412359f1a0a5eb35a6  fontkit.umd.min.js
a57b12d4366fc4bd9c03452e6ea51459142f79bf496a41292453aa4260493259  bidi.min.js
18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780  qrcode-generator.js
3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440  pdfjs/pdf.min.mjs
6de701ac172a27169fcd4fdb9c0e051763a14e95ed242e1f77999883611fd4dc  pdfjs/pdf.worker.min.mjs
466f45c2a61a698152fb5400c27e56ff2ceb73dcb71fde3fc366a502308eaab0  pdfjs/wasm/jbig2.wasm
68686ced624a48c42f84cdaa482ec44b72b0de4dc84a0df903af1fb7b45b5d9a  pdfjs/wasm/jbig2_nowasm_fallback.js
95e5002597af0824004aa57b1900fe019715db389e37640b1e58395e42f00cc5  pdfjs/wasm/openjpeg.wasm
9047b34b6bc142d85e4b0aa1b08b0b9baad4c6f8b7ac87641b9e8f90eb6fd23e  pdfjs/wasm/openjpeg_nowasm_fallback.js
4410dfc591b918dd4360b0252b079855a8a00250de363c8c0163b29ddfc56434  signature-fonts/Alkalami-Regular.ttf
ceb786d83ba92f35e96efcd8623c2858d288e0c543c8761ba35b1020989464f9  signature-fonts/ArefRuqaa-Regular.ttf
0bdb6b660482d31531b3945849fba5916b3ef8695da7024a9e6b9ee3c4157988  signature-fonts/Caveat.ttf
21808625578fe8d8cd10cb684be546dca077b27cd03a53a2f1ec11dc743c924c  signature-fonts/DancingScript.ttf
8d509802186f1b51572531ecf313e8098f9a5bfdfaca93f0c9b34467f9982d15  signature-fonts/GreatVibes-Regular.ttf
19c30686157ec965797fae8c8feb7bb142b082217227562d1a809c067df447e9  signature-fonts/Marhey.ttf
9341fda10adbfeb7efc94302b34507a3e227d7e7f5c432df3f5ac8753ff73d24  signature-fonts/Sacramento-Regular.ttf

Arabic text change in pdfjs/pdf.worker.min.mjs (KINAN batch 2 item 6, 2026-12-09): runBidiTransform reverses a glyph whose
ToUnicode is an Arabic ligature or letter in logical order (lam then alef «لا», a letter then its marks, as Word
writes them) before the line is put in logical order; otherwise «مشكلات» read «مشكالت». A glyph already in visual
order (alef then lam, a mark then its letter, as pdf-lib with fontkit writes them) is left alone. Re-apply it when
pdfjs is updated.

Scanned images: pdfjs/wasm includes the OpenJPEG and JBIG2/CCITT .wasm modules, standalone JS fallbacks and their licenses from pdfjs-dist 6.4.299.
The 6.5.438 worker uses the matching JBig2 and OpenJPEG glue functions from that package's build/pdf.worker.mjs.
WasmImage resolves standalone fallback modules directly with {warn}. Keep the decoder binaries and glue in sync when updating.
Verify both JPX pixels and thumbnails with check:pdf-thumbs. Worker checksum uses LF.
