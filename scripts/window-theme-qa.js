'use strict';
// Every window's first paint follows the saved theme and the surface tint: pageColor() (main window, Hark card)
// must track brightness, tint and dark tone, and the three consumers must call it. The floating browser stays
// theme-independent on purpose.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),root=path.join(__dirname,'..');
const THEME=require(path.join(root,'ui/theme-preferences.js')),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const at=(tint,dark,extra={})=>THEME.pageColor({accent:'blueHour',tint,...extra},dark);
const sum=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
assert(/^#[0-9a-f]{6}$/.test(at('soft',false)),'pageColor returns a hex colour');
const [r,g,b]=sum(at('none',false));assert(r===g&&g===b,'Tint none is neutral grey');
const [mr,,mb]=sum(at('medium',false));assert(Math.abs(mr-mb)>Math.abs(sum(at('soft',false))[0]-sum(at('soft',false))[2]),'Medium tints more than soft');
assert(sum(at('soft',false))[0]>230&&sum(at('soft',true))[0]<40,'Light and dark differ in brightness');
assert(sum(at('soft',true,{darkTone:'gray'}))[0]>sum(at('soft',true))[0],'The dark tone lifts the dark page');
assert.notEqual(THEME.pageColor({accent:'green',tint:'medium'},false),at('medium',false),'The colour sets the hue');
const win=read('electron/window-controller.js');
// The native backing follows theme brightness. The shell's fabric colour remains a separate theme value.
{const fabric=THEME.fabricColor({accent:'goldenHour'},false),page=THEME.pageColor({accent:'goldenHour'},false);
 assert(/^#[0-9a-f]{6}$/.test(fabric)&&fabric!==page,'fabricColor is the wash over the veil, not --page alone');
 assert(sum(THEME.fabricColor({accent:'meadow'},true))[1]<110,'fabricColor follows the brightness');
 assert(win.includes("return THEME.pageColor({...saved.look,tint:'none'},mode.dark)")&&/events\.on\('theme\.changed',paintWindowBackgrounds\)/.test(win)&&win.includes("nativeTheme?.on?.('updated'"),
  'The native page backing follows real theme changes (saved look, Windows light/dark)');}
const hark=read('electron/hark-controller.js');
assert(hark.includes('bg:harkBackground(saved,systemDark)')&&hark.includes('frame.setBackgroundColor(harkBackground('),'The Hark card follows the theme and the tint');
assert(read('electron/hark-card-preload.js').includes('bg')&&read('ui/hark-card.js').includes("'--card-bg'"),'The Hark card page applies the tinted background');
assert(!/theme|pageColor/.test(read('electron/floating/floating-browser.js').replace(/Owns the floating card[^\n]*/,'').replace(/No main globals or browser theme/,'')),'The floating browser stays theme-independent');
// The manager's order (2026-11-26): the floating browser keeps its own look and never follows the main browser's colours.
// Floating tabs (2026-12-16): floating-tabs.css is the main strip's CSS (generated, so it names the main theme's tokens) and
// floating-tabs-theme.css gives those tokens the floating grey glass's own fixed values; neither reads the main theme.
const TAB_TOKENS=new Set(['floating/floating-tabs.css','floating/floating-tabs-theme.css']);
for(const file of require('./electron-files.js').electronFiles(f=>f.startsWith('floating-')))
 assert(!(TAB_TOKENS.has(file)?/theme-preferences|KINAN_THEME|uiPreferences|theme\.changed/:/theme-preferences|KINAN_THEME|uiPreferences|theme\.changed|--wash|--grad-|--accent|--seed/).test(read('electron/'+file)),file+' takes no colour from the main browser');
{const tokens=read('electron/floating/floating-tabs-theme.css'),pages=['floating-bar.html','floating-tabcard.html'].map(f=>read('electron/floating/'+f)).join('');
 assert(/:root\{[^}]*--accent:#[0-9a-f]+;/i.test(tokens)&&/--grad-a:#[0-9a-f]+;/i.test(tokens),'The floating tab tokens are fixed values of their own');
 assert(!/href="[^"]*ui\/[^"]*\.css"/.test(pages),'The floating tab pages load no main-window stylesheet');}
assert(THEME.highContrast({dashboardLayout:{highContrast:true}})&&!THEME.highContrast(undefined),'High contrast is read from the saved preferences');
console.log('window-theme-qa ok');
