'use strict';
// The Windows jump list (right-click on the taskbar icon): New window, Private window, Floating browser, in that
// order, named in the interface language. Each entry starts KINAN with an argument (--kinan-new-window,
// --kinan-private-window, --kinan-floating-window) that a running KINAN receives through second-instance and a
// closed one reads from its own command line. Each entry has its own icon from resources/jumplist (drawn from the
// A3 icon library by scripts/make-jumplist-icons.js); the program icon is used when that file is missing.
const fs=require('node:fs'),path=require('node:path');
const ENTRIES=Object.freeze([
 Object.freeze({args:'--kinan-new-window',key:'kxNewWindow',icon:'new-window'}),
 Object.freeze({args:'--kinan-private-window',key:'privateWindow',icon:'private-window'}),
 Object.freeze({args:'--kinan-floating-window',key:'kxFloatingBrowser',icon:'floating-browser'})]);
function jumpListTasks({nativeText,program,iconDirectory,exists=fs.existsSync}){
 return ENTRIES.map(({args,key,icon})=>{
  const file=iconDirectory?path.join(iconDirectory,icon+'.ico'):'';
  const iconPath=file&&exists(file)?file:program;
  return{type:'task',program,args,title:nativeText(key),description:nativeText(key),iconPath,iconIndex:0};
 });
}
module.exports={jumpListTasks,ENTRIES};
