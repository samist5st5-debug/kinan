'use strict';
const assert=require('node:assert/strict');
const {shellSheets,repeatedAcrossSheets}=require('./css-duplicates-qa');
const sheets=shellSheets([
 '<!-- <link rel="stylesheet" href="ignored.css"> -->',
 '<link href="first.css" rel="stylesheet">',
 '<link rel="stylesheet" href="print.css" media="print">',
 '<link rel="stylesheet" href="popup-window.css">',
 '<link rel="stylesheet" href="second.css">'
].join('\n'));
assert.deepEqual(sheets,['first.css','second.css']);
const content={
 'first.css':'.same {color:red} .fallback {display:block} .conditional {color:red} .priority {color:red}',
 'second.css':'.same {color:red} .fallback {display:grid} @media print {.conditional {color:red}} .priority {color:red !important}'
};
assert.deepEqual(repeatedAcrossSheets(sheets,file=>content[file]),['first.css → second.css: .same { color: red }']);
assert.deepEqual(repeatedAcrossSheets(sheets.slice().reverse(),file=>content[file]),['second.css → first.css: .same { color: red }']);
console.log('PASS stylesheet discovery and ordered cross-file duplicate advisory');
