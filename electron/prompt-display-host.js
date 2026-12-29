'use strict';
// Labels only. Do not use this value to make origin or permission decisions.
function displayHost(value){try{return new URL(value).host}catch{return ''}}
module.exports={displayHost};
