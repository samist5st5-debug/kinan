'use strict';
const assert=require('node:assert/strict');
const {avifStillDimensions:hint,imageDimensions}=require('../electron/capture/image-dimensions');
const {createImageDecoder}=require('../electron/image-decoder');
// 12x7 still and two-frame sequence generated and decoded locally with Pillow.
const still=Buffer.from('AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAALAAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAADAAAAAcAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAANG1kYXQSAAoIGAyvNEBDQaEyHhTHh4ZlAgggnlAAAADLqtUYYGiFSl7PV6gEgeX8wA==','base64');
const sequence=Buffer.from('AAAALGZ0eXBhdmlzAAAAAGF2aWZhdmlzbXNmMWlzbzhtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAPlAAAAJgAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAADAAAAAcAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAACxm1vb3YAAAB4bXZoZAEAAAAAAAAA50k75gAAAADnSTvmAAAD6P//////////AAEAAAEAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAJGdHJhawAAAGh0a2hkAQAAAQAAAADnSTvmAAAAAOdJO+YAAAABAAAAAP//////////AAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAMAAAABwAAAAAALGVkdHMAAAAkZWxzdAEAAAEAAAABAAAAAAAAAAIAAAAAAAAAAAABAAAAAAGqbWRpYQAAACxtZGhkAQAAAAAAAADnSTvmAAAAAOdJO+YAAAPoAAAAAAAAAAJVxAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAABVW1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAARVzdGJsAAAAlXN0c2QAAAAAAAAAAQAAAIVhdjAxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAwABwBIAAAASAAAAAAAAAABCkFPTSBDb2RpbmcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABBjY3N0AAAAAHwAAAAAAAAYc3R0cwAAAAAAAAABAAAAAgAAAAEAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAIAAAABAAAAHHN0c3oAAAAAAAAAAAAAAAIAAAAmAAAAIgAAABRzdGNvAAAAAAAAAAEAAAPlAAAAFHN0c3MAAAAAAAAAAQAAAAEAAABQbWRhdBIACgwAAAABleNr5kBDQaEyFBAAoAAAAkAAAACWdI6tVhRzeFn8EgAyHjADwIAAAEagAAACQAAAgAC/5krVvDXPF0sTo5kAsA==','base64');
assert.deepEqual(hint(still),{width:12,height:7});
assert.equal(imageDimensions(still),null);
assert.equal(hint(sequence),null);
for(let i=0;i<still.length;i++)assert.equal(hint(still.subarray(0,i)),null);
// Swap ispe and pixi, preserving the associations and essential bit semantics.
const start=still.indexOf('ispe')-4,map=still.indexOf('ipma')+15;
const moved=Buffer.concat([still.subarray(0,start),still.subarray(start+20,start+36),
 still.subarray(start,start+20),still.subarray(start+36)]);
moved[map]=0x82;moved[map+1]=1;
assert.deepEqual(hint(moved),{width:12,height:7});
for(const index of [0,2,127]){
 const bad=Buffer.from(still);bad[map]=index;
 assert.equal(hint(bad),null);
}
const wrong=Buffer.from(still);wrong[map-2]++;
assert.equal(hint(wrong),null);
const duplicate=Buffer.from(still);duplicate[map+1]=1;
assert.equal(hint(duplicate),null);
const png=Buffer.from('89504e470d0a1a0a0000000d494844520000000c00000007','hex');
assert.deepEqual(imageDimensions(png),{kind:'png',width:12,height:7});
assert.equal(hint(png),null);
let windows=0,draws=0;
class FakeWindow{
 constructor(){
  windows++;
  this.webContents={setWindowOpenHandler(){},on(){},session:{setPermissionRequestHandler(){}},
   executeJavaScript(){draws++;return null}};
 }
 async loadURL(){}
 isDestroyed(){return false}
 destroy(){}
}
(async()=>{
 const decode=createImageDecoder(FakeWindow);
 const full=maxPixels=>({mode:'full',maxPixels});
 assert.deepEqual(await decode(still,full(83)),{tooLarge:true,width:12,height:7});
 assert.equal(windows,0);
 await decode(still,full(84));
 await decode(still,full(100));
 await decode(still.subarray(0,-1),full(83));
 await decode(sequence,full(83));
 await decode(still,{mode:'thumb',maxPixels:83});
 await decode(png,full(83));
 assert.equal(draws,6);
 console.log('PASS AVIF still metadata, associations, full preview limit and fallback');
})().catch(error=>{console.error(error);process.exitCode=1});
