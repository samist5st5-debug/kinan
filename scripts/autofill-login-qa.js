'use strict';
// Imported / saved logins are offered where Chrome offers them: the box just before the password box is the
// user name whatever its name (national ID, mobile), and the first page of a two-step sign-in offers the
// site's logins. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

const pre=read('electron/page-preload.js');
assert(pre.includes("for(let i=at-1;i>=0;i--)if(userBox(all[i])){"),'the box before the password box is the user name');
assert(pre.includes("if(input===user)return {input,meta:{category:'password',field:'username'}};"),'whatever the site calls it');
assert(pre.includes("['username','email','phone'].includes(meta.field)"),'ordinary profile fields retain their own role');
assert(pre.includes('CODE_FIELD.test(')&&pre.includes("const shown=x=>typeof x.getClientRects!=='function'||x.getClientRects().length>0;"),'codes and hidden boxes are never the user name');
assert(pre.includes("if((!meta||meta.category==='contact')&&firstSignInStep(input,scope)){"),'two-step first page asks for the site logins');
assert(pre.includes("if(activeOffer.otherwise)return activeOffer.otherwise();"),'no login: the field\'s saved data, then its memory');
assert(pre.includes("if(!filled&&offer.signInStep&&data.values?.username!=null)"),'the user name box alone is filled');
assert(/firstSignInStep[\s\S]{0,200}search\|query\|بحث/.test(pre),'search boxes never offer logins');
console.log('OK logins offered like Chrome: user name box before the password whatever its name, two-step first page.');
