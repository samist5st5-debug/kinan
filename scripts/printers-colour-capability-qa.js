'use strict';
const assert=require('node:assert/strict');
const {createPrintersWin}=require('../electron/printers-win.js');
const get=async payload=>createPrintersWin({execFile:(_file,_args,_opts,cb)=>cb(null,JSON.stringify(payload),'')}).capabilities('Test printer');
(async()=>{
 const colour=await get({config:{color:false},colorModes:['Color','Grayscale','Monochrome']});
 assert.equal(colour.color,true);assert.equal(colour.defaultColor,false);
 const mono=await get({config:{color:false},colorModes:['Grayscale','Monochrome']});
 assert.equal(mono.color,false);
 const unknown=await get({config:{color:false}});assert.equal(unknown.color,undefined);
 const positive=await get({config:{color:true}});assert.equal(positive.color,true);
 console.log('PASS printer capability: grayscale default does not disable supported colour');
})().catch(e=>{console.error(e);process.exitCode=1});
