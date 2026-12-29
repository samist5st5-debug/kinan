'use strict';
// innerHTML (0.9.118): ESLint's built-in no-restricted-syntax refuses assigning innerHTML/outerHTML in electron/**
// and ui/** (no plugin). The files that already do it are listed as exceptions, and the list is exact: a new file
// that assigns innerHTML fails here (and in ESLint), and a file that stops doing it must leave the list.
// ESLint itself is not a dependency of this repository, so this check reads the config and the sources.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),config=fs.readFileSync(path.join(root,'eslint.config.mjs'),'utf8');
const selector=(config.match(/selector:\s*"([^"]+)"/)||[])[1]||'';
assert(/no-restricted-syntax/.test(config),'no-restricted-syntax rule present');
assert.equal(selector,"AssignmentExpression[left.type='MemberExpression'][left.property.name=/^(?:inner|outer)HTML$/]",'the rule matches innerHTML/outerHTML assignments');
const listed=JSON.parse((config.match(/const innerHtmlLegacy\s*=\s*(\[[^\]]*\])/)||[])[1].replace(/'/g,'"'));
const files=[];(function walk(d){for(const e of fs.readdirSync(path.join(root,d),{withFileTypes:true})){const f=d+'/'+e.name;if(e.isDirectory()){if(!['vendor','node_modules'].includes(e.name))walk(f)}else if(f.endsWith('.js'))files.push(f)}})('electron');
// ui/settings: the source parts of the generated ui/kinan-experience.js (checked as that file; ESLint ignores the parts too).
(function walk(d){for(const e of fs.readdirSync(path.join(root,d),{withFileTypes:true})){const f=d+'/'+e.name;if(e.isDirectory()){if(f!=='ui/settings')walk(f)}else if(f.endsWith('.js'))files.push(f)}})('ui');
const assigning=files.filter(f=>/\.(?:inner|outer)HTML\s*\+?=(?!=)/.test(fs.readFileSync(path.join(root,f),'utf8'))).sort();
assert.deepEqual([...listed].sort(),assigning,'exception list = files that assign innerHTML today (no new file may join it)');
console.log('PASS innerHTML lint: no-restricted-syntax for electron/** and ui/**, '+listed.length+' existing files excepted, list exact.');
