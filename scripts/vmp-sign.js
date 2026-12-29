'use strict';
// electron-builder afterSign hook: Widevine VMP signing through castlabs EVS (free, needs an EVS account).
// castlabs' Electron ships with a development VMP signature only, which production licence servers
// (Netflix, Prime Video...) refuse. On Windows the VMP signature must follow any Authenticode signing,
// so it runs here, on win-unpacked, before NSIS and the portable app are packed from it.
// On this PC every build (dist, dist:dir, BUILD.bat) must be signed, so a missing or expired EVS login fails the build.
// CI (CI=true) logs in with EVS_ACCOUNT_NAME / EVS_PASSWD first and only warns without them, unless EVS_REQUIRED=1.
// The upload is retried: a dropped connection (0.9.86) must not ship a development-signed build.
const {execFileSync}=require('node:child_process');
// Which Python has castlabs-evs: EVS_PYTHON when set, else on Windows the py launcher's newest Python 3 first
// (pip's default target), then python on PATH, which on some machines is an older or 32-bit install without it.
function pythons(env=process.env,platform=process.platform){
  if(env.EVS_PYTHON)return [[env.EVS_PYTHON,[]]];
  return platform==='win32'?[['py',['-3']],['python',[]]]:[['python3',[]],['python',[]]];
}
const required=(env=process.env)=>['1','true'].includes(String(env.EVS_REQUIRED||'').toLowerCase())||!env.CI;

function vmpSign(context,{run=execFileSync,env=process.env,log=console,platform=process.platform}={}){
  if(context.electronPlatformName!=='win32'&&context.electronPlatformName!=='darwin')return 'skipped';
  const skip=reason=>{
    if(required(env))throw Error('[VMP] '+reason+'. Log in with: py -3 -m castlabs_evs.account reauth');
    log.warn('[VMP] '+reason+'; skipping. This build keeps the development signature, so Netflix and similar services refuse protected video.');
    return 'skipped';
  };
  const candidates=pythons(env,platform);
  const found=candidates.find(([cmd,pre])=>{try{run(cmd,[...pre,'-m','castlabs_evs.vmp','--version'],{stdio:'ignore'});return true}catch{return false}});
  if(!found)return skip('castlabs-evs not found ('+candidates.map(([cmd,pre])=>[cmd,...pre].join(' ')).join(', ')+' -m castlabs_evs.vmp)');
  const [PYTHON,PRE]=found;
  log.log('[VMP] Signing '+context.appOutDir+' for streaming');
  // -n: never prompt; fail instead when the EVS login has expired.
  const attempt=args=>{for(let i=1;;i++){try{return run(PYTHON,[...PRE,'-m','castlabs_evs.vmp','-n',...args],{stdio:'inherit'})}catch(error){if(i>=3)throw error;log.warn('[VMP] attempt '+i+' failed, retrying: '+error.message)}}};
  try{
    attempt(['sign-pkg','--streaming',context.appOutDir]);
    attempt(['verify-pkg',context.appOutDir]);
  }catch(error){return skip('VMP signing failed ('+error.message+')')}
  return 'signed';
}
exports.default=async context=>{vmpSign(context)};
exports.vmpSign=vmpSign;
exports.pythons=pythons;
