'use strict';
const assert=require('node:assert/strict');
const {computeWebViewBounds}=require('../electron/layout-manager.js');
assert.deepEqual(computeWebViewBounds({width:1400,height:900,headerHeight:122,sidebarWidth:44,side:'left'}),
 {x:44,y:122,width:1356,height:778});
assert.deepEqual(computeWebViewBounds({width:1400,height:900,headerHeight:122,sidebarWidth:44,side:'right'}),
 {x:0,y:122,width:1356,height:778});
assert.deepEqual(computeWebViewBounds({width:1400,height:900,headerHeight:122,sidebarWidth:0,side:'right'}),
 {x:0,y:122,width:1400,height:778});
assert.deepEqual(computeWebViewBounds({width:20,height:60,headerHeight:800,sidebarWidth:200,side:'left'}),
 {x:19,y:59,width:1,height:1});
assert.deepEqual(computeWebViewBounds({width:NaN,height:Infinity,headerHeight:undefined}),
 {x:0,y:0,width:1,height:1});
for(const scale of [1,1.25,1.5,2])for(const width of [900,1366,1920,2560]){
 const hidden=computeWebViewBounds({width,height:1000,headerHeight:76*scale,sidebarWidth:0,side:'left'});
 assert.equal(hidden.x+hidden.width,width,'Hidden sidebar leaves no right reservation');
 const shown=computeWebViewBounds({width,height:1000,headerHeight:113*scale,sidebarWidth:48*scale,side:'left'});
 assert.equal(shown.x+shown.width,width,'Visible left sidebar also reaches the right edge');
}
console.log('OK native WebContentsView bounds recalculation, sidebar reserve and malformed geometry.');
