'use strict';
// Sorts what the main process prints before it reaches the local error log. Electron reports every failed
// page navigation as a process warning ("(node:123) electron: Failed to load URL: … with error: ERR_…"),
// which Node prints through console.error: one unreachable site, an ad frame the blocker stopped, or a
// navigation the person cancelled each landed in the log as an error (about 50 a day on the owner's PC).
// A site that does not answer is normal browsing, already shown to the person on KINAN's error page, so it
// becomes one short warning ("load-failed host ERR_…"), and the expected ones are not written at all.
const LOAD_FAILED=/electron: Failed to load URL: (\S+) with error: (ERR_[A-Z0-9_]+)/;
const QUIET=new Set(['ERR_ABORTED','ERR_BLOCKED_BY_CLIENT']);
function hostOf(raw){try{return new URL(raw).host||'[url]'}catch{return '[url]'}}
// Answers how a console line should be logged: null to skip the log, or {kind,parts}.
function classifyConsole(level,args){
 const text=typeof args?.[0]==='string'?args[0]:'';
 const match=LOAD_FAILED.exec(text);
 if(match){if(QUIET.has(match[2]))return null;return {kind:'load-failed',parts:[hostOf(match[1]),match[2]]}}
 // Node's hint that follows a process warning is noise in a log file.
 if(/^\(Use `.* --trace-warnings \.\.\.` to show where the warning was created\)$/.test(text))return null;
 return {kind:level,parts:args};
}
// A cancelled navigation (-3 ERR_ABORTED: the person typed a new address or pressed Stop) is not a failure.
function isAbortedNavigation(error){
 return error?.errno===-3||error?.code===-3||error?.code==='ERR_ABORTED'||/\bERR_ABORTED\b|\(-3\) loading\b/.test(String(error?.message||''));
}
module.exports={classifyConsole,isAbortedNavigation};
