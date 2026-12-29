'use strict';
// Native page widgets can retain the pointer target after a transparent shell
// view is raised. Convert their native DIP coordinates to the shell widget.
// Only main-process native input is accepted, never website-generated DOM IPC.
// held: the button pressed on the page and not released yet (view-layout.js keeps it from the forwarded mouseDown).
// Electron's before-mouse-event reports no button state, so a forwarded move of a drag would reach the shell as a move
// with nothing held, and a drag in a field of a raised popup (History search) selected text only now and then (Windows
// feedback 2, item 3). Such a move now carries '<button>ButtonDown', as a real drag does.
function toShellMouse(input,bounds,held=null){
 if(!input||!['mouseDown','mouseUp','mouseMove'].includes(input.type)||
   !Number.isFinite(input.x)||!Number.isFinite(input.y)||!bounds)return null;
 const x=input.x+bounds.x,y=input.y+bounds.y;
 if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>100000||Math.abs(y)>100000)return null;
 const out={type:input.type,x:Math.round(x),y:Math.round(y)};
 if(['left','right','middle'].includes(input.button))out.button=input.button;
 // A move carries no click count: with one, every move of a drag read as a new press and moved the caret instead of
 // extending the selection.
 if(input.type!=='mouseMove'&&Number.isInteger(input.clickCount))out.clickCount=Math.max(1,Math.min(3,input.clickCount));
 if(Array.isArray(input.modifiers))out.modifiers=input.modifiers.filter(x=>typeof x==='string');
 if(input.type==='mouseMove'&&['left','right','middle'].includes(held)){
  const mods=(out.modifiers||[]).filter(x=>!/buttondown$/i.test(x));mods.push(held+'ButtonDown');out.modifiers=mods;out.button=held;
 }
 return out;
}
module.exports={toShellMouse};
