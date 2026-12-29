'use strict';
// Static QA for the native setup and remover sources (Node only). The native pages themselves are
// compiled and driven on Windows (build-installer-ui.js, installer-page-runtime-qa.js); nothing here
// claims Windows behaviour.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const installerDir='windows/installer';
const sources=['windows/installer.nsh',...fs.readdirSync(path.join(root,installerDir))
 .filter(f=>/\.(nsh|nsi|cpp|h|def|cs|md)$/.test(f)).map(f=>installerDir+'/'+f)];
const between=(text,start,end='\n')=>{const a=text.indexOf(start);assert(a>=0,'missing: '+start);const b=text.indexOf(end,a+start.length);return text.slice(a,b<0?text.length:b)};

// 1. The "anonymous usage data" switch is gone: it did nothing and promised something KINAN never did.
// The only mentions left are the cleanup lines that erase what older setups wrote, and the Windows
// driver's checks that nothing is written any more.
{
 const word=/telemetry|UsageConsent|AnonymousUsageData|usage[ -]?data|بيانات استخدام/i;
 const allowed={
  'windows/installer.nsh':/^\s*(DeleteRegValue SHELL_CONTEXT "\$\{INSTALL_REGISTRY_KEY\}" KinanUsageConsent|DeleteINIStr "\$INSTDIR\\kinan-install\.ini" "KINAN" "AnonymousUsageData")\s*$/,
  'windows/installer/qa-driver.cs':/Require\(!ini\.Contains\("AnonymousUsageData"\)|Require\(Registry\.GetValue\([^;]*"KinanUsageConsent",null\)==null/
 };
 for(const file of sources)read(file).split('\n').forEach((line,i)=>{
  if(!word.test(line))return;
  assert(allowed[file]&&allowed[file].test(line),file+':'+(i+1)+' still mentions the removed usage-data option: '+line.trim());
 });
 const nsh=read('windows/installer.nsh'),pages=read(installerDir+'/pages.nsh'),cpp=read(installerDir+'/setup-ui.cpp'),text=read(installerDir+'/setup-text.h');
 assert(!/Var KTelemetry|\$KTelemetry/.test(pages+nsh),'no KTelemetry variable, read, check or UAC sync');
 assert(!/GetDlgItem \$0 \$KPage 2013/.test(pages)&&!/\b2013\b/.test(cpp),'control 2013 is gone from the page and the drawing library');
 // Text tables: same length in both languages, matching the enum.
 const table=name=>{const m=text.match(new RegExp('static const wchar_t\\* '+name+'\\[\\] = \\{\\n([\\s\\S]*?)\\n\\};'));assert(m,name);return m[1].split('\n').filter(l=>l.trim().startsWith('L"'))};
 const ar=table('arText'),en=table('enText');
 const keys=text.match(/enum TextKey \{([\s\S]*?)\};/)[1].split(',').map(s=>s.trim()).filter(Boolean);
 assert.equal(ar.length,en.length,'Arabic and English tables have the same length');
 assert.equal(keys.length,ar.length,'TextKey enum matches the tables ('+keys.length+' keys, '+ar.length+' strings)');
 assert(!keys.includes('TXT_telemetry'));
 const at=k=>keys.indexOf(k);
 for(const [k,arValue,enValue] of [['TXT_makeDefault','المتصفح الافتراضي','Default browser'],['TXT_install','تثبيت','Install'],['TXT_finish','إنهاء','Finish'],['TXT_u4','إنهاء التحديث','Finishing up']])
  {assert(ar[at(k)].startsWith('L"'+arValue+'"'),k+' Arabic index');assert(en[at(k)].startsWith('L"'+enValue+'"'),k+' English index')}
 // Ready page: three options, rebalanced: two side by side, the default-browser card across the full width.
 const ready=between(cpp,'if(screen==1){','}else if(');
 const checks=[...ready.matchAll(/check\(page,(\d+),(TXT_\w+),([^)]*)\)/g)];
 assert.deepEqual(checks.map(m=>m[1]),['2010','2011','2012'],'ready page has exactly the three real options');
 assert(/check\(page,2012,TXT_makeDefault,bodyX,\d+,bodyW,52\)/.test(ready),'default browser spans the full body width (no hole where the fourth card was)');
 // Install writes no consent, and removes what older versions wrote, also on upgrade.
 const install=between(nsh,'!macro customInstall','!macroend');
 assert(/DeleteRegValue SHELL_CONTEXT "\$\{INSTALL_REGISTRY_KEY\}" KinanUsageConsent/.test(install),'an upgrade removes the old registry value');
 assert(/DeleteINIStr "\$INSTDIR\\kinan-install\.ini" "KINAN" "AnonymousUsageData"/.test(install),'an upgrade removes the old ini key');
 assert(!/WriteRegDWORD[^\n]*KinanUsageConsent|WriteINIStr[^\n]*AnonymousUsageData/.test(nsh),'nothing writes a consent value');
 const cleanup=between(nsh,'!macro kinanUninstallCleanup','!macroend');
 assert(/DeleteRegValue SHELL_CONTEXT "\$\{INSTALL_REGISTRY_KEY\}" KinanUsageConsent/.test(cleanup),'uninstall removes the old registry value');
 // The app keeps no copy of it either.
 const prefs=read('electron/installation-preferences.js');
 assert(!/anonymousUsageData|AnonymousUsageData/.test(prefs.replace(/^\s*\/\/.*$/mg,'').replace(/'anonymousUsageData'/g,'')),'the app reads no usage-data choice');
 console.log('PASS installer: no usage-data option, text, variable, registry or ini value; old values removed on install and uninstall; options rebalanced.');
}

// 2. The remover uses setup's own native pages (kinan-setup-ui.dll): confirm, the real NSIS progress, done.
// Silent removal (/S: every update, setup's previous-version removal, scripted uninstall) stays exactly the
// builder's remover, with no page, no extra DLL work and no data removal.
{
 const nsi=read(installerDir+'/installer.nsi'),nsh=read('windows/installer.nsh'),cpp=read(installerDir+'/setup-ui.cpp'),text=read(installerDir+'/setup-text.h');
 assert(fs.existsSync(path.join(root,installerDir,'unpages.nsh')),'windows/installer/unpages.nsh holds the remover pages');
 const un=read(installerDir+'/unpages.nsh');
 assert(!/MUI_UNPAGE_WELCOME|MUI_UNPAGE_FINISH/.test(nsi+un),'no stock MUI welcome/finish remover pages');
 assert(/!ifndef BUILD_UNINSTALLER\n[^\n]*\n[^\n]*\n\s*!include "\$\{PROJECT_DIR\}\\windows\\installer\\unpages\.nsh"\n!endif/.test(nsi),'remover pages are compiled into setup, which writes the remover (WriteUninstaller)');
 assert(nsi.indexOf('unpages.nsh')<nsi.indexOf('!insertmacro addLangs'),'pages are declared before the languages');
 assert(nsi.includes('!include "uninstaller.nsh"'),'the builder remover (un.onInit, the section, /S handling) is still the one used');
 const pageOrder=['!define MUI_CUSTOMFUNCTION_UNGUIINIT un.KUnGuiInit','!define MUI_CUSTOMFUNCTION_UNABORT un.KUnUserAbort','UninstPage custom un.KUnConfirm un.KUnConfirmLeave',
  '!define MUI_PAGE_CUSTOMFUNCTION_PRE un.KUnProgressPre','!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.KUnProgressShow','!insertmacro MUI_UNPAGE_INSTFILES','UninstPage custom un.KUnDone un.KUnDoneLeave'];
 let at=-1;for(const step of pageOrder){const i=un.indexOf(step,at+1);assert(i>at,'remover page declaration in order: '+step);at=i}
 const fn=name=>between(un,'Function '+name+'\n','FunctionEnd');
 for(const name of ['un.KUnInit','un.KUnGuiInit','un.KRender','un.KUnConfirm','un.KUnConfirmLeave','un.KUnProgressPre','un.KUnProgressShow','un.KUnDone','un.KUnDoneLeave','un.KUnUserAbort','un.onUninstSuccess'])fn(name);
 assert(!/Function un\.onInit\b|Function un\.onGUIInit\b|Function un\.onUserAbort\b/.test(un+nsh+nsi),'the builder and MUI own un.onInit / un.onGUIInit / un.onUserAbort; KINAN only extends them');
 assert(/!macro customUnInit\n\s*Call un\.KUnInit\n!macroend/.test(un),'the builder un.onInit calls KINAN\'s init through customUnInit');
 // Silent: init returns before extracting anything; the pages skip; the section adds nothing.
 const init=fn('un.KUnInit');
 assert(/StrCpy \$KUnData 0[\s\S]*?\$\{If\} \$\{Silent\}\n\s*Return\n\s*\$\{EndIf\}/.test(init),'silent removal returns from init with data removal off');
 assert(init.indexOf('Return')<init.indexOf('InitPluginsDir')&&init.indexOf('Return')<init.indexOf('File /oname'),'silent removal extracts nothing extra');
 assert(init.includes('File /oname=$PLUGINSDIR\\kinan-setup-ui.dll "${PROJECT_DIR}\\build\\installer\\kinan-setup-ui.dll"'),'the drawing library goes to $PLUGINSDIR like setup');
 for(const w of [300,400,500,600])assert(init.includes('File /oname=$PLUGINSDIR\\kfonts\\KINANSetup-'+w+'.ttf'),'font '+w);
 assert(/GetUserDefaultUILanguage[\s\S]*StrCpy \$LANGUAGE 1025[\s\S]*\/LANGUAGE=[\s\S]*\/KTHEME=/.test(init),'Arabic follows the Windows language, with the QA switches');
 for(const name of ['un.KUnConfirm','un.KUnDone'])assert(/^Function [^\n]+\n\s*\$\{If\} \$\{Silent\}\n\s*\$\{OrIf\} \$\{isUpdated\}\n\s*Abort/.test(fn(name)),name+' never shows on silent or update removal');
 assert(/SetAutoClose true[\s\S]*KNative Init '\(p \$HWNDPARENT,w "\$PLUGINSDIR\\kfonts"\) i\.r0'[\s\S]*KNative Theme/.test(fn('un.KUnGuiInit')),'remover window drawn like setup');
 assert(/\$\{If\} \$KPageNumber == 5\n\s*Abort/.test(fn('un.KUnUserAbort')),'no cancel while files are being removed');
 assert(/StrCpy \$KPageNumber 4[\s\S]*GetDlgItem \$0 \$KPage 2016\n\s*SendMessage \$0 \$\{BM_SETCHECK\} \$KUnData 0/.test(fn('un.KUnConfirm')),'confirm page: data switch starts from $KUnData (off)');
 assert(/GetDlgItem \$0 \$KPage 2016\n\s*SendMessage \$0 \$\{BM_GETCHECK\} 0 0 \$KUnData/.test(fn('un.KUnConfirmLeave')),'the choice is read when Uninstall is pressed');
 assert(fn('un.KRender').includes("KNative Render '(p $KPage,p $HWNDPARENT,i $LANGUAGE,i $KPageNumber,i 0,w \"$INSTDIR\")'"));
 assert(/FindWindow \$KNativeProgress "msctls_progress32" "" \$KPage\n\s*!insertmacro KNative Progress/.test(fn('un.KUnProgressShow')),'progress follows the real NSIS bar');
 assert(/\$\{IfNot\} \$\{Silent\}\n\s*!insertmacro KNative Phase '\(i 5\)'/.test(fn('un.onUninstSuccess')));
 assert(/^UninstallCaption "\$\(KUnCaption\)"$/m.test(un)&&/LangString KUnCaption 1033 "/.test(un)&&/LangString KUnCaption 1025 "/.test(un),'remover message boxes carry the remover title');
 // customUnInstall: every native call is inside ${IfNot} ${Silent}; data removal only on an explicit choice.
 const remove=between(nsh,'!macro customUnInstall','!macroend');
 assert(remove.indexOf('!insertmacro kinanUninstallCleanup')<remove.indexOf("Phase '(i 2)'"),'cleanup (VPN, legacy reminder entry, choices) runs first, unchanged');
 const lines=remove.split('\n');let depth=0;
 for(const line of lines){
  if(/\$\{IfNot\} \$\{Silent\}/.test(line))depth++;else if(/^\s*\$\{EndIf\}/.test(line)&&depth)depth--;
  if(/KNative/.test(line))assert(depth>0,'native call outside ${IfNot} ${Silent}: '+line.trim());
 }
 assert(/!ifdef KINAN_REMOVER_PAGES/.test(remove),'remover-page code is compiled only with the remover pages');
 const data=between(nsh,'!macro kinanRemoveUserData','!macroend');
 assert(/\$\{If\} \$KUnData == 1\n\s*\$\{AndIfNot\} \$\{isUpdated\}\n\s*\$\{AndIfNot\} \$\{Silent\}/.test(data),'data removed only when chosen, never on update or silent removal');
 // Offer only what the builder's own --delete-app-data removes: the same three folders.
 const template=fs.readFileSync(require.resolve('app-builder-lib/templates/nsis/uninstaller.nsh'),'utf8').replace(/\r\n/g,'\n');
 for(const dir of ['"$APPDATA\\${APP_FILENAME}"','"$APPDATA\\${APP_PRODUCT_FILENAME}"','"$APPDATA\\${APP_PACKAGE_NAME}"']){
  assert(template.includes('RMDir /r '+dir),'builder removes '+dir);assert(data.includes('RMDir /r '+dir),'KINAN removes '+dir);
 }
 assert(/SetShellVarContext current[\s\S]*SetShellVarContext all/.test(data),'per-user data even for an all-users install, as the builder does');
 // Native screens 4-6.
 for(const key of ['TXT_unWindow','TXT_unTitle','TXT_unSub','TXT_unDeleteData','TXT_unDataNote','TXT_uninstall','TXT_removing','TXT_r1','TXT_r2','TXT_r3','TXT_r4','TXT_unDoneTitle','TXT_unDoneSub'])
  assert(new RegExp('\\b'+key+'\\b').test(text),key);
 for(const s of ['إزالة KINAN Browser','حذف بياناتي أيضاً (السجل والإعدادات)','L"إزالة"','إيقاف KINAN Browser','إزالة الملفات','إزالة الاختصارات','اكتملت الإزالة','Uninstall KINAN Browser','Uninstall complete'])assert(text.includes(s),'text: '+s);
 const confirm=between(cpp,'}else if(screen==4){','}else if(');
 assert(/check\(page,2016,TXT_unDeleteData,bodyX,\d+,bodyW,52\)/.test(confirm),'data switch is a full-width option card');
 assert(/button\(page,2001,TXT_uninstall,/.test(confirm)&&/button\(page,2002,TXT_cancel,/.test(confirm),'Uninstall / Cancel');
 assert(/control\(page,L"STATIC",2015,/.test(confirm)&&!/2003/.test(confirm),'the folder is shown, not changeable');
 assert(/static bool isProgress\(\)\{return screenId==2\|\|screenId==5;\}/.test(cpp)&&/static bool isDone\(\)\{return screenId==3\|\|screenId==6;\}/.test(cpp),'remover progress/done reuse the setup drawing');
 assert(/removing\(\)\?texts\[TXT_r1\+i\]/.test(cpp)&&/texts\[removing\(\)\?TXT_unWindow:TXT_window\]/.test(cpp),'remover steps and title');
 assert(/if\(screen==3\)\{/.test(cpp),'only setup\'s done page offers to launch KINAN');
 // The stock remover sidebar is gone with the stock pages.
 const pkg=require('../package.json');
 assert(!('uninstallerSidebar' in pkg.build.nsis)&&!fs.existsSync(path.join(root,installerDir,'nsis','uninstallerSidebar.bmp')),'no stock sidebar bitmap');
 console.log('PASS remover: native confirm/progress/done pages in the setup design, data removal only when chosen, silent and update removal unchanged.');
}

// 3. One unit per coordinate. Layout numbers are 96-dpi units that control()/drawText() scale with px();
// text widths from measure() are device pixels and are converted back with lg() before they join a layout
// number. Mixing them pushed buttons and the Arabic wordmark off place above 100% display scale.
{
 const cpp=read(installerDir+'/setup-ui.cpp');
 assert(/static int lg\(int device\)\{return \(int\)std::floor\(device\*96\.0\/dpi\+0\.5\);\}/.test(cpp),'lg(): device pixels back to layout units');
 assert(!/px\(720\)-/.test(cpp),'no device width inside a layout coordinate');
 cpp.split('\n').forEach((line,i)=>{
  for(const call of line.match(/drawText\(dc,[^;]*?\);/g)||[]){
   const args=call.slice(0,-2).split(',');
   assert(!/px\(/.test(args.slice(4,8).join(',')),'drawText takes layout units (line '+(i+1)+'): '+call);
  }
  if(/=\s*(std::max\(\d+,)?measure\(/.test(line)&&/(changeWidth|secW|linkW|launchW)\s*=/.test(line))assert(/lg\(measure\(/.test(line),'measured width converted to layout units (line '+(i+1)+')');
 });
 assert(/int kw=lg\(measure\(dc,brandFont,L"KINAN",4\.5\)\);/.test(cpp)&&/int sep=wx\+kw\+14;/.test(cpp),'wordmark separator in layout units');
 assert(/int nw=lg\(measure\(dc,pctFont,number\)\),uw=lg\(measure\(dc,pctUnitFont,L"%"\)\);/.test(cpp),'percentage centred in layout units');
 console.log('PASS native layout: one coordinate unit (layout units, measured text converted with lg()).');
}
