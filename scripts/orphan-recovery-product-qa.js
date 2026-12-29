const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict'),os=require('node:os');
function fixture(){const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-orphan-product-'));fs.mkdirSync(path.join(root,'profile'));return root}
const exe=process.argv[2]||require('electron'),script=path.join(__dirname,'orphan-recovery-product-runtime.js');
function run(root,mode){return new Promise((resolve,reject)=>{const crash=mode.startsWith('crash'),c=cp.spawn(exe,[script],{env:{...process.env,KINAN_ORPHAN_FIXTURE:root,KINAN_ORPHAN_MODE:mode},windowsHide:true});let stdout='';const timeout=setTimeout(()=>{c.kill('SIGKILL');reject(Error('timeout '+mode))},30000);c.stdout.on('data',b=>{stdout+=b.toString();process.stdout.write(b);if(crash&&stdout.includes('READY-CRASH'))c.kill('SIGKILL')});c.stderr.on('data',b=>process.stderr.write(b));c.on('error',reject);c.on('exit',(code,signal)=>{clearTimeout(timeout);if(crash?signal==='SIGKILL'&&stdout.includes('READY-CRASH'):code===0)resolve();else reject(Error(mode+' '+code+' '+signal))})})}
(async()=>{
 const root=fixture();for(const mode of ['normal','private','crash','recover'])await run(root,mode);
 const after=fixture();await run(after,'crash-after');await run(after,'recover');
 console.log('PASS actual hard kill after intermediate rename, verified alternate path recovered');
 const replaced=fixture();await run(replaced,'crash-after');
 const parts=fs.readdirSync(replaced).filter(s=>s.endsWith('.kinan-part'));assert.equal(parts.length,1);
 const part=path.join(replaced,parts[0]),preserved=part+'.preserved';fs.renameSync(part,preserved);fs.copyFileSync(preserved,part,fs.constants.COPYFILE_EXCL);
 assert.notEqual(fs.statSync(part,{bigint:true}).ino,fs.statSync(preserved,{bigint:true}).ino);await run(replaced,'recover-refuse');assert(fs.existsSync(part)&&fs.existsSync(preserved));
 const legacy=fixture();await run(legacy,'legacy-bootstrap');await run(legacy,'normal');console.log('PASS prior async envelope compatibility');
 const keyfile=path.join(after,'profile','clip-recovery-v1','key-v1'),cipher=fs.readFileSync(keyfile,'utf8');assert(cipher.startsWith('dpapi-current-user-v1:'));const blob=Buffer.from(cipher.slice(cipher.indexOf(':')+1),'base64');blob[blob.length-1]^=1;const bad=cipher.slice(0,cipher.indexOf(':')+1)+blob.toString('base64');fs.writeFileSync(keyfile,bad);await run(after,'locked');assert.equal(fs.readFileSync(keyfile,'utf8'),bad);console.log('PASS corrupt key retained unchanged');
 const swapped=fixture();await run(swapped,'swap-before-final');const failed=fixture();await run(failed,'fail-final');await run(failed,'recover');console.log('PASS product restart harness fixtures:',root,after,replaced,legacy,swapped,failed);
})().catch(e=>{console.error(e);process.exitCode=1});
