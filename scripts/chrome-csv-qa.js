'use strict';
// Chrome password export (CSV): quoted values with commas, quotes and line breaks (the "note" column) never
// shift the rows or turn a note into a login; only web logins are imported. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const C=require('../electron/chrome-import.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-csv-')),file=path.join(dir,'p.csv');
fs.writeFileSync(file,'﻿name,url,username,password,note\r\n'
 +'absher,https://www.absher.sa/wps/portal/,2157682770,"pw,1",\r\n'
 +'sp,https://accounts.splonline.com.sa/login,Cc2596,pw2,"first line\r\nold,https://evil.example/,admin,secret\r\nlast"\r\n'
 +'q,https://example.com/,"say ""hi""",p3,\r\n'
 +'app,android://abc@com.app/,u,p,\r\n');
const rows=C.parseChromePasswordsCsv(file).map(x=>[x.origin,x.username,x.password]);
assert.deepEqual(rows,[['https://www.absher.sa','2157682770','pw,1'],['https://accounts.splonline.com.sa','Cc2596','pw2'],['https://example.com','say "hi"','p3']],
 'a note with line breaks never becomes a login; commas and quotes kept; only web logins');
fs.rmSync(dir,{recursive:true,force:true});

console.log('OK Chrome CSV: multi-line notes, commas and quotes, web logins only.');
