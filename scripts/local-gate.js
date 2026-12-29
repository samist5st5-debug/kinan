'use strict';
// The local gate: what .github/workflows/source-validation.yml and windows-build.yml verify, run on the owner's
// Windows PC (LOCAL_GATE.cmd) while GitHub Actions cannot run. It never packages, installs, publishes, pushes or
// reads the update signing key; Electron checks use temporary profiles. Every step runs even after a failure.
// Exit code: 0 all passed, 1 something failed, 2 nothing failed but a local step could not run.
//   node scripts/local-gate.js [--dry-run]
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const root=path.join(__dirname,'..'),OUTPUT='build/local-gate',MINUTE=60000;

const node=(...args)=>({file:'{node}',args});
const electron=(...args)=>({file:'{electron}',args:['--no-sandbox',...args]});
const script=name=>'scripts/'+name;
const step=(id,title,commands,extra={})=>({id,title,commands:[].concat(commands),minutes:5,...extra});

function plan(){
 const steps=[
  step('lockfile','قفل الاعتماديات: تثبيت مطابق في مجلد مؤقت (لا يمس node_modules)',{file:'{npm}',args:['ci','--ignore-scripts','--no-audit','--no-fund'],cwd:'{lockdir}'},{minutes:10}),
  step('electron-install','تثبيت نسخة Electron المثبتة',node('node_modules/electron/install.js'),{minutes:10}),
  step('check','الفحص الشامل (ESLint ثم فحص المصدر)',[{file:'{npm}',args:['run','lint','--','--quiet']},node(script('qa.js'))],{minutes:20}),
  step('deps','تدقيق الاعتماديات والمحرك (check:deps، يحتاج الإنترنت)',node(script('dependency-audit.js'))),
  step('defender','فحص Defender لأرشيف المصدر (آخر التزام)',{file:'powershell.exe',args:['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script('defender-source-scan.ps1')],env:{RUNNER_TEMP:'{temp}'}},
   {windows:true,minutes:10,expect:'DEFENDER_RESULT=NO_DETECTION',unavailable:'DEFENDER_RESULT=UNAVAILABLE'}),
  step('service-fetch','اتصال الخدمات وعزل الكوكيز',electron(script('service-fetch-runtime.js'))),
  step('core-services','المانع وإضافة الفيديو والتنزيلات',electron(script('core-services-runtime.js'))),
  step('page-windows','نوافذ التقارير ونماذج POST والتنزيلات',electron(script('page-windows-runtime.js'))),
  step('locale-mirror','الإنجليزية مرآة العربية',electron(script('locale-mirror-runtime.js'))),
  step('regression','رحلات المتصفح (check:ui)',{...electron(script('browser-regression-runtime.js')),env:{KINAN_QA_SCREENSHOTS:'{output}/regression'}},{minutes:12}),
  step('reliability','الموثوقية: التنزيل والسجل والتركيز والفيديو',node(script('verify-reliability.js')),{minutes:22}),
  step('clubs','أنديتي: المسابقات والمباشر والترتيب',electron(script('my-clubs-runtime.js'))),
  step('sidebar','اللوحة الجانبية',electron(script('sidebar-runtime.js'))),
  step('shell-lifecycle','دورة اللوحات وزر VPN (بديل تجريبي)',electron(script('shell-lifecycle-runtime.js'))),
  step('autofill-hidden','الملء التلقائي لا يملأ الحقول المخفية',electron('--user-data-dir={temp}/autofill-profile',script('autofill-hidden-runtime.js'))),
  step('private-session','الجلسة الخاصة وعزل البيانات',electron(script('private-session-runtime.js')),{windows:true,expect:"PASS close, reopen, history isolation"}),
  step('private-navigation','التنقل في النوافذ الخاصة',electron(script('private-navigation-runtime.js')),{windows:true,expect:"PASS private native address"}),
  step('private-capture','التقاط الشاشة في التصفح الخاص',electron(script('private-capture-runtime.js')),{windows:true,expect:"PASS private screenshot toolbar"}),
  step('private-downloads','التنزيلات في التصفح الخاص',electron(script('private-downloads-runtime.js')),{windows:true,expect:"PASS private downloads"}),
  step('private-page-tools','أدوات الصفحات في التصفح الخاص',electron(script('private-page-tools-runtime.js')),{windows:true,expect:"PASS Windows private tools"}),
  step('private-addons','الإضافات الداخلية في التصفح الخاص',electron(script('private-addons-runtime.js')),{windows:true,expect:"PASS add-ons, panels"}),
  step('pdf-viewer-print-colour','معاينة طباعة PDF بالألوان والأبيض والأسود',electron(script('pdf-viewer-print-colour-runtime.js')),{windows:true,expect:"PASS web page print color unchanged"}),
  step('features','الدوري والأيقونات',electron(script('features-runtime.js'))),
  step('hark','لوحة هارك',electron(script('hark-runtime.js'))),
  step('app-icons','أيقونات البرامج والاختصارات في ويندوز',electron('--user-data-dir={temp}/icons-profile',script('windows-app-icons-smoke.js')),{windows:true}),
  step('ui-smoke','واجهة ويندوز الفعلية والاختصارات',{...electron(script('electron-runtime-smoke.js')),env:{KINAN_QA_CAPTURE_DIR:'{output}/visual-qa'}},{minutes:12}),
  step('update-check','فحص التحديث عبر شبكة Electron (خادم محلي ومفاتيح مؤقتة)',electron(script('update-feed-runtime.js'))),
  step('verifier-syntax','صياغة سكربت فحص ملفات EXE ووجود ملفات التشغيل',[node('--check',script('verify-windows-build.js')),node('-e',"for(const f of ['BUILD_EXE.cmd','PREVIEW.cmd'])require('fs').accessSync(f)")]),
  step('installer-ui','ترجمة واجهة المثبت وسكربت NSIS دون تشغيله',[node(script('build-installer-ui.js')),node(script('installer-page-runtime-qa.js'),'--compile-only')],{windows:true,minutes:15}),
  step('vpn-tunnel','نفق VPN على الجهاز نفسه (يحتاج wireproxy من بناء سابق)',node(script('browser-tunnel-e2e.js'),'build/vpn/wireproxy.exe'),{windows:true,expect:'PASS',unavailable:'SKIP browser tunnel e2e'}),
 ];
 const notRun=[
  {title:'بناء المثبت والنسخة المحمولة (npm run dist)',why:'ممنوع في البوابة'},
  {title:'التثبيت والتحديث والإزالة (installer-runtime-qa.js)',why:'يثبت البرنامج؛ مخصص لجهاز CI معزول'},
  {title:'صفحات المثبت الحية (installer-page-runtime-qa.js دون ‎--compile-only)',why:'يشغل مثبتا على الجهاز'},
  {title:'فحص Defender وبصمات ملفي EXE (verify-windows-build.js)',why:'يحتاج ملفي EXE؛ يشغله BUILD_EXE.cmd'},
  {title:'أرشيف المصدر وبصمته ورفع صور الفشل',why:'خاص بـ GitHub Actions'},
  {title:'تكرار الفحوص على Linux',why:'تشغل السكربتات نفسها هنا على ويندوز'},
  {title:'النشر والتوقيع (release.yml)',why:'البوابة لا تنشر ولا تقرأ مفتاح التوقيع'},
 ];
 return{steps,notRun};
}

// No secret, and nothing that makes a script believe it is on CI, reaches a step.
function childEnv(source=process.env){
 const env={};
 for(const [key,value] of Object.entries(source))
  if(!/^(KINAN_UPDATE_|KINAN_RELEASE_|EVS_|GH_TOKEN$|GITHUB_|ELECTRON_RUN_AS_NODE$|CI$)/i.test(key))env[key]=value;
 return env;
}

function runSteps(steps,{exec,platform=process.platform,report=()=>{}}){
 return steps.map(item=>{
  const done=(status,note='')=>{const result={id:item.id,title:item.title,status,note};report(result);return result};
  if(item.windows&&platform!=='win32')return done('notrun','يعمل على ويندوز فقط');
  report({id:item.id,status:'start'});
  let output='';
  for(const command of item.commands){
   const r=exec(command,item);output+=r.output||'';
   if(r.error||r.status!==0)return done('fail',r.error?String(r.error):'رمز الخروج '+r.status);
  }
  if(item.unavailable&&output.includes(item.unavailable))return done('notrun','غير متاح على هذا الجهاز، وهذا ليس نجاحا');
  if(item.expect&&!output.includes(item.expect))return done('fail','انتهى دون علامة النجاح '+item.expect);
  return done('pass');
 });
}

const exitCode=results=>results.some(r=>r.status==='fail')?1:results.some(r=>r.status==='notrun')?2:0;

function summary(results,notRun,{commit='',dirty=false,date=''}={}){
 const of=status=>results.filter(r=>r.status===status),code=exitCode(results);
 const list=(title,items,line)=>items.length?['',title+' ('+items.length+'):',...items.map(line)]:[];
 return[
  'بوابة كنان المحلية '+date,
  'الالتزام: '+(commit||'غير معروف')+(dirty?' مع تعديلات غير ملتزمة (فحص Defender يشمل آخر التزام فقط)':''),
  'النتيجة: '+(code===0?'نجح كل ما شغلته البوابة':code===1?'فشل':'لم تكتمل: لا فشل، لكن بعض الخطوات لم تعمل'),
  ...list('فشل',of('fail'),r=>'- '+r.title+' | '+r.note+' | logs/'+r.id+'.log'),
  ...list('لم يُشغَّل',of('notrun'),r=>'- '+r.title+' | '+r.note),
  ...list('نجح',of('pass'),r=>'- '+r.title),
  ...list('لم يُشغَّل لأنه خاص بـ CI ولا تغطيه البوابة',notRun,r=>'- '+r.title+' | '+r.why),
  ''].join('\r\n');
}

function main(){
 if(process.argv.includes('--dry-run')){console.log(JSON.stringify(plan(),null,1));return 0}
 const {steps,notRun}=plan(),output=path.join(root,OUTPUT),logs=path.join(output,'logs');
 fs.rmSync(output,{recursive:true,force:true});fs.mkdirSync(logs,{recursive:true});
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-local-gate-')),lockdir=path.join(temp,'lock');
 fs.mkdirSync(lockdir);for(const file of ['package.json','package-lock.json'])if(fs.existsSync(path.join(root,file)))fs.copyFileSync(path.join(root,file),path.join(lockdir,file));
 const fill=text=>text.replace('{temp}',temp).replace('{lockdir}',lockdir).replace('{output}',output);
 const exec=(command,item)=>{
  let file=command.file,args=command.args.map(fill);
  try{
   if(file==='{node}')file=process.execPath;
   else if(file==='{electron}')file=require('electron'); // read after the electron-install step
   else if(file==='{npm}'){
    if(process.platform==='win32'){file=process.env.ComSpec||'cmd.exe';args=['/d','/s','/c',['npm',...args].join(' ')]}else file='npm';
   }
  }catch(error){return{status:null,error:error.message,output:''}}
  const env=childEnv();for(const [key,value] of Object.entries(command.env||{}))env[key]=fill(value);
  const r=spawnSync(file,args,{cwd:command.cwd?fill(command.cwd):root,env,encoding:'utf8',timeout:item.minutes*MINUTE,maxBuffer:64*1024*1024,shell:false});
  const text=(r.stdout||'')+(r.stderr||'');
  fs.appendFileSync(path.join(logs,item.id+'.log'),'> '+[command.file,...command.args].join(' ')+'\n'+text+(r.error?'\n'+r.error.message:'')+'\n');
  return{status:r.status,error:r.error?.message,output:text};
 };
 const results=runSteps(steps,{exec,report:r=>console.log(r.status==='start'?'RUN    '+r.id:({pass:'PASS   ',fail:'FAIL   ',notrun:'NOTRUN '})[r.status]+r.id)});
 const git=(...args)=>{const r=spawnSync('git',args,{cwd:root,encoding:'utf8'});return r.status===0?r.stdout.trim():''};
 const file=path.join(output,'SUMMARY.ar.txt');
 // With a BOM so Notepad reads the Arabic as UTF-8.
 fs.writeFileSync(file,'﻿'+summary(results,notRun,{commit:git('rev-parse','--short','HEAD'),dirty:!!git('status','--porcelain'),date:new Date().toISOString().slice(0,16).replace('T',' ')+' UTC'}));
 try{fs.rmSync(temp,{recursive:true,force:true})}catch{}
 const code=exitCode(results);
 console.log('\n'+(code===0?'GATE PASSED':code===1?'GATE FAILED':'GATE INCOMPLETE')+'. Summary: '+file);
 return code;
}

module.exports={OUTPUT,plan,childEnv,runSteps,exitCode,summary};
if(require.main===module)process.exitCode=main();
