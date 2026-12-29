'use strict';
// PROJECT.md is loaded into every agent session, so it stays short; details live in docs/project/ and are read on demand.
const assert=require('node:assert');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const LIMIT=15000;
const text=fs.readFileSync(path.join(root,'PROJECT.md'),'utf8').replace(/\r\n/g,'\n');
assert(text.length<=LIMIT,`PROJECT.md is ${text.length} characters (limit ${LIMIT}): move details to docs/project/`);
assert(!/(^|\s)@docs\//m.test(text),'PROJECT.md must not import docs/ files: an @ import loads them into every session');
const dir=path.join(root,'docs','project');
for(const name of fs.readdirSync(dir))assert(text.includes(`docs/project/${name}`),`docs/project/${name} is missing from the PROJECT.md index`);
for(const [,file] of text.matchAll(/`(docs\/project\/[\w-]+\.md)`/g))assert(fs.existsSync(path.join(root,file)),`${file} is indexed but missing`);
console.log(`PASS project file: ${text.length} of ${LIMIT} characters, every detail file indexed, none auto-loaded.`);
