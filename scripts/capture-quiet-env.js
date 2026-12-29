'use strict';
// For the capture checks that run in a real Electron on a person's own computer. Require it BEFORE main.js or the
// capture module:
//  1) the Windows clipboard is never touched: every clipboard call goes to memory (a check once replaced the owner's
//     copied picture with its test page while he was working);
//  2) test windows open off screen and never take the keyboard from the person.
const {app,BrowserWindow,clipboard}=require('electron');

let held=[];
const fake={
 write:async items=>{held=[...items]},
 read:async()=>held,
 writeText:async text=>{held=[{types:['text/plain'],getType:async()=>new Blob([String(text)],{type:'text/plain'})}]},
 readText:async()=>{try{return await(await held[0].getType('text/plain')).text()}catch{return ''}},
 clear:()=>{held=[]},
 writeImage:undefined,
};
for(const [name,value] of Object.entries(fake)){
 Object.defineProperty(clipboard,name,{value,configurable:true,writable:true});
 // Without the replacement the check must not run at all.
 if(clipboard[name]!==value)throw Error('the real clipboard could not be replaced: '+name);
}

const OFF_SCREEN={x:-4200,y:60};
// Windows would otherwise stop painting a window it cannot see, and the pictures would be stale or fail.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
BrowserWindow.prototype.show=function(){this.setPosition(OFF_SCREEN.x,OFF_SCREEN.y);this.showInactive()};
BrowserWindow.prototype.maximize=function(){};
BrowserWindow.prototype.focus=function(){};
module.exports={OFF_SCREEN};
