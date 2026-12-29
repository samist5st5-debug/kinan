'use strict';
const assert=require('node:assert/strict');
const {sanitizeUiPreferences,projectUiPreferences}=require('../electron/ui-preferences.js');
const HOME=require('../ui/home-preferences.js');
const source={theme:'midnight',home:HOME.defaults(),styles:{clock:'heritage',date:'week'},cardMode:'solid',sidebarVisible:true,reducedMotion:true};
source.home.sections.hijriDate=false;
const normalized=sanitizeUiPreferences({theme:source.theme,dashboardLayout:source});
assert.deepEqual(projectUiPreferences(source),normalized);
assert.equal(normalized.dashboardLayout.home.sections.hijriDate,false);
assert(!Object.hasOwn(normalized.dashboardLayout,'daily'));
const legacy=sanitizeUiPreferences({dashboardLayout:{hidden:['weather','sites'],daily:{clock:false,date:true,hijri:false,prayer:true}}});
assert.equal(legacy.dashboardLayout.home.sections.clock,false);
assert.equal(legacy.dashboardLayout.home.sections.weather,false);
assert.equal(legacy.dashboardLayout.home.sections.sites,false);
assert.equal(legacy.dashboardLayout.home.sections.gregorianDate,true);
const off=sanitizeUiPreferences({dashboardLayout:{dailyVisible:false}}).dashboardLayout.home;
for(const id of ['clock','gregorianDate','hijriDate','prayer'])assert.equal(off.sections[id],false);
// A theme name from another version is kept (plain short name only); readers still render a known theme.
assert.deepEqual(sanitizeUiPreferences({theme:'aurora',dashboardLayout:{cardMode:'unknown',extra:'blocked'}}),{theme:'aurora'});
assert.equal(require('../ui/theme-preferences.js').saved({theme:'aurora'}).theme,'soft');
assert.equal(sanitizeUiPreferences({theme:'<script>',dashboardLayout:{cardMode:'unknown',extra:'blocked'}}),null);
assert.deepEqual(sanitizeUiPreferences({theme:'soft',password:'secret',dashboardLayout:{tasks:[{text:'private'}],wallpaper:'data:image/png;base64,private'}}),{theme:'soft'});
// The wallpaper description (never an image), the chosen ready-made theme and saved user themes are backed up.
const wall=sanitizeUiPreferences({dashboardLayout:{wallpaper:{mode:'color',color:'#336699',image:'data:image/png;base64,x',folderIndex:3},savedThemes:[{id:'t1',name:'Mine',theme:'midnight',look:{accent:'teal'},wallpaper:{mode:'color',color:'#336699'}}]}}).dashboardLayout;
assert.deepEqual(wall.wallpaper,{mode:'color',color:'#336699',folderIndex:3});
assert.equal(wall.savedThemes[0].name,'Mine');
assert.equal(sanitizeUiPreferences(null),null);
assert.equal(sanitizeUiPreferences({theme:{toJSON:'hijack'}}),null);
// Toolbar sides are logical since the mirror change, unreleased after 0.9.78 ('nav' next to back/forward, 'menu' by the main menu). Saved physical
// names were the Arabic layout: right -> nav, left -> menu. Screenshot is an allowed item like the others.
const sides=sanitizeUiPreferences({dashboardLayout:{toolbarSides:{home:'right',downloads:'left',hark:'nav',vpn:'menu',screenshot:'right',adblock:'up',videoSkip:'constructor',settings:'__proto__',unknown:'nav'}}}).dashboardLayout.toolbarSides;
// Unknown ids and side names (another version's) are kept as saved; '__proto__' never is.
assert.deepEqual(sides,{home:'nav',downloads:'menu',hark:'nav',vpn:'menu',screenshot:'nav',adblock:'up',videoSkip:'constructor',unknown:'nav'});
assert.equal(Object.getPrototypeOf(sides),Object.prototype);
const items=sanitizeUiPreferences({dashboardLayout:{toolbarItems:['home','bookmark','downloads','adblock','vpn','extensions','videoSkip','screenshot','history','settings','hark','home','bogus']}}).dashboardLayout.toolbarItems;
assert.deepEqual(items,['home','bookmark','downloads','adblock','vpn','extensions','videoSkip','screenshot','history','settings','hark','bogus'],'all eleven toolbar items are kept, screenshot included, and an unknown one passes through');
// Field-by-field merge: the newest change of each field wins, everything else stays.
const {mergeUiPreferences}=require('../electron/ui-preferences.js');
let stored=mergeUiPreferences(null,sanitizeUiPreferences({theme:'midnight',dashboardLayout:{cardMode:'solid',fontScale:'large'},stamps:{theme:100,cardMode:100,fontScale:100}}));
stored=mergeUiPreferences(stored,sanitizeUiPreferences({theme:'soft',dashboardLayout:{cardMode:'solid',fontScale:'xl'},stamps:{theme:50,cardMode:200,fontScale:100}}));
assert.equal(stored.theme,'midnight','older theme loses');assert.equal(stored.dashboardLayout.cardMode,'solid','newer card mode wins');assert.equal(stored.dashboardLayout.fontScale,'xl','same time: the later write wins');
assert.equal(stored.stamps.cardMode,200);
stored=mergeUiPreferences({...stored,setupSeenVersion:'0.9.147'},sanitizeUiPreferences({dashboardLayout:{sidebarVisible:true,cardMode:'solid'}}));
assert.equal(stored.setupSeenVersion,'0.9.147');assert.equal(sanitizeUiPreferences({theme:'soft',setupSeenVersion:'x<y'})?.setupSeenVersion,undefined,'only a version string is kept');assert.equal(sanitizeUiPreferences({theme:'soft',onboardingSeen:true})?.onboardingSeen,undefined,'the retired tour flag is dropped');assert.equal(stored.dashboardLayout.sidebarVisible,true,'no time on either side: taken, as before');
assert.equal(stored.dashboardLayout.cardMode,'solid','a field without a time never replaces one a window changed later');
// Widgets preference validation in dashboardLayout
const withWidgets=sanitizeUiPreferences({dashboardLayout:{widgets:{clock:{hour12:false},weather:{tempUnit:'f'}}}});
assert(withWidgets.dashboardLayout.widgets);
assert.equal(withWidgets.dashboardLayout.widgets.clock.hour12,false);
// Version 2 (0.9.151): only 12/24-hour time and the date order are kept; seconds, units and a chosen city are dropped.
assert.equal(withWidgets.dashboardLayout.widgets.version,2);
assert.deepEqual(withWidgets.dashboardLayout.widgets.weather,{});
assert(!('showSeconds' in withWidgets.dashboardLayout.widgets.clock));
// An old save's «Full» weather view becomes the expanded weather card when its size was still automatic.
const shaped=sanitizeUiPreferences({dashboardLayout:{home:{...HOME.defaults(),cards:{...HOME.defaults().cards,size:{daily:'auto',weather:'auto'}}},widgets:{weather:{mode:'full'},date:{mode:'compact'}}}});
assert.equal(shaped.dashboardLayout.home.cards.size.weather,'full');assert.equal(shaped.dashboardLayout.home.cards.size.daily,'compact');
// The clock and date designs are gone: a saved one is dropped.
assert(!('styles' in (sanitizeUiPreferences({dashboardLayout:{styles:{clock:'heritage',date:'week'}}})?.dashboardLayout||{})));
console.log('OK Home schema migration, visibility ownership, native preference whitelist, logical toolbar sides (legacy right/left migrated), all eleven toolbar items, unknown values kept, wallpaper/preset/saved-theme backup and field-by-field merge.');
