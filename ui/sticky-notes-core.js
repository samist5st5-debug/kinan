'use strict';
// Sticky notes on Home: the data rules shared by the shell (ui/app-sticky-notes.js) and the main process
// (electron/sticky-notes-ipc.js). Pure: no DOM, no IPC.
//   note  {id, x, y, color, text, textDone, items:[{id,text,done}], at}   (textDone: the first paragraph's tick, only with tasks)
//         x,y are the note's top corner as a fraction of the Home page size: x is measured from the page's
//         inline-start edge (the right in Arabic, the left in English), so a note mirrors with the language.
//   prefs {visible, removeChecked, askDelete, color, fontSize} in the shell's preferences (pref.stickyNotes).
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(typeof window!=='undefined')window.KINAN_STICKY_NOTES=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 const COLORS=Object.freeze(['yellow','pink','green','blue','lavender']);
 // Light pastels: the note stays light in the dark theme, like paper.
 const SWATCH=Object.freeze({yellow:'#FFF1A6',pink:'#FFD3DF',green:'#CDEFD8',blue:'#D2E5FF',lavender:'#E5DAFF'});
 const FONT_SIZES=Object.freeze(['small','normal','large']);
 const LIMITS=Object.freeze({notes:50,items:100,text:4000,item:500,id:40});
 const DEFAULT_PREFS=Object.freeze({visible:true,removeChecked:false,askDelete:true,color:'yellow',fontSize:'normal'});
 const NOTE_WIDTH=232;
 const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const ID=/^[A-Za-z0-9_-]{1,40}$/;
 const fraction=v=>typeof v==='number'&&Number.isFinite(v)?Math.min(1,Math.max(0,v)):null;
 // Text as typed, without control characters other than new lines and tabs, and within its limit.
 const cleanText=(v,max)=>typeof v==='string'?v.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g,'').slice(0,max):'';
 let counter=0;
 function newId(){counter=(counter+1)%1e6;return 'n'+Date.now().toString(36)+Math.random().toString(36).slice(2,7)+counter.toString(36)}
 function normalizeItem(raw){
  if(!object(raw)||typeof raw.id!=='string'||!ID.test(raw.id))return null;
  return{id:raw.id,text:cleanText(raw.text,LIMITS.item),done:raw.done===true};
 }
 function normalizeNote(raw){
  if(!object(raw)||typeof raw.id!=='string'||!ID.test(raw.id))return null;
  const x=fraction(raw.x),y=fraction(raw.y);
  if(x===null||y===null)return null;
  const seen=new Set(),items=[];
  for(const item of Array.isArray(raw.items)?raw.items:[]){
   const clean=normalizeItem(item);
   if(!clean||seen.has(clean.id))continue;
   seen.add(clean.id);items.push(clean);
   if(items.length>=LIMITS.items)break;
  }
  return{id:raw.id,x,y,color:COLORS.includes(raw.color)?raw.color:'yellow',text:cleanText(raw.text,LIMITS.text),items,
   textDone:raw.textDone===true&&items.length>0,
   at:Number.isFinite(raw.at)&&raw.at>0?Math.floor(raw.at):0};
 }
 // The whole list as saved: valid notes only, no repeated id, at most LIMITS.notes. Anything else is dropped.
 function normalizeNotes(list){
  const out=[],seen=new Set();
  for(const raw of Array.isArray(list)?list:[]){
   const note=normalizeNote(raw);
   if(!note||seen.has(note.id))continue;
   seen.add(note.id);out.push(note);
   if(out.length>=LIMITS.notes)break;
  }
  return out;
 }
 // Whether a list the shell sends is acceptable as it is (the main process refuses rather than silently trims).
 function validNotes(list){
  if(!Array.isArray(list)||list.length>LIMITS.notes)return false;
  const clean=normalizeNotes(list);
  return clean.length===list.length&&JSON.stringify(clean)===JSON.stringify(list);
 }
 function normalizePrefs(raw){
  const x=object(raw)?raw:{},out={...DEFAULT_PREFS};
  // The old «show the add button» switch (button) is gone: the rail's note button never hides, so a saved value is dropped.
  for(const key of ['visible','removeChecked','askDelete'])if(typeof x[key]==='boolean')out[key]=x[key];
  if(COLORS.includes(x.color))out.color=x.color;
  if(FONT_SIZES.includes(x.fontSize))out.fontSize=x.fontSize;
  return out;
 }
 // Where a note sits on a page of `page` size: its saved fraction, kept wholly inside the page (a window made
 // smaller pulls the note in; it never leaves the page). Returns pixels from the inline-start and top edges.
 function place(note,page,size){
  const W=Math.max(0,Number(page?.width)||0),H=Math.max(0,Number(page?.height)||0);
  const w=Math.max(0,Number(size?.width)||NOTE_WIDTH),h=Math.max(0,Number(size?.height)||0);
  const maxX=Math.max(0,W-w),maxY=Math.max(0,H-h);
  const start=Math.round(Math.min(maxX,Math.max(0,(fraction(note?.x)??0)*W)));
  const top=Math.round(Math.min(maxY,Math.max(0,(fraction(note?.y)??0)*H)));
  return{start,top};
 }
 // The reverse: a note dropped at pixels (start, top) on a page of `page` size, clamped, as fractions.
 function toFraction(start,top,page,size){
  const W=Math.max(1,Number(page?.width)||1),H=Math.max(1,Number(page?.height)||1);
  const w=Math.max(0,Number(size?.width)||NOTE_WIDTH),h=Math.max(0,Number(size?.height)||0);
  const s=Math.min(Math.max(0,W-w),Math.max(0,Number(start)||0)),t=Math.min(Math.max(0,H-h),Math.max(0,Number(top)||0));
  const round=v=>Math.round(v*10000)/10000;
  return{x:round(s/W),y:round(t/H)};
 }
 function createNote({x=0.7,y=0.5,color='yellow',text='',items=[]}={}){
  return normalizeNote({id:newId(),x,y,color,text,items,at:Date.now()});
 }
 // With tasks the first paragraph is a task too (it has its own box), so it counts while it has text and is not ticked.
 const openItems=note=>(note?.items||[]).filter(item=>!item.done).length+(note?.items?.length&&note.text&&!note.textDone?1:0);
 return Object.freeze({COLORS,SWATCH,FONT_SIZES,LIMITS,DEFAULT_PREFS,NOTE_WIDTH,newId,normalizeItem,normalizeNote,normalizeNotes,validNotes,
  normalizePrefs,place,toFraction,createNote,openItems,cleanText});
});
