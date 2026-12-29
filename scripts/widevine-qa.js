'use strict';
// Protected video: castlabs' Electron (Widevine), the capped CDM wait, the mediaKeySystem permission,
// the recording's display-capture permission (Electron 45) and the VMP signing hook.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
(async()=>{
  const pkg=JSON.parse(read('package.json')),lock=JSON.parse(read('package-lock.json'));
  const spec=pkg.devDependencies.electron,tag=/^github:castlabs\/electron-releases#v(\d+\.\d+\.\d+)\+wvcus$/.exec(spec);
  assert(tag,'Electron comes from castlabs (Widevine), pinned to one +wvcus tag');
  assert.equal(lock.packages['node_modules/electron'].version,tag[1]+'+wvcus','the lockfile installs the same castlabs build');
  assert.equal(pkg.build.electronDownload?.mirror,'https://github.com/castlabs/electron-releases/releases/download/','electron-builder packs the castlabs build, not stock Electron');
  assert.equal(pkg.build.afterSign,'scripts/vmp-sign.js');

  const {waitForWidevine}=require('../electron/widevine.js');
  assert.equal(await waitForWidevine({}),false,'stock Electron (no components) starts normally');
  const messages=[],log=value=>messages.push(value);
  assert.equal(await waitForWidevine({log,components:{whenReady:async()=>{},status:()=>({fixture:true})}}),true);
  const started=Date.now();
  assert.equal(await waitForWidevine({components:{whenReady:()=>new Promise(()=>{})},timeoutMs:30}),false,'a CDM that never arrives does not hold the window');
  assert(Date.now()-started<1000);
  assert.equal(await waitForWidevine({log,components:{whenReady:()=>Promise.reject(Error('offline'))}}),false);
  assert.deepEqual(messages,['Widevine: ready','Widevine: not ready, continuing (COMPONENT_FAILED)']);
  const main=read('electron/main.js');
  // hark/startup: the window may open before the CDM; every website page waits for it (the page gate), same 5 s cap.
  const gate=main.indexOf('pageGate.open(Promise.all([loginsReady,waitAtMost(adblockReady,ADBLOCK.EARLY_HOLD_MS),widevineReady]))'),firstWindow=main.indexOf('createWindow(false',gate);
  assert(main.includes("waitForWidevine({components:require('electron').components,timeoutMs:5000")&&gate>-1&&!main.includes('await widevineReady'),'pages wait for the CDM (capped); the window does not');
  assert(firstWindow>gate,'the gate waits on the CDM before any window or page');

  const downloads=read('electron/downloads-controller.js');
  assert(/permitted=new Set\(\[[^\]]*'mediaKeySystem'[^\]]*\]\)/.test(downloads)&&/permission==='mediaKeySystem'[^)]*\)&&policy!=='block'/.test(downloads),'protected video is allowed by default unless the site is blocked');
  assert(/\(permission==='media'\|\|permission==='display-capture'\)&&isChromeUi\(wc\)/.test(downloads)&&!/permitted=new Set\(\[[^\]]*'display-capture'/.test(downloads),'only KINAN itself may capture (the page recording); websites never get display-capture');

  const {vmpSign}=require('./vmp-sign.js');
  const quiet={log(){},warn(){}};
  const calls=[],run=(cmd,args)=>{calls.push([cmd,...args].join(' '))};
  assert.equal(vmpSign({electronPlatformName:'linux',appOutDir:'x'},{run,env:{},log:quiet}),'skipped');
  assert.equal(vmpSign({electronPlatformName:'win32',appOutDir:'D:/w'},{run,env:{},log:quiet,platform:'win32'}),'signed');
  assert.deepEqual(calls,['py -3 -m castlabs_evs.vmp --version','py -3 -m castlabs_evs.vmp -n sign-pkg --streaming D:/w','py -3 -m castlabs_evs.vmp -n verify-pkg D:/w'],'Windows tries the py launcher first');
  // A python on PATH without castlabs-evs (an older or 32-bit install) must not hide the one py -3 finds, and the
  // reverse: no py launcher falls back to python. EVS_PYTHON wins over both.
  const only=want=>(cmd,args)=>{if(cmd!==want)throw Error('not here');calls.push([cmd,...args].join(' '))};
  calls.length=0;assert.equal(vmpSign({electronPlatformName:'win32',appOutDir:'D:/w'},{run:only('python'),env:{},log:quiet,platform:'win32'}),'signed');
  assert(calls.every(c=>c.startsWith('python -m castlabs_evs.vmp')),'falls back to python when py is missing');
  calls.length=0;assert.equal(vmpSign({electronPlatformName:'win32',appOutDir:'D:/w'},{run:only('C:/py/python.exe'),env:{EVS_PYTHON:'C:/py/python.exe'},log:quiet,platform:'win32'}),'signed');
  assert(calls.every(c=>c.startsWith('C:/py/python.exe -m castlabs_evs.vmp')),'EVS_PYTHON is used as given');
  const missing=()=>{throw Error('no python')};
  assert.throws(()=>vmpSign({electronPlatformName:'win32',appOutDir:'D:/w'},{run:missing,env:{},log:quiet}),/castlabs_evs.account reauth/,'on this PC a build without a valid EVS login fails, never ships development-signed');
  assert.equal(vmpSign({electronPlatformName:'win32',appOutDir:'D:/w'},{run:missing,env:{CI:'true'},log:quiet}),'skipped','CI without EVS secrets only warns');
  assert.throws(()=>vmpSign({electronPlatformName:'win32',appOutDir:'D:/w'},{run:missing,env:{CI:'true',EVS_REQUIRED:'1'},log:quiet}),/reauth/);
  let flaky=0;const drop=(cmd,args)=>{if(args.includes('sign-pkg')&&flaky++<2)throw Error('connection reset')};
  assert.equal(vmpSign({electronPlatformName:'win32',appOutDir:'D:/w'},{run:drop,env:{},log:quiet,platform:'win32'}),'signed','a dropped upload is retried');
  flaky=0;assert.throws(()=>vmpSign({electronPlatformName:'win32',appOutDir:'D:/w'},{run:(c,a)=>{if(a.includes('sign-pkg'))throw Error('connection reset')},env:{},log:quiet,platform:'win32'}),/connection reset/,'three failed uploads fail the build');

  const release=read('.github/workflows/release.yml');
  assert(release.includes('castlabs_evs.account -n reauth')&&release.indexOf('castlabs_evs.account')<release.indexOf('npm run dist'),'the release logs in to EVS before building');
  assert(release.includes('EVS_REQUIRED: ${{ vars.KINAN_EVS_REQUIRED }}'),'signing becomes mandatory only when the account is set up');
  // Supply chain: every action is a fixed commit, the signing tool a fixed version, installed in a step with no secrets,
  // and the update key is on disk only inside the steps that read it.
  const flows=require('node:fs').readdirSync(require('node:path').join(__dirname,'../.github/workflows')).map(n=>read('.github/workflows/'+n));
  for(const flow of flows)for(const use of flow.matchAll(/uses:\s*(\S+)([^\n]*)/g))assert(/^[\w./-]+@[0-9a-f]{40}$/.test(use[1])&&/#\s*v\d+\.\d+\.\d+/.test(use[2]),'an action is not pinned to a commit: '+use[1]);
  const steps=release.replace(/\r\n/g,'\n').split(/\n {6}- /),installs=steps.filter(s=>/pip install/.test(s));
  assert(installs.length===1&&/castlabs-evs==\d+\.\d+\.\d+/.test(installs[0])&&!installs[0].includes('secrets.'),'castlabs-evs is pinned and installed without secrets');
  for(const step of steps.filter(s=>/> "\$key"/.test(s)))assert(/trap 'rm -f "\$key"' EXIT/.test(step),'the key file is removed by the step that writes it');
  console.log('PASS protected video: castlabs Electron pinned and packed, capped Widevine wait before the first page (the window may come first), mediaKeySystem allowed unless blocked, recording display-capture for KINAN only, VMP signing hook (skip/required) and EVS login in the release.');
})().catch(error=>{console.error('WIDEVINE QA FAILED:',error);process.exitCode=1});
