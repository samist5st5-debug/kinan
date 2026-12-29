'use strict';
// The Windows default browser check: the https UserChoice ProgId (reg.exe output) against the installer's KINANBrowserHTML,
// read from UserChoiceLatest (newer Windows 11) before UserChoice, with app.isDefaultProtocolClient only when the key cannot be read, and nothing read off Windows.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createDefaultBrowserReader,parseUserChoiceProgId,parseUserChoiceLatestProgId,isKinanProgId,KINAN_PROGID,USER_CHOICE_KEY,USER_CHOICE_LATEST_KEY}=require('../electron/default-browser.js');
(async()=>{
 const out=progId=>'\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice\r\n    ProgId    REG_SZ    '+progId+'\r\n\r\n';
 assert.equal(parseUserChoiceProgId(out('KINANBrowserHTML')),'KINANBrowserHTML');
 assert.equal(parseUserChoiceProgId(out('ChromeHTML')),'ChromeHTML');
 assert.equal(parseUserChoiceProgId(out('MSEdgeHTM')),'MSEdgeHTM');
 assert.equal(parseUserChoiceProgId('\uFEFF'+out('FirefoxURL-308046B0AF4A39CB').replace(/\r\n/g,'\n')),'FirefoxURL-308046B0AF4A39CB','BOM and LF line ends');
 assert.equal(parseUserChoiceProgId('    Hash    REG_SZ    abc=\r\n'),'','no ProgId line');
 assert.equal(parseUserChoiceProgId(''),'');assert.equal(parseUserChoiceProgId(null),'');
 assert(isKinanProgId('KINANBrowserHTML')&&isKinanProgId('kinanbrowserhtml'));assert(!isKinanProgId('ChromeHTML')&&!isKinanProgId('')&&!isKinanProgId(null));
 // The installer registers exactly this ProgId for http and https.
 const nsh=fs.readFileSync(path.join(__dirname,'..','windows','installer.nsh'),'utf8');
 assert.match(nsh,new RegExp('URLAssociations" "https" "'+KINAN_PROGID+'"'),'installer.nsh registers https as '+KINAN_PROGID);
 const calls=[];
 // UserChoiceLatest (Windows 11 24H2+): the ProgId sits in a ProgId subkey; reg query /s prints both keys.
 const latest=(progId,{asDefault=false,lang='(Default)'}={})=>'\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoiceLatest\r\n    Hash    REG_SZ    q1w2e3=\r\n\r\n'+
  'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoiceLatest\\ProgId\r\n    '+(asDefault?lang:'ProgId')+'    REG_SZ    '+progId+'\r\n\r\n';
 assert.equal(parseUserChoiceLatestProgId(latest('ChromeHTML')),'ChromeHTML','nested ProgId\\ProgId');
 assert.equal(parseUserChoiceLatestProgId(latest('KINANBrowserHTML',{asDefault:true})),'KINANBrowserHTML','ProgId subkey default value');
 assert.equal(parseUserChoiceLatestProgId(latest('KINANBrowserHTML',{asDefault:true,lang:'(Standard)'})),'KINANBrowserHTML','localized default value name');
 assert.equal(parseUserChoiceLatestProgId('\r\nHKEY_CURRENT_USER\\X\\UserChoiceLatest\r\n    (Default)    REG_SZ    Nope\r\n    Hash    REG_SZ    a=\r\n'),'','a default value outside the ProgId subkey is not a choice');
 assert.equal(parseUserChoiceLatestProgId(out('MSEdgeHTM')),'MSEdgeHTM','a direct ProgId value on the key');
 assert.equal(parseUserChoiceLatestProgId(''),'');assert.equal(USER_CHOICE_LATEST_KEY,USER_CHOICE_KEY+'Latest');
 // runner(answers): answers.latest / answers.legacy are reg.exe output, an Error (key missing) or a function(cb).
 const runner=answers=>(exe,args,opts,cb)=>{calls.push({exe,args,opts});
  const result=args[1]===USER_CHOICE_LATEST_KEY?answers.latest:answers.legacy;
  if(typeof result==='function')return result(cb);if(result instanceof Error)return cb(result,'');cb(null,result)};
 const missing=()=>new Error('The system was unable to find the specified registry key or value.');
 const reader=(legacy,proto=false,platform='win32',latestOut=missing())=>createDefaultBrowserReader({platform,runner:runner({latest:latestOut,legacy}),windowsRoot:'C:\\Windows',isDefaultProtocolClient:()=>proto});
 assert.deepEqual(await reader(out('KINANBrowserHTML')).state(),{supported:true,isDefault:true},'older Windows: no UserChoiceLatest, UserChoice read');
 assert.equal(calls[0].exe,'C:\\Windows\\System32\\reg.exe');assert.deepEqual(calls[0].args,['query',USER_CHOICE_LATEST_KEY,'/s'],'UserChoiceLatest first');
 assert.deepEqual(calls[1].args,['query',USER_CHOICE_KEY,'/v','ProgId'],'then UserChoice');
 for(const c of calls){assert.equal(c.opts.shell,false,'no shell');assert(c.opts.timeout>0&&c.opts.timeout<=10000,'a short timeout')}
 calls.length=0;
 assert.deepEqual(await reader(out('ChromeHTML'),false,'win32',latest('KINANBrowserHTML')).state(),{supported:true,isDefault:true},'UserChoiceLatest wins over a stale UserChoice');
 assert.equal(calls.length,1,'UserChoice is not read when UserChoiceLatest answers');
 assert.deepEqual(await reader(out('KINANBrowserHTML'),true,'win32',latest('MSEdgeHTM')).state(),{supported:true,isDefault:false},'chosen another browser in UserChoiceLatest: not default, even with a stale KINAN UserChoice');
 assert.deepEqual(await reader(out('ChromeHTML'),true,'win32','\r\nHKEY_CURRENT_USER\\X\\UserChoiceLatest\r\n    Hash    REG_SZ    a=\r\n').state(),{supported:true,isDefault:false},'UserChoiceLatest without a ProgId: UserChoice decides');
 assert.deepEqual(await reader(out('ChromeHTML'),true).state(),{supported:true,isDefault:false},'another browser chosen: not default even when isDefaultProtocolClient says yes');
 assert.deepEqual(await reader(cb=>cb(new Error('missing')),true).state(),{supported:true,isDefault:true},'both keys unreadable: falls back to isDefaultProtocolClient');
 assert.deepEqual(await reader(cb=>cb(new Error('missing')),false).state(),{supported:true,isDefault:false});
 assert.deepEqual(await reader('garbage',true).state(),{supported:true,isDefault:true},'unparsable output: fallback');
 assert.deepEqual(await createDefaultBrowserReader({platform:'win32',runner:()=>{throw new Error('spawn')},isDefaultProtocolClient:()=>{throw new Error('x')}}).state(),{supported:true,isDefault:false},'a throwing runner and fallback are a no');
 calls.length=0;assert.deepEqual(await reader(out('KINANBrowserHTML'),true,'linux').state(),{supported:false,isDefault:false});assert.equal(calls.length,0,'nothing is run off Windows');
 console.log('PASS default browser check: https UserChoiceLatest (ProgId subkey, newer Windows 11) read first, then UserChoice; ProgId parsed from reg.exe (no shell, timeout) and compared with the installer\'s KINANBrowserHTML; isDefaultProtocolClient only when the key cannot be read; nothing read off Windows.');
})().catch(error=>{console.error(error);process.exitCode=1});
