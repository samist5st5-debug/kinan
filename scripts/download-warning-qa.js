'use strict';
// Exercise just the warning calls without launching Electron or touching a profile.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {fileErrorCode}=require('../electron/error-log.js');
const message='https://synthetic.invalid/private C:\\synthetic\\private.txt';
for(const [file,labels] of Object.entries({
 'downloads-controller':['Fast download could not start','Held download could not be moved','Downloads close retry failed','Downloads close question unavailable'],
 'main':['Fast downloads could not be stopped'],
 'download-ipc':['Dragging a download failed'],
 'bookmark-ipc':['Clipboard write failed','Invalid bookmarks import'],
 'tabs-controller':['Saving website failed']
})){
 const source=fs.readFileSync(path.join(__dirname,'../electron',file+'.js'),'utf8');
 for(const label of labels){
  const start=source.indexOf("console.warn('"+label);
  assert.ok(start>=0,label);
  const call=source.slice(start).match(/^console\.warn\(.*?\)(?=;[^\s]|\}|;\s*$)/m)[0];
  const cases=[['EACCES','EACCES',message],[message,'UNKNOWN',message]];
  if(label==='Fast download could not start')cases.push([undefined,'download-http-503','download-http-503'],[undefined,'UNKNOWN','download-http-503 '+message]);
  for(const [code,expected,fastError] of cases){
   const error=Object.assign(new Error(message),{code});
   const output=[];
   vm.runInNewContext(call,{console:{warn:(...args)=>output.push(args.join(' '))},fileErrorCode,error,e:error,fastError,item:{job:{error}}});
   if(output.length!==1||output[0].includes('synthetic')||!output[0].includes(expected)){
    console.error('FAIL',label,expected);
    process.exitCode=1;
   }
  }
 }
}
if(!process.exitCode)console.log('9 warning sites passed: system codes, safe HTTP status, and private details suppressed');
