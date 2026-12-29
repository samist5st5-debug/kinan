'use strict';
const assert=require('node:assert/strict');const {createContext,snapshot}=require('../electron/fast-download/state');
const c=createContext({dest:'test.bin',url:'https://example.test',speedWindowMs:700});
c.segments=[{start:0,written:4,length:8},{start:8,written:2,length:8}];c.total=16;
const s=snapshot(c);assert.deepEqual(s.segments,[{start:0,received:4,length:8},{start:8,received:2,length:8}]);s.segments[0].received=99;assert.equal(snapshot(c).segments[0].received,4);console.log('PASS immutable segment snapshots');
