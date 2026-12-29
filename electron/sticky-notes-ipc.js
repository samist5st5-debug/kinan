'use strict';
// Sticky notes on Home (ui/app-sticky-notes.js): kept in the profile file as store.stickyNotes through the store
// writer. A private window never reads nor writes them: it starts with no notes and keeps its own in memory only
// (the shell does not call sticky-notes-set there, and the policy refuses it anyway).
const NOTES=require('../ui/sticky-notes-core.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use)
function registerStickyNotesIpc({handle,getStore,storeWriter}){
 handle('sticky-notes-get',p=>p?.private?{notes:[],private:true}:{notes:NOTES.normalizeNotes(getStore().stickyNotes),private:false});
 handle('sticky-notes-set',(p,notes)=>{
  if(!NOTES.validNotes(notes))return{ok:false,error:'invalid'};
  const result=storeWriter.update({source:'sticky-notes',apply:s=>{
   const current=JSON.stringify(NOTES.normalizeNotes(s.stickyNotes));
   if(current===JSON.stringify(notes)&&Array.isArray(s.stickyNotes))return false;
   s.stickyNotes=notes;
  }});
  return result.ok||result.error==='unchanged'?{ok:true}:{ok:false,error:result.error||'saveFailed'};
 });
}
module.exports={registerStickyNotesIpc};
