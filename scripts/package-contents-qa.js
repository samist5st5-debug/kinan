'use strict';
// No arguments runs temporary fixtures. Manual QA on a stable extracted tree:
// node scripts/package-contents-qa.js --compare trusted.json extracted-root
// Use an independently authenticated UTF-8 JSON array of {path,sha256} from
// approved final payload bytes before archiving. Never derive it from the tree under test.
// Exit 0 matches, 1 reports differences, 2 means invalid input or incomplete inspection.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function validPath(name){
 return typeof name==='string'&&name.split('/').every(part=>part&&
  !/[\\:\x00-\x1f<>|"?*]|[. ]$/.test(part)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
}
function readManifest(file){
 const rows=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(file)));
 if(!Array.isArray(rows)||!rows.length)throw Error('Expected a nonempty manifest array');
 const seen=new Set();
 return rows.map((row,i)=>{
  if(!validPath(row?.path)||seen.has(row.path.toLowerCase())||
     typeof row.sha256!=='string'||!/^[a-f0-9]{64}$/i.test(row.sha256))
   throw Error('Invalid or duplicate manifest entry '+(i+1));
  seen.add(row.path.toLowerCase());
  return {path:row.path,sha256:row.sha256.toLowerCase()};
 });
}
function fileDigest(file,buffer){
 const hash=crypto.createHash('sha256');
 const fd=fs.openSync(file,'r');
 try{
  for(let n;(n=fs.readSync(fd,buffer,0,buffer.length,null))>0;)hash.update(buffer.subarray(0,n));
  return hash.digest('hex');
 }finally{fs.closeSync(fd)}
}
function extractedFiles(root){
 if(!fs.lstatSync(root).isDirectory())throw Error('Expected a directory without a root link');
 root=fs.realpathSync(root);
 const found=[];
 const walk=dir=>{
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
   const full=path.join(dir,entry.name);
   const relative=path.relative(root,full).split(path.sep).join('/');
   if(!validPath(relative)||entry.isSymbolicLink()||fs.realpathSync(full)!==full)
    throw Error('Unsafe package path: '+relative);
   if(entry.isDirectory())walk(full);
   else if(entry.isFile()&&fs.lstatSync(full).nlink===1)found.push(relative);
   else throw Error('Unsupported package entry: '+relative);
  }
 };
 walk(root);
 return found.sort();
}
function compareContents(expected,root){
 const buffer=Buffer.allocUnsafe(256*1024);
 const actual=new Map(extractedFiles(root).map(relative=>
  [relative,fileDigest(path.join(root,relative),buffer)]));
 const missing=[],mismatched=[],unexpected=[];
 for(const file of expected){
  if(!actual.has(file.path))missing.push(file.path);
  else if(actual.get(file.path)!==file.sha256)mismatched.push(file.path);
 }
 const expectedPaths=new Set(expected.map(file=>file.path));
 for(const relative of actual.keys())if(!expectedPaths.has(relative))unexpected.push(relative);
 return{missing:missing.sort(),mismatched:mismatched.sort(),unexpected:unexpected.sort()};
}
function fixtures(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-package-contents-'));
 try{
  const write=(root,relative,bytes)=>{
   const full=path.join(root,relative);
   fs.mkdirSync(path.dirname(full),{recursive:true});
   fs.writeFileSync(full,bytes);
  };
  const expected=[
   {path:'KINAN Browser.exe',sha256:digest('fixture exe')},
   {path:'resources/app.asar',sha256:digest('fixture asar')},
   {path:'resources/snap/KINAN Snap.exe',sha256:digest('fixture snap')}
  ];
  // Sample 1: the extracted tree matches the expected list exactly.
  const exact=path.join(tmp,'exact');
  write(exact,'KINAN Browser.exe','fixture exe');
  write(exact,'resources/app.asar','fixture asar');
  write(exact,'resources/snap/KINAN Snap.exe','fixture snap');
  assert.deepEqual(compareContents(expected,exact),{missing:[],mismatched:[],unexpected:[]},
   'an exact extracted tree matches with nothing missing, different or unexpected');
  // Sample 2: one required file missing, one digest different, one unexpected extra file.
  const drifted=path.join(tmp,'drifted');
  write(drifted,'KINAN Browser.exe','fixture exe');
  write(drifted,'resources/app.asar','tampered asar bytes');
  write(drifted,'resources/extra-fixture.tmp','leftover');
  const result=compareContents(expected,drifted);
  assert.deepEqual(result.missing,['resources/snap/KINAN Snap.exe'],'the missing required file is named');
  assert.deepEqual(result.mismatched,['resources/app.asar'],'the different digest is named separately');
  assert.deepEqual(result.unexpected,['resources/extra-fixture.tmp'],'the unexpected file is named separately');
  const manifest=path.join(tmp,'expected.json');
  const check=(rows,tree,status)=>{
   fs.writeFileSync(manifest,JSON.stringify(rows));
   const run=require('node:child_process').spawnSync(process.execPath,[__filename,'--compare',manifest,tree],{encoding:'utf8'});
   assert.equal(run.status,status,run.stderr);
   if(status!==2)return JSON.parse(run.stdout);
   assert.match(run.stderr,/Invalid|Expected|Unsafe|Unsupported/);
  };
  assert.deepEqual(check(expected,exact,0),{missing:[],mismatched:[],unexpected:[]});
  assert.deepEqual(check(expected,drifted,1),result);
  for(const name of ['../outside','a/../../outside','/outside','C:/outside','..\\outside','//host/share','a:stream'])
   check([{...expected[0],path:name}],exact,2);
  check([],exact,2);
  check([...expected,expected[0]],exact,2);
  check([{...expected[0],sha256:'abc'}],exact,2);
  const link=path.join(exact,'escape');
  fs.symlinkSync(drifted,link,process.platform==='win32'?'junction':'dir');
  try{check(expected,exact,2)}finally{fs.unlinkSync(link)}
  console.log('PASS package contents matching: exact sample clean; drifted sample separates missing, mismatched and unexpected.');
 }finally{
  const real=fs.realpathSync(tmp),system=fs.realpathSync(os.tmpdir());
  if(path.dirname(real).toLowerCase()===system.toLowerCase()&&path.basename(real).startsWith('kinan-package-contents-'))fs.rmSync(real,{recursive:true,force:true});
 }
}
const args=process.argv.slice(2);
if(!args.length)fixtures();
else try{
 if(args.length!==3||args[0]!=='--compare'||!args[1]||!args[2])
  throw Error('Usage: node scripts/package-contents-qa.js --compare trusted.json extracted-root');
 const report=compareContents(readManifest(args[1]),path.resolve(args[2]));
 console.log(JSON.stringify(report,null,2));
 if(Object.values(report).some(list=>list.length))process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=2;
}
