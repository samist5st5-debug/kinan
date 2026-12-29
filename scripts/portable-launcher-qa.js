'use strict';
// The portable build runs from a deleted-on-exit %TEMP% folder: the jump list and relaunch command use the
// portable EXE itself, and the installed copy's pinned shortcuts are never repointed from a portable run.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {launcherPath,isPortable}=require('../electron/taskbar-shortcut.js');
assert.equal(launcherPath({},'C:\\Program Files\\KINAN Browser\\KINAN Browser.exe'),'C:\\Program Files\\KINAN Browser\\KINAN Browser.exe');
assert.equal(launcherPath({PORTABLE_EXECUTABLE_FILE:'D:\\Tools\\KINAN-Portable.exe'},'C:\\Temp\\2abc\\KINAN Browser.exe'),'D:\\Tools\\KINAN-Portable.exe');
assert.equal(isPortable({PORTABLE_EXECUTABLE_FILE:'D:\\x.exe'}),true);assert.equal(isPortable({}),false);
const src=fs.readFileSync(path.join(__dirname,'../electron/window-controller.js'),'utf8');
assert(/!app\.isPackaged\|\|isPortable\(\)\)return;[^\n]*\n\s*try\{const done=refreshPinnedShortcuts/.test(src),'pinned shortcuts are not refreshed from a portable run');
assert(src.includes("program:launcherPath(),iconDirectory:isPortable()?null:"),'jump list uses the launcher (and its icon when portable: resources are in a temporary folder)');
{const {jumpListTasks}=require('../electron/jump-list.js');assert(jumpListTasks({nativeText:k=>k,program:'D:\\Tools\\KINAN-Portable.exe',iconDirectory:null}).every(t=>t.program===t.iconPath),'no icon folder: the launcher is the icon')}
assert(src.includes('appDetails({execPath:launcherPath()'),'relaunch command uses the launcher');
console.log('PASS portable launcher: jump list and relaunch use the portable EXE; installed pins untouched.');
