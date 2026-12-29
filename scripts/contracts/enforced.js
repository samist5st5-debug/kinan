'use strict';
// A channel as main registers it: wrapped by the private-window policy (channel-policy.js, enforce mode), so a module
// test that calls a channel from a private window gets the policy's refusal exactly as the app does.
const {guardChannels}=require('../../electron/channel-policy.js');
module.exports=(name,fn)=>{let wrapped;guardChannels((_,f)=>{wrapped=f},{mode:'enforce',warn:()=>{}})(name,fn);return wrapped};
