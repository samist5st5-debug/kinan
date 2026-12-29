'use strict';
// Which uncaught main-process errors are not worth the «حدث خطأ غير متوقع في كنان» / «KINAN ran into an unexpected
// error» box. They are still written to the error log. Non-fatal: a broken pipe (a closed console), and touching a
// page or window Chromium already destroyed (a page that closed itself, a crashed helper): nothing of the profile is
// at risk and a restart would not help, so asking for one only frightens the person.
const GONE_READS=/^Cannot read properties of (?:undefined|null) \(reading '(?:isDestroyed|webContents)'\)$/;
function isNonFatal(error){
 if(!error||typeof error!=='object')return false;
 if(error.code==='EPIPE')return true;
 const message=String(error.message||'');
 return message==='Object has been destroyed'||(error instanceof TypeError&&GONE_READS.test(message));
}
module.exports={isNonFatal};
