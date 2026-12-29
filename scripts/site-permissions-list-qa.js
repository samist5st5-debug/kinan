'use strict';
// All sites with saved permissions: listing only valid entries, resetting one site, wiring.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),kx=read('ui/kinan-experience.js');
for(const name of ['site-permissions-list','site-permissions-reset']){assert(main.includes("handle('"+name+"'"));assert(preload.includes("'"+name+"'"))}
assert(main.includes("Object.entries(entry).filter(([k,v])=>(SITE_PERMISSION_KINDS.includes(k)||/^external:[a-z][a-z0-9+.-]{0,63}$/.test(k))&&['allow','block'].includes(v))"),'only known permissions (and "always open <app>", external:<scheme>) are listed');
assert(require('../electron/channel-policy.js').POLICY['site-permissions-reset'].private==='deny'&&main.includes("if(typeof origin!=='string'||!store.sitePermissions||!Object.hasOwn(store.sitePermissions,origin))return false;"),'reset only existing entries, never in private windows');
assert(kx.includes("group('sitePermissionsAll'")&&kx.includes('void loadSitePermissionsAll()'));
console.log('OK saved site permissions: full list, reset per site, private windows excluded.');
