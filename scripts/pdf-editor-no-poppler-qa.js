'use strict';
// The PDF editor writer check runs on a Windows machine without poppler (pdftotext, pdffonts, pdftoppm): BUILD_EXE
// runs `npm run check` there, and a raster step that called pdftoppm unguarded stopped the build (owner 2026-12-08).
// Runs pdf-editor-text-qa.js with KPDF_NO_POPPLER=1, where every poppler call fails as a missing program. Node only.
const assert=require('node:assert/strict'),path=require('node:path'),{spawnSync}=require('node:child_process');
const env={...process.env,KPDF_NO_POPPLER:'1'};
const r=spawnSync(process.execPath,[path.join(__dirname,'pdf-editor-text-qa.js')],{env,encoding:'utf8'});
const out=(r.stdout||'')+(r.stderr||'');
assert.equal(r.status,0,'the PDF editor writer check passes without poppler:\n'+out.split('\n').filter(l=>/FAIL|Error/.test(l)).join('\n'));
assert.ok(!/ENOENT/.test(out),'no step calls a missing poppler tool');
console.log('PASS PDF editor writer without poppler: every poppler step skips, the rest pass.');
