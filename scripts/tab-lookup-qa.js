'use strict';
const assert=require('node:assert/strict');
const {findExistingTab}=require('./fixtures/legacy-tab-lookup.js');
const win=destroyed=>({isDestroyed:()=>destroyed});
const a={private:false,win:win(false),tabs:[{id:1,url:'kinan://home'},{id:2,url:'https://web.whatsapp.com/',pinned:true},{id:3,url:'https://chatgpt.com/c/abc'}]};
const b={private:false,win:win(false),tabs:[{id:4,url:'https://chatgpt.com/'},{id:5,url:'https://tamm.sa/x'}]};
const hidden={private:true,win:win(false),tabs:[{id:6,url:'https://example.com/'}]};
const gone={private:false,win:win(true),tabs:[{id:7,url:'https://example.com/'}]};
const profiles=new Map([[1,a],[2,b],[3,hidden],[4,gone]]);
assert.equal(findExistingTab(profiles,'https://web.whatsapp.com/',false,a).tab.id,2,'pinned tab is reused');
assert.equal(findExistingTab(profiles,'https://web.whatsapp.com/chat?x=1',false,a).tab.id,2,'same site, different page, reuses the tab');
assert.equal(findExistingTab(profiles,'https://chatgpt.com/',false,a).p,b,'an exact path in another window beats a different page of the same site');
assert.equal(findExistingTab(profiles,'https://chatgpt.com/c/other',false,b).tab.id,4,'the current window is searched first');
assert.equal(findExistingTab(profiles,'https://tamm.sa/y',false,a).tab.id,5,'other windows are searched');
assert.equal(findExistingTab(profiles,'https://example.com/',false,a),null,'private and closed windows are never reused');
assert.equal(findExistingTab(profiles,'https://example.com/',true,hidden).tab.id,6,'a private window reuses its own tabs');
assert.equal(findExistingTab(profiles,'https://new.example.org/',false,a),null,'unknown site opens a new tab');
assert.equal(findExistingTab(profiles,'kinan://home',false,a),null,'internal pages are not matched');
assert.equal(findExistingTab(profiles,'not a url',false,a),null);
// A tab signed in as an account is never taken for a linked task: it opens in the main account.
{const acct=new Map([[9,{private:false,win:{isDestroyed:()=>false},tabs:[{id:1,url:'https://acct.example/page',accountId:'0123456789ab'}]}]]);
 assert.equal(findExistingTab(acct,'https://acct.example/page',false,acct.get(9)),null,'an account tab is skipped');
 acct.get(9).tabs.push({id:2,url:'https://acct.example/page',accountId:null});
 assert.equal(findExistingTab(acct,'https://acct.example/page',false,acct.get(9)).tab.id,2,'the main-account tab is still found')}
console.log('OK linked-site lookup: pinned/unpinned tabs, other windows, exact path first, private isolation, account tabs skipped.');
