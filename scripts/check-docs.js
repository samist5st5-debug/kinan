'use strict';
// One source of truth for agents (owner 2026-12-08): AGENTS.md states the current version, which must match
// package.json, and no per-agent HANDOFF-*.md notes sit in the repository root. Node only, no network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const agents=fs.readFileSync(path.join(root,'AGENTS.md'),'utf8');
const m=/\*\*النسخة الحالية: (\d+\.\d+\.\d+)\*\*/.exec(agents);
assert(m,'AGENTS.md states the current version as **النسخة الحالية: X.Y.Z**');
assert.equal(m[1],pkg.version,`AGENTS.md says ${m[1]} but package.json is ${pkg.version}: update the version line in AGENTS.md`);
const handoffs=fs.readdirSync(root).filter(n=>/^HANDOFF.*\.md$/i.test(n));
assert.deepEqual(handoffs,[],'no HANDOFF notes in the root: record finished work in the AGENTS.md work log ('+handoffs.join(', ')+')');
console.log(`PASS docs: AGENTS.md version ${m[1]} matches package.json, no HANDOFF notes.`);
