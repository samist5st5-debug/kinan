'use strict';
// uBlock scriptlets arrive as separate scripts, each carrying its own copy of shared helpers (safeSelf, JSONPath...)
// declared at the top level. Run one by one in the page's main world they collide: a second `class JSONPath` is a
// SyntaxError, and each new global `safeSelf` replaces the one that earlier scriptlets call, so a patched fetch/XHR
// ends up calling itself (Maximum call stack size exceeded). That left YouTube blank with the ad blocker on.
// uBlock runs them inside one scope; here each scriptlet gets its own function scope, in one script that runs once.
// The helper cache (scriptletGlobals, which holds safeSelf and its copies of the native JSON.parse, JSON.stringify,
// fetch...) is shared by the whole bundle, as in uBlock. Each scriptlet opens with `if (typeof scriptletGlobals ===
// 'undefined') { var scriptletGlobals = {}; }`; inside its own function that `var` made a fresh, empty cache, so every
// scriptlet built its own safeSelf from whatever JSON.parse/stringify the scriptlets before it had already wrapped.
// With current uBlock YouTube lists (nine trusted-edit-inbound-object on JSON.stringify, three json-prune on JSON.parse)
// each JSON.stringify then cloned its argument through every earlier wrapper: work doubled per scriptlet, about 500x
// per call, and the watch page spent 15-25 s in script while loading and stalled during playback.
const vm=require('node:vm');
const LOCAL_GLOBALS=/if\s*\(\s*typeof\s+scriptletGlobals\s*===?\s*(['"])undefined\1\s*\)\s*\{\s*var\s+scriptletGlobals\s*=\s*\{\s*\}\s*;?\s*\}\s*;?/g;
function parses(code){try{new vm.Script('(function(){'+code+'\n})',{filename:'scriptlet.js'});return true}catch{return false}}
function bundleScriptlets(list){
 const parts=[];
 for(const code of Array.isArray(list)?list:[])if(typeof code==='string'&&code&&parses(code))parts.push('try{(function(){'+code.replace(LOCAL_GLOBALS,'')+'\n})()}catch(e){}');
 return parts.length?'(function(){var scriptletGlobals={};'+parts.join('\n')+'\n})();':'';
}
module.exports={bundleScriptlets};
