'use strict';
// A clean process exit alone is insufficient: require each runtime's final
// acceptance marker too. Do not silently retry or hide incomplete execution.
const {spawnSync}=require('node:child_process'),path=require('node:path');
const electron=require('electron'),root=path.join(__dirname,'..');
const headless=process.argv.includes('--headless')?['--no-sandbox','--headless','--ozone-platform=headless','--ozone-override-screen-size=1440,1000','--disable-gpu']:[];
for(const [script,marker] of [['popover-input-runtime.js','PASS native underlay routing:'],['interaction-reliability-runtime.js','PASS actual Electron interactions:'],['video-skip-runtime.js','PASS actual Electron video:'],['audit-recovery-runtime.js','PASS audit recovery Electron runtime:'],['permission-query-runtime.js','PASS permission query Electron runtime:'],['popup-window-runtime.js','PASS popup window runtime:'],['service-lifecycle-runtime.js','PASS service lifecycle Electron:'],['hark-lifecycle-runtime.js','PASS Hark lifecycle Electron:']]){
 const physical=script==='popover-input-runtime.js'&&process.argv.includes('--physical-pointer')?['--physical-pointer']:[];
 const result=spawnSync(electron,[...headless,path.join(__dirname,script),...physical],{cwd:root,encoding:'utf8',timeout:150000,maxBuffer:16*1024*1024});
 process.stdout.write(result.stdout||'');process.stderr.write(result.stderr||'');
 if(result.error||result.status!==0||!(result.stdout||'').includes(marker)){
  console.error('FAIL reliability verification:',script,result.error?.message||'exit='+result.status+'; completed='+String((result.stdout||'').includes(marker)));
  process.exit(1);
 }
}
console.log('PASS reliability verification: all eight complete runtime acceptance markers confirmed.');
