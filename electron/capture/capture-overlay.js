'use strict';
// The region picker that runs inside the page (isolated world), as a string main can inject with the frozen frame.
// It works like the Windows snipping tool: a quiet shade and a crosshair, drag to light an area, and releasing the
// button takes it at once. Escape or the right button cancels; a click without a drag takes nothing and keeps waiting.
// Anything to adjust afterwards is the editor's crop. No innerHTML anywhere (the shell's lint forbids it).
const MIN_SIDE=4;
function regionOverlayScript({image='',width=0,height=0,hint=''}={}){
 return `(function(){return new Promise(function(resolve){
// A picker left behind (its caller gone) is closed, never allowed to block the next one.
if(window.__kinanCaptureCancel)window.__kinanCaptureCancel();
var stale=document.getElementById('__kinanCaptureOverlay');if(stale)stale.remove();
var HINT=${JSON.stringify(String(hint||''))};
var IMG=${JSON.stringify(String(image||''))};
var VW=${Number(width)||0}||innerWidth,VH=${Number(height)||0}||innerHeight;
var MIN=${MIN_SIDE};
// The picker lives in a closed shadow root: the page shares the DOM, and the frozen frame can hold pixels from another
// origin (a payment or mail frame) that its scripts must not read. Only this isolated world keeps the root.
var host=document.createElement('div');host.id='__kinanCaptureOverlay';
host.style.cssText='all:initial;position:fixed;inset:0;z-index:2147483647';
var root=host.attachShadow({mode:'closed'});window.__kinanCaptureRoot=root;
function add(parent,tag,id,css){var node=document.createElement(tag);if(id)node.id=id;node.style.cssText=css;parent.appendChild(node);return node}
// Sized like the frozen frame (innerWidth includes the scrollbar, inset:0 does not): a squeezed frame would show every
// pixel off its place, and the crop would not be what was selected.
var ov=add(root,'div','','position:fixed;left:'+(-document.documentElement.clientLeft)+'px;top:0;width:'+VW+'px;height:'+VH+'px;cursor:crosshair;user-select:none;-webkit-user-select:none;overflow:hidden');
var shot=add(ov,'img','','position:absolute;inset:0;width:100%;height:100%;pointer-events:none;user-select:none');shot.src=IMG;shot.alt='';
var SHADE='rgba(0,0,0,.35)';
var shade=add(ov,'div','__kinanCaptureShade','position:absolute;inset:0;pointer-events:none;background:'+SHADE);
// The lit area: its own shadow shades everything around it.
var box=add(ov,'div','__kinanCaptureBox','position:absolute;display:none;box-sizing:content-box;margin:-1px 0 0 -1px;border:1px solid #fff;pointer-events:none;box-shadow:0 0 0 9999px '+SHADE);
var sizeTag=add(ov,'div','__kinanCaptureSize','position:absolute;display:none;padding:2px 6px;border-radius:4px;background:rgba(21,21,23,.9);color:#fff;font:11px/1.4 system-ui;white-space:nowrap;direction:ltr;pointer-events:none');
var help=add(ov,'div','__kinanCaptureHint','position:absolute;left:50%;top:16px;transform:translateX(-50%);padding:6px 12px;border-radius:8px;background:rgba(21,21,23,.9);color:#fff;font:12px/1.5 system-ui;white-space:nowrap;pointer-events:none');
help.dir='auto';help.textContent=HINT;if(!HINT)help.style.display='none';
document.documentElement.appendChild(host);
var start=null,finished=false;
function finish(result){
 if(finished)return;finished=true;host.remove();delete window.__kinanCaptureRoot;window.__kinanCaptureCancel=null;
 window.removeEventListener('keydown',onKey,true);window.removeEventListener('resize',onResize);resolve(result);
}
window.__kinanCaptureCancel=function(){finish(null)};
// A resized view no longer matches the frozen frame.
function onResize(){if(Math.abs(innerWidth-VW)>2||Math.abs(innerHeight-VH)>2)finish(null)}
function onKey(event){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(null)}}
function area(event){
 var x=Math.max(0,Math.min(VW,event.clientX)),y=Math.max(0,Math.min(VH,event.clientY));
 return {x:Math.round(Math.min(start.x,x)),y:Math.round(Math.min(start.y,y)),width:Math.round(Math.abs(x-start.x)),height:Math.round(Math.abs(y-start.y))};
}
function idle(){start=null;box.style.display='none';sizeTag.style.display='none';shade.style.display='block';help.style.display=HINT?'block':'none'}
ov.addEventListener('mousedown',function(event){
 event.preventDefault();
 if(event.button===0)start={x:Math.max(0,Math.min(VW,event.clientX)),y:Math.max(0,Math.min(VH,event.clientY))};
});
ov.addEventListener('mousemove',function(event){
 if(!start)return;
 var r=area(event);
 shade.style.display='none';help.style.display='none';box.style.display='block';sizeTag.style.display='block';
 box.style.left=r.x+'px';box.style.top=r.y+'px';box.style.width=r.width+'px';box.style.height=r.height+'px';
 sizeTag.textContent=r.width+' \\u00d7 '+r.height;
 sizeTag.style.left=Math.max(4,Math.min(VW-90,r.x+r.width-70))+'px';
 sizeTag.style.top=(r.y+r.height+28<VH?r.y+r.height+6:Math.max(4,r.y-24))+'px';
});
ov.addEventListener('mouseup',function(event){
 if(event.button!==0||!start)return;
 var r=area(event);
 if(r.width<MIN||r.height<MIN){idle();return}
 finish(r);
});
// The right button cancels; handled here so the page's own menu never opens.
ov.addEventListener('contextmenu',function(event){event.preventDefault();event.stopPropagation();finish(null)});
window.addEventListener('keydown',onKey,true);
window.addEventListener('resize',onResize);
})})()`;
}
module.exports={regionOverlayScript};
