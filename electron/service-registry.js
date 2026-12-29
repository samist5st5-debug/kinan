'use strict';
// Static compiled registrations only. Other categories do not instantiate
// their existing implementations a second time.
const {find,get}=require('./internal-addons.js');
const {createSponsorBlockService}=require('./sponsorblock-service.js');
const {createHarkService}=require('./hark-service.js');
const {createAdBlockService}=require('./adblock/adblock-service.js');
const {createVpnService}=require('./vpn/vpn-service.js');
const CATEGORIES=Object.freeze(['addon','browser','application','network-system']);
const VIDEO_SKIP=find('kinan.video-skip');
const ADBLOCK=get('adblock'),VPN=get('vpn');
if(!ADBLOCK||!VPN)throw Error('missing-network-addon-registration');
if(!VIDEO_SKIP)throw Error('missing-sponsorblock-registration');
const SPONSORBLOCK=Object.freeze({...VIDEO_SKIP,category:'addon',scope:'app',privateMode:'ephemeral-read-only',
 permissions:Object.freeze(['network:sponsorblock-prefix','page:youtube-player']),settingsVersion:1,
 dependencies:Object.freeze([]),conflicts:Object.freeze([]),exportPolicy:'non-history-settings-only'});
function registerSponsorBlock(manager,options){const service=createSponsorBlockService(options);manager.register(SPONSORBLOCK,service);return service}
function registerHarkWindow(manager,windowId,options){
 if(!Number.isSafeInteger(windowId)||windowId<1)throw Error('invalid-window');
 const id='kinan.hark.'+windowId,service=createHarkService(options);
 manager.register({id,name:'Hark',version:'internal',category:'browser',scope:'window',windowId,
  privateMode:'window-session',permissions:['network:hark','session:window'],
  settingsVersion:1,dependencies:[],conflicts:[],exportPolicy:'unsupported'},service);
 return{id,service};
}
// The ad blocker applies to normal and private windows alike; its on/off choice is the one saved setting.
function registerAdBlock(manager,options){
 const service=createAdBlockService(options);
 manager.register({id:ADBLOCK.id,settingsKey:ADBLOCK.settingsKey,name:'Ad blocker',version:'internal',category:'network-system',scope:'app',
  privateMode:'applies-to-private',permissions:['network:filter-lists','session:webrequest'],
  settingsVersion:1,dependencies:[],conflicts:[],exportPolicy:'settings-only'},service);
 return service;
}
// The VPNs live as long as the application (lifecycle 'application'): no window owns them, closing a window never
// stops them, quitting stops them through emergencyStop, and healthCheck keeps a dead tunnel fail-closed.
function registerVpn(manager,options){
 const service=createVpnService(options);
 manager.register({id:VPN.id,settingsKey:VPN.settingsKey,name:'VPN',version:'internal',category:'network-system',scope:'app',lifecycle:'application',
  privateMode:'applies-to-private',permissions:['network:vpn-tunnel','session:proxy','process:wireproxy','process:vpn-broker'],
  settingsVersion:1,dependencies:[],conflicts:[],exportPolicy:'unsupported'},service);
 return service;
}
function registerFloatingBrowser(manager,adapter){
 manager.register({id:'kinan.floating',name:'Floating browser',version:'internal',category:'browser',scope:'app',
  privateMode:'normal-only',permissions:['window:floating','session:default'],settingsVersion:1,dependencies:[],conflicts:[],exportPolicy:'unsupported'},adapter);
 return adapter;
}
module.exports={registerFloatingBrowser,CATEGORIES,registerSponsorBlock,registerHarkWindow,registerAdBlock,registerVpn};
