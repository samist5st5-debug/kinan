'use strict';
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {offerBounds,palette}=require('../electron/vault/offer-window.js');
const area={x:100,y:80,width:900,height:580},view={x:42,y:112,width:800,height:430},field={x:75,y:60,width:326,height:34};
const below=offerBounds(area,{view,field,rtl:true,count:3});
assert.deepEqual(below,{x:245,y:286,width:300,height:134});
assert.equal(offerBounds(area,{view,field,count:3}).x+2,217,'LTR follows the field left edge');
assert.equal(offerBounds(area,{view,field,zoom:1.25,count:3}).y,310,'CSS positions project through browser zoom');
const above=offerBounds(area,{view,field:{...field,y:390},count:5});
assert.equal(offerBounds(area,{view,field:{...field,y:270},count:5}).y,496,'scroll under the field when at least one row fits');
assert.equal(above.y+above.height,582,'flip above when the lower edge has no room');
assert.equal(offerBounds(area,{view,field:{...field,x:-1e9}}).y,152,'invalid field falls back to the owned corner');
assert.equal(offerBounds({...area,width:64}),null,'no popup wider than its owner');
assert.equal(palette({theme:'system'},true).dark,true);
assert.equal(palette({theme:'soft'},true).dark,false);
const channels={},sent=[],tab={id:1},p={activeId:1,win:new EventEmitter()};
const sender=Object.assign(new EventEmitter(),{getURL:()=>'https://fixture.invalid/'});
const senderFrame={url:sender.getURL(),processId:1,routingId:3,frameToken:'first',send:(...args)=>sent.push(args)};
const event={sender,senderFrame};
let picker,visible;
require('./page-channels-harness.js')(channels,{
 store:{},findPageOwner:()=>({p,tab}),
 matchingVault:()=>[{id:'one',category:'password',username:'fixture'},{id:'two',category:'password',username:'9999992841'}]
},{showOffer:options=>{picker=options;visible=true;return ()=>{visible=false}}});
function open(){
 channels['kinan:page-autofill-request'](event,{category:'password',requestId:'field'});
 assert(visible);
 assert.deepEqual(Object.keys(picker.rows[0]).sort(),['detail','label']);
 assert.equal(picker.rows[0].detail,'••••••••');
 assert.equal(picker.rows[1].label,'•••• 2841','long numeric login identifiers are masked in the UI');
 assert.equal(sent.length,0);
 return picker;
}
for(const change of [()=>{p.activeId=2},()=>{p.private=true},()=>{senderFrame.frameToken='next'},
 ()=>sender.emit('did-start-navigation'),()=>sender.emit('blur'),
 ()=>channels['kinan:page-autofill-dismiss'](event,{requestId:'field'})]){
 const ui=open();
 change();
 ui.choose(0);
 assert(!visible&&!tab.autofillOffer);
 assert.equal(sent.length,0);
 p.activeId=1;p.private=false;senderFrame.frameToken='first';
}
// Frame placement is separate from frame authorization: unsafe coordinates may not move the owned window.
const embedded={url:sender.getURL(),processId:1,routingId:4,frameToken:'embedded',parent:senderFrame};
sender.mainFrame=senderFrame;
tab.view={getBounds:()=>view};sender.getZoomFactor=()=>1.25;
function frameOffer(frame){
 channels['kinan:page-autofill-request']({sender,senderFrame:frame},{category:'password',requestId:'frame',fieldRect:field});
 const options=picker;options.cancel();return options;
}
assert.deepEqual(frameOffer(embedded).field,field,'verified same-origin ancestry may place beside the field');
assert.equal(frameOffer({...embedded,url:'https://other.fixture.invalid/'}).field,null,'different origin keeps owned fallback without trusting frame coordinates');
assert.equal(frameOffer({...embedded,parent:{...senderFrame}}).field,null,'detached ancestry cannot supply placement');
delete sender.mainFrame;delete tab.view;delete sender.getZoomFactor;
const old=open(),fresh=open();
old.choose(0);
assert(visible&&sent.length===0);
fresh.choose(0);
assert.equal(sent.length,1);
assert.deepEqual(Object.keys(sent[0][1]).sort(),['requestId','token']);
tab.autofillOffer.cancel();
assert.equal(sender.listenerCount('before-input-event'),0);
console.log('PASS picker dismissal, active tab, private mode, document replacement, stale UI and minimal reply');
