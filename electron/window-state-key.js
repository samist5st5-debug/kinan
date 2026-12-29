'use strict';

const {hash}=require('node:crypto');

// Keep the fast exact comparison for ordinary snapshots. A large icon or a
// long bookmarks list should not leave a full serialized copy in each window.
const MAX_EXACT_CODE_UNITS=128*1024;
function windowStateKey(snapshot){
 const text=JSON.stringify(snapshot);
 if(text.length<=MAX_EXACT_CODE_UNITS)return text;
 // State is always a JSON object. The prefixed digest cannot equal a literal
 // object, and UTF-8 encoding hashes the same JSON content the shell receives.
 return '#'+text.length+':'+hash('sha256',text,'base64url');
}

module.exports={windowStateKey,MAX_EXACT_CODE_UNITS};
