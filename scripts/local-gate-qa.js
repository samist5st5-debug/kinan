'use strict';
// The local gate (LOCAL_GATE.cmd -> scripts/local-gate.js) stands in for GitHub Actions. Node only: the gate's
// plan and decisions are checked here with a fake runner; no Windows step is executed.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.join(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,n),'utf8');
const dir=path.join(root,'.github/workflows');

// Workflows: started by hand only, and they never call a script that does not exist.
for(const name of fs.readdirSync(dir)){
 const flow=read('.github/workflows/'+name).replace(/\r\n/g,'\n');
 for(const [,script] of flow.matchAll(/(?<![\w./-])((?:\.\/)?scripts\/[\w.-]+\.(?:js|ps1))/g))
  assert(fs.existsSync(path.join(root,script)),name+' calls a missing script: '+script);
 const on=/^on:[^\n]*\n((?:[ \t#][^\n]*\n|\n)*)/m.exec(flow);
 assert(on&&/^on:[ \t]*$/m.test(flow),name+': on: must be a block');
 const triggers=[...on[1].matchAll(/^  ([\w-]+):/gm)].map(m=>m[1]);
 assert.deepEqual(triggers,['workflow_dispatch'],name+' must start by hand only, found: '+triggers);
}

// Billing blocks GitHub's own machines, so the Windows jobs run on the owner's self-hosted Windows runner
// (docs/project/self-hosted-runner.md). The extra label keeps them off any other runner; Linux jobs stay as they were.
const RUNNER='[self-hosted, Windows, X64, kinan-pc]';
const runsOn=name=>[...read('.github/workflows/'+name).replace(/\r\n/g,'\n').matchAll(/^  ([\w-]+):\n(?:    [^\n]*\n)*?    runs-on: ([^\n]+)/gm)].map(m=>m[1]+'='+m[2].trim());
assert.deepEqual(runsOn('source-validation.yml'),['validate='+RUNNER,'defender-source-audit='+RUNNER,'electron-smoke=ubuntu-latest'],'source validation runners');
assert.deepEqual(runsOn('windows-build.yml'),['build='+RUNNER],'windows build runner');
assert.deepEqual(runsOn('release.yml'),['release='+RUNNER],'release runner');
assert.deepEqual(runsOn('update-project-md.yml').map(r=>r.split('=')[1]),['ubuntu-latest'],'PROJECT.md update stays on Linux');
assert(!/windows-latest/.test(fs.readdirSync(dir).map(n=>read('.github/workflows/'+n)).join('\n')),'no job waits for a GitHub Windows machine');

const gate=require('./local-gate.js');
const plan=gate.plan(),ran=plan.steps,skipped=plan.notRun;
assert(ran.length&&skipped.length);
const sourceCheck=ran.find(step=>step.id==='check');
assert.deepEqual(sourceCheck.commands,[{file:'{npm}',args:['run','lint','--','--quiet']},{file:'{node}',args:['scripts/qa.js']}],
 'local source validation includes the lint step from npm precheck');
assert.equal(new Set(ran.map(s=>s.id)).size,ran.length,'step ids are unique');
for(const step of ran){
 assert(step.title&&/[؀-ۿ]/.test(step.title),step.id+' needs an Arabic title');
 for(const command of step.commands)for(const arg of command.args){
  const script=/(?:^|[\\/])scripts[\\/][\w.-]+\.(js|ps1)$/.exec(arg);
  if(script)assert(fs.existsSync(path.resolve(root,arg)),'missing gate script '+arg);
 }
}
// Every script the two validation workflows use is either run by the gate or listed as not run.
const covered=JSON.stringify(plan);
for(const name of ['source-validation.yml','windows-build.yml'])
 for(const [,script] of read('.github/workflows/'+name).matchAll(/scripts\/([\w.-]+\.(?:js|ps1))/g))
  assert(covered.includes(script),name+': '+script+' is neither run nor listed as not run');
// Nothing that packages, installs, publishes, pushes, signs or moves the real pointer.
const executed=JSON.stringify(ran.map(s=>s.commands));
for(const forbidden of [/"run","dist/,/run dist/,/electron-builder/,/publish/i,/"push"/,/update-manifest\.js/,/update-keygen/,/signing-key/,/installer-runtime-qa/,/installer-update-runtime/,/--lifecycle-fixture/,/--physical-pointer/])
 assert(!forbidden.test(executed),'forbidden in the gate: '+forbidden);
for(const command of ran.flatMap(s=>s.commands))if(command.args.some(a=>a.includes('verify-windows-build.js')))assert(command.args.includes('--check'),'the EXE verifier is only syntax-checked');
for(const command of ran.flatMap(s=>s.commands))if(command.args.some(a=>a.includes('installer-page-runtime-qa.js')))assert(command.args.includes('--compile-only'),'installer pages are compiled only, never opened');
// npm ci reproduces the lock file in a temporary folder: the project's node_modules is never replaced.
const lock=ran.find(s=>s.id==='lockfile');
assert(lock&&lock.commands.every(c=>c.cwd==='{lockdir}'),'npm ci runs in a temporary folder only');
// Secrets never reach a step.
const env=gate.childEnv({PATH:'x',KINAN_UPDATE_SIGNING_KEY:'a',KINAN_UPDATE_KEY:'b',KINAN_RELEASE_TOKEN:'c',GH_TOKEN:'d',GITHUB_TOKEN:'e',EVS_PASSWD:'f',ELECTRON_RUN_AS_NODE:'1',GITHUB_ACTIONS:'true',CI:'true'});
assert.deepEqual(env,{PATH:'x'});

// Decisions, with a fake runner.
const fake=[
 {id:'a',title:'أ',commands:[{file:'x',args:[]}]},
 {id:'b',title:'ب',commands:[{file:'x',args:[]},{file:'y',args:[]}]},
 {id:'c',title:'ج',windows:true,commands:[{file:'x',args:[]}]},
 {id:'d',title:'د',expect:'DEFENDER_RESULT=NO_DETECTION',unavailable:'DEFENDER_RESULT=UNAVAILABLE',commands:[{file:'x',args:[]}]},
];
const run=(outputs,platform='win32')=>{let i=0;const calls=[];const results=gate.runSteps(fake,{platform,exec:c=>{calls.push(c);return outputs[i++]}});return{results,calls}};
const ok={status:0,output:''},bad={status:1,output:''},clean={status:0,output:'DEFENDER_RESULT=NO_DETECTION'};
let r=run([bad,bad,ok,clean]);
assert.deepEqual(r.results.map(x=>x.status),['fail','fail','pass','pass'],'a failure never stops the following steps');
assert.equal(r.calls.length,4,'a failed command ends its own step only');
assert.equal(gate.exitCode(r.results),1);
r=run([ok,ok,ok,ok,{status:0,output:'DEFENDER_RESULT=UNAVAILABLE (off)'}]);
assert.equal(r.results[3].status,'notrun','Defender unavailable is not a pass');
assert.equal(gate.exitCode(r.results),2,'a gate with a required step not run does not exit 0');
r=run([ok,ok,ok,ok,ok]);assert.equal(r.results[3].status,'fail','a silent scanner is not a pass');
r=run([ok,ok,ok,ok,clean]);assert.equal(gate.exitCode(r.results),0);
r=run([ok,ok,ok,clean],'linux');assert.equal(r.results[2].status,'notrun','Windows-only steps are not run elsewhere');
r=run([{status:null,error:'ETIMEDOUT',output:''},ok,ok,ok,clean]);assert.equal(r.results[0].status,'fail','a timeout is a failure');
const text=gate.summary(run([bad,ok,ok,ok,{status:0,output:'DEFENDER_RESULT=UNAVAILABLE'}]).results,skipped,{commit:'abc1234',dirty:true,date:'2026-01-01'});
for(const part of ['فشل','نجح','لم يُشغَّل','abc1234','غير ملتزمة'])assert(text.includes(part),'summary lacks '+part);

// --dry-run prints the plan and runs nothing.
const dry=spawnSync(process.execPath,[path.join(__dirname,'local-gate.js'),'--dry-run'],{encoding:'utf8'});
assert.equal(dry.status,0,dry.stderr);assert.deepEqual(JSON.parse(dry.stdout).steps.map(s=>s.id),ran.map(s=>s.id));
// The double-click entry: CRLF, no BOM, ASCII, runs the gate.
const cmd=fs.readFileSync(path.join(root,'LOCAL_GATE.cmd'));
assert(!/[^\x00-\x7f]/.test(cmd.toString('latin1')),'LOCAL_GATE.cmd stays ASCII');
assert(!/(^|[^\r])\n/.test(cmd.toString()),'LOCAL_GATE.cmd must be CRLF');
assert(cmd.toString().includes('scripts\\local-gate.js'));
assert(/^build\/$/m.test(read('.gitignore'))&&gate.OUTPUT.startsWith('build/'),'results go to a git-ignored folder');
// The runner's setup lives in one living doc (owner 2026-12-07): the workflows' header comments point at it, and no file
// points at the deleted HANDOFF note any more.
assert(fs.existsSync(path.join(root,'docs/project/self-hosted-runner.md')),'docs/project/self-hosted-runner.md holds the runner setup');
assert(!fs.existsSync(path.join(root,'HANDOFF-self-hosted-runner.md')),'the HANDOFF note is gone');
for(const w of ['release','source-validation','windows-build'])assert(/^# Runs on the owner's self-hosted Windows runner \(label kinan-pc, docs\/project\/self-hosted-runner\.md\)/m.test(read('.github/workflows/'+w+'.yml')),w+'.yml points at docs/project/self-hosted-runner.md');
for(const n of ['PROJECT.md','AGENTS.md','.github/workflows/release.yml','.github/workflows/source-validation.yml','.github/workflows/windows-build.yml'])assert(!read(n).includes('HANDOFF-self-hosted-runner'),n+' no longer names the HANDOFF note');
console.log('PASS local gate: workflows are manual and call existing scripts; the gate covers them without packaging, installing or publishing; failures, unavailable Defender and dry run behave.');
