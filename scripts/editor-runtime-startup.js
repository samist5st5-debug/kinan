'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');

// Shared by the two native input suites. They install the quiet clipboard and
// window fixture before this launches the application's real main entry point.
function startEditorRuntime(app,prefix){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
 const profile=path.join(temp,'profile'),downloads=path.join(temp,'downloads');
 for(const d of [profile,downloads])fs.mkdirSync(d,{recursive:true});
 app.setPath('userData',profile);app.setPath('downloads',downloads);
 app.commandLine.appendSwitch('disable-gpu');
 app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
 const language=process.env.KINAN_LANG==='en'?'en':'ar';
 fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language,startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
 require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
 require('../electron/main.js');
}
module.exports={startEditorRuntime};
