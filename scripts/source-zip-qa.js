'use strict';
// BUILD_EXE runs `npm run check` in a source ZIP from GitHub, which has no .git (owner 2026-12-08): a check that
// asks git for the file list must fall back to walking the tree. GIT_DIR pointing at a missing folder makes every
// git command fail as it does there. Node only.
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const env={...process.env,GIT_DIR:path.join(os.tmpdir(),'kinan-no-git-'+process.pid)};
for(const script of ['video-subtitles-qa.js']){
 const r=spawnSync(process.execPath,[path.join(__dirname,script)],{env,encoding:'utf8'});
 assert.equal(r.status,0,script+' passes without git:\n'+((r.stdout||'')+(r.stderr||'')).split('\n').filter(l=>/fatal|Error|FAIL/.test(l)).slice(0,5).join('\n'));
}
console.log('PASS source ZIP: the checks that list files pass without a git repository.');
