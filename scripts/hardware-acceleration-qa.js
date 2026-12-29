'use strict';
// Hardware acceleration preference: read before Electron is ready, safe mode always off, two GPU failures turn it off.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {hardwareAccelerationWanted,createGpuFailureGuard}=require('../electron/hardware-acceleration.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-gpu-'));const file=path.join(dir,'kinan-data.json');
assert.equal(hardwareAccelerationWanted({userData:dir,safeMode:false}),true,'a new profile starts with hardware acceleration');
fs.writeFileSync(file,'\uFEFF'+JSON.stringify({language:'en'}));assert.equal(hardwareAccelerationWanted({userData:dir,safeMode:false}),true);
fs.writeFileSync(file,JSON.stringify({hardwareAcceleration:false}));assert.equal(hardwareAccelerationWanted({userData:dir,safeMode:false}),false,'the saved choice turns it off');
fs.writeFileSync(file,JSON.stringify({hardwareAcceleration:true}));assert.equal(hardwareAccelerationWanted({userData:dir,safeMode:true}),false,'safe mode never uses the GPU');
fs.writeFileSync(file,'{broken');assert.equal(hardwareAccelerationWanted({userData:dir,safeMode:false}),true,'an unreadable profile is left to the profile store');
let off=0;const failed=createGpuFailureGuard({turnOff:()=>off++});
assert.equal(failed({type:'Utility',reason:'crashed'}),false);assert.equal(failed({type:'GPU',reason:'killed'}),false);
assert.equal(failed({type:'GPU',reason:'crashed'}),false);assert.equal(off,0,'one GPU failure is left to Chromium');
assert.equal(failed({type:'GPU',reason:'launch-failed'}),true);assert.equal(off,1,'the second failure turns it off');
assert.equal(failed({type:'GPU',reason:'crashed'}),false);assert.equal(off,1,'saved once');
fs.rmSync(dir,{recursive:true,force:true});
console.log('PASS hardware acceleration: on by default, saved choice, safe mode off, BOM/broken profile, two GPU failures turn it off once.');
