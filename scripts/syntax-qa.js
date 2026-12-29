'use strict';
// What "node --check" does, for every script in the source folders, in one process: a file no check happens to load
// (a runtime script, a build helper, a page preload) can no longer ship with a syntax error.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
// A CommonJS file is a function body (a top-level return is legal); a #! line is not JavaScript.
const parse = (source, filename) => vm.compileFunction(source.replace(/^﻿?#![^\n]*/, ''), ['exports', 'require', 'module', '__filename', '__dirname'], { filename });
assert.throws(() => parse('const a=(', 'broken.js'), SyntaxError);
assert.throws(() => parse('let a;let a;', 'twice.js'), SyntaxError);
let count = 0;
const failures = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!/^(node_modules|dist|build|fixtures)$/.test(entry.name)) walk(file); continue; }
    if (!/\.(js|mjs)$/.test(entry.name)) continue;
    count++;
    try {
      if (entry.name.endsWith('.mjs')) execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
      else parse(fs.readFileSync(file, 'utf8'), file);
    } catch (error) { failures.push(path.relative(root, file) + ': ' + String(error.message).split('\n')[0]); }
  }
}
for (const folder of ['electron', 'ui', 'scripts', 'web-preview', 'windows']) walk(path.join(root, folder));
assert.deepEqual(failures, [], 'syntax errors:\n' + failures.join('\n'));
assert(count > 300, 'the source folders were not found');
console.log('PASS syntax: ' + count + ' scripts parse.');
