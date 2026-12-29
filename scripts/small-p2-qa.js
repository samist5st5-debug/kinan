'use strict';
// stress 0.9.119 P2 small items: the sendSync flush channel has a policy; media error code 4 is not a decode failure.
const assert=require('node:assert/strict');
const {POLICY}=require('../electron/channel-policy.js');
const GPU=require('../electron/hardware-acceleration.js');
assert.ok(POLICY['ui-preferences-flush'],'ui-preferences-flush has a channel policy');
assert.equal(POLICY['ui-preferences-flush'].writes,'store');
assert.equal(GPU.isDecodeError({code:4,message:'DECODER_ERROR_NOT_SUPPORTED'}),false,'code 4 with a decoder message');
assert.equal(GPU.isDecodeError({code:4,message:'MEDIA_ELEMENT_ERROR: Format error'}),false);
assert.equal(GPU.isDecodeError({code:3,message:'PIPELINE_ERROR_DECODE'}),true);
let off=0;const guard=GPU.createMediaDecodeGuard({turnOff:()=>off++});
for(let i=0;i<10;i++)guard({code:4,message:'DECODER_ERROR_NOT_SUPPORTED'});
assert.equal(off,0,'unsupported sources never switch hardware decoding off');
for(let i=0;i<GPU.MEDIA_DECODE_FAILURES_BEFORE_OFF;i++)guard({code:3,message:''});
assert.equal(off,1,'repeated real decode errors still do');
console.log('small-p2-qa ok: flush channel policy present; code 4 x10 -> 0 switch-offs (before: counted)');
