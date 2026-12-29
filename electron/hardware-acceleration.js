'use strict';
// Hardware acceleration (GPU video decoding and compositing). 0.9.33 switched it off for everyone, with only the note
// "some Windows GPU drivers terminate Chromium before the transparent shell can render"; decoding and compositing
// every frame in software made fullscreen and HD video stutter. It is on again unless:
//   - the person turned it off (Settings > Performance; takes effect when KINAN starts again),
//   - KINAN runs in safe mode (--kinan-safe-mode), or
//   - the GPU process failed twice in one run: KINAN then turns it off for the next start by itself.
// It is read before Electron is ready (the switch only works then), straight from kinan-data.json.
const fs=require('node:fs'),path=require('node:path');
const GPU_FAILURES_BEFORE_OFF=2;
function hardwareAccelerationWanted({userData,safeMode}){
 if(safeMode)return false;
 try{return JSON.parse(fs.readFileSync(path.join(userData,'kinan-data.json'),'utf8').replace(/^\uFEFF/,'')).hardwareAcceleration!==false}
 catch{return true}
}
// Counts GPU process failures in this run; turnOff() saves the preference once the limit is reached.
function createGpuFailureGuard({turnOff}){
 let failures=0;
 return details=>{
  if(details?.type!=='GPU'||!['crashed','launch-failed','abnormal-exit','oom'].includes(details?.reason))return false;
  if(++failures!==GPU_FAILURES_BEFORE_OFF)return false;
  turnOff();return true;
 };
}
// Hardware video decoding only (WhatsApp Web and other sites that play H.264 through the GPU decoder). Some drivers
// fail to decode a video the software decoder plays fine. Pages report media decode errors (page-preload.js); after
// MEDIA_DECODE_FAILURES_BEFORE_OFF of them in one run, with hardware decoding on, KINAN saves hardwareVideoDecode:false
// and starts the next time with --disable-accelerated-video-decode (GPU compositing stays on). Nothing changes for
// anyone whose videos decode; turning hardware acceleration on again in Settings > Performance clears the flag.
const MEDIA_DECODE_FAILURES_BEFORE_OFF=3;
function hardwareVideoDecodeWanted({userData}){
 try{return JSON.parse(fs.readFileSync(path.join(userData,'kinan-data.json'),'utf8').replace(/^\uFEFF/,'')).hardwareVideoDecode!==false}
 catch{return true}
}
// Only MediaError.code 3 (MEDIA_ERR_DECODE) counts. Code 4 (MEDIA_ERR_SRC_NOT_SUPPORTED) is a format/source the
// page offered that no decoder takes, software or hardware, even when its message names a decoder (stress 0.9.119):
// counting it switched hardware decoding off for people whose GPU decoder works.
const isDecodeError=e=>!!e&&typeof e==='object'&&e.code===3;
function createMediaDecodeGuard({turnOff}){
 let failures=0;
 return error=>{
  if(!isDecodeError(error))return false;
  if(++failures!==MEDIA_DECODE_FAILURES_BEFORE_OFF)return false;
  turnOff();return true;
 };
}
module.exports={hardwareAccelerationWanted,createGpuFailureGuard,GPU_FAILURES_BEFORE_OFF,hardwareVideoDecodeWanted,createMediaDecodeGuard,isDecodeError,MEDIA_DECODE_FAILURES_BEFORE_OFF};
