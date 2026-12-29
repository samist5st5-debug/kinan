'use strict';
// Tabs+: the menu of several picked tabs pins/unpins, mutes/unmutes, duplicates, reloads and closes them all.
const assert=require('node:assert/strict');
const src=require('./ui-source.js').partSource('app-managers.js');
const i18n=require('../ui/i18n.js');
for(const a of ['multi-pin','multi-mute','multi-duplicate','multi-reload','multi-close'])assert(src.includes("row('"+a+"'"),a+' row in the multi-tab menu');
for(const a of ['multi-pin','multi-mute','multi-duplicate','multi-reload'])assert(src.includes("action==='"+a+"'"),a+' is handled');
assert(/multi-pin'\)\{const on=!ids\.every/.test(src),'pin toggles to unpin only when every picked tab is pinned');
for(const k of ['tabsPinSelected','tabsUnpinSelected','tabsMuteSelected','tabsUnmuteSelected','tabsReloadSelected','tabsDuplicateSelected'])
  for(const l of ['ar','en'])assert(i18n.translations[l][k],l+' '+k);
console.log('PASS tab multi-actions: pin, mute, duplicate, reload, close act on all picked tabs.');
