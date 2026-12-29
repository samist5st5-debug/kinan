'use strict';
// Real Electron check of the Hark card: one card per window, opened from the Home button or the toolbar
// icon; first open bottom left at 360x520; moved and resized by its frame; it keeps its place; it stays
// visible (under the shell) while a panel is open, with a hole in Home; minimizing does not disturb it.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hark-qa-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{try{
 await app.whenReady();let win;
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 const js=code=>win.webContents.executeJavaScript(code,true);
 win.setBounds({x:0,y:0,width:1440,height:1000});await wait(300);
 for(let i=0;i<100&&!(await js('typeof kinan!=="undefined"&&!!document.getElementById("harkToggle")&&!!document.getElementById("harkHome")'));i++)await wait(50);
 const [width,height]=win.getContentSize();
 const shell=()=>win.contentView.children.find(v=>v.webContents===win.webContents);
 const cardViews=()=>win.contentView.children.filter(v=>v.webContents!==win.webContents);
 const settle=async(count,limit=80)=>{for(let i=0;i<limit&&cardViews().length!==count;i++)await wait(50)};
 const frameOf=()=>cardViews()[0],harkOf=()=>cardViews()[1];
 assert.equal(cardViews().length,0,'No Hark views until the card is opened');
 assert.equal(shell().getBounds().width,width,'The shell is always as large as the window');
 assert.equal(shell().getBounds().height,height,'The shell is always as large as the window');
 // Both buttons open the same card.
 await js('document.getElementById("harkHome").click()');await settle(2);
 assert.equal(cardViews().length,2,'One card is two native views: frame and Hark page');
 assert.equal(await js('document.getElementById("harkHome").getAttribute("aria-pressed")+document.getElementById("harkToggle").getAttribute("aria-pressed")'),'truetrue','Both buttons show the card as open');
 // First open: bottom left, 360x520, above the shell, Hark inset in the frame.
 assert.deepEqual(frameOf().getBounds(),{x:28,y:height-70-520,width:360,height:520});
 assert.deepEqual(harkOf().getBounds(),{x:34,y:height-70-520+36,width:348,height:470});
 assert.deepEqual(win.contentView.children.slice(-2),[frameOf(),harkOf()],'The card sits above the shell');
 // The frame moves and resizes the card; the main process keeps it inside the window.
 const frame=frameOf().webContents;
 await frame.executeJavaScript('harkCard.move(100,-40)');await wait(150);
 assert.deepEqual(frameOf().getBounds(),{x:128,y:height-70-520-40,width:360,height:520});
 await frame.executeJavaScript('harkCard.move(-5000,-5000)');await wait(150);
 assert.deepEqual(frameOf().getBounds(),{x:0,y:0,width:360,height:520},'Moving stops at the window edges');
 await frame.executeJavaScript('harkCard.resize("br",60,40)');await wait(150);
 assert.deepEqual(frameOf().getBounds(),{x:0,y:0,width:420,height:560},'The corner grip enlarges the card');
 await frame.executeJavaScript('harkCard.resize("r",-500,0)');await wait(150);
 assert.equal(frameOf().getBounds().width,300,'The card has a minimum width');
 assert.deepEqual(harkOf().getBounds(),{x:6,y:36,width:288,height:510},'Hark follows the frame');
 await frame.executeJavaScript('harkCard.resize("br",120,0)');await frame.executeJavaScript('harkCard.move(300,200)');await wait(150);
 const placed=frameOf().getBounds();
 // A panel opens: the shell goes above, the card stays attached (and visible), and Home gets a hole.
 await js('kinan.uiOverlay(true)');await wait(400);
 assert.equal(cardViews().length,2,'The card stays while a panel is open');
 assert.equal(win.contentView.children.at(-1),shell(),'The shell is above the card while a panel is open');
 assert.deepEqual(frameOf().getBounds(),placed,'The card does not move');
 assert.equal(await js('document.documentElement.classList.contains("hark-hole")&&!!document.getElementById("homeView").style.clipPath'),true,'Home is cut open where the card is');
 await js('kinan.uiOverlay(false)');await wait(400);
 assert.deepEqual(win.contentView.children.slice(-2),[frameOf(),harkOf()],'The card is above the shell again');
 assert.deepEqual(frameOf().getBounds(),placed,'The card did not move');
 assert.equal(await js('document.documentElement.classList.contains("hark-hole")||document.getElementById("homeView").style.clipPath!==""'),false,'The hole is closed with the panel');
 // Minimizing and restoring leaves the card exactly where it was.
 win.minimize();await wait(700);
 assert.deepEqual(frameOf().getBounds(),placed,'Minimizing does not squash the card');
 win.restore();await wait(700);
 assert.deepEqual(frameOf().getBounds(),placed,'The card is where it was after restore');
 // The toolbar icon and Ctrl+Shift+H close the same card; reopening keeps its place.
 await js('document.getElementById("harkToggle").click()');await settle(0);
 assert.equal(cardViews().length,0,'The toolbar icon closes the card');
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'H',modifiers:['control','shift']});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'H',modifiers:['control','shift']});
 await settle(2);
 assert.equal(cardViews().length,2,'Ctrl+Shift+H opens it again');
 assert.deepEqual(frameOf().getBounds(),placed,'Reopening keeps the place and size');
 // Minimize to a bubble: only the frame remains (48x48 at the card's bottom left), a drag moves it,
 // and the toolbar icon brings the card back with its corner where the bubble is.
 {const H=require('../electron/hark-panel.js'),card=frameOf().getBounds();
  await frameOf().webContents.executeJavaScript('harkCard.collapse(true)');await settle(1);
  assert.equal(cardViews().length,1,'Collapsed: only the bubble view remains');
  assert.deepEqual(frameOf().getBounds(),H.bubbleFromCard(card,{width,height}),'The bubble starts at the card corner');
  for(let i=0;i<20&&await js('document.getElementById("harkToggle").getAttribute("aria-pressed")')!=='true';i++)await wait(150);
  assert.equal(await js('document.getElementById("harkToggle").getAttribute("aria-pressed")'),'true','A collapsed card still counts as open');
  await frameOf().webContents.executeJavaScript('harkCard.move(60,-30)');await wait(150);
  const bubble=frameOf().getBounds();
  assert.deepEqual([bubble.x,bubble.y],[H.bubbleFromCard(card,{width,height}).x+60,H.bubbleFromCard(card,{width,height}).y-30],'The bubble moves');
  await frameOf().webContents.executeJavaScript('harkCard.resize("br",50,50)');await wait(100);
  assert.equal(frameOf().getBounds().width,48,'A bubble cannot be resized');
  await js('kinan.uiOverlay(true)');await wait(400);
  assert.equal(cardViews().length,1,'The bubble stays while a panel is open');
  assert.equal(await js('!!document.getElementById("homeView").style.clipPath'),true,'Home is cut open where the bubble is');
  await js('kinan.uiOverlay(false)');await wait(300);
  await js('document.getElementById("harkToggle").click()');await settle(2);
  assert.equal(cardViews().length,2,'The toolbar icon brings the card back from the bubble');
  assert.deepEqual(frameOf().getBounds(),H.cardFromBubble(bubble,card,{width,height}),'The card returns at the bubble');
  assert.equal(await js('document.getElementById("harkToggle").getAttribute("aria-pressed")'),'true','Expanding does not close the card');
  await frameOf().webContents.executeJavaScript('harkCard.collapse(true)');await settle(1);
  await frameOf().webContents.executeJavaScript('harkCard.collapse(false)');await settle(2);
  assert.equal(cardViews().length,2,'Clicking the bubble expands it');}
 // The frame's close button.
 await frameOf().webContents.executeJavaScript('harkCard.close()');await settle(0);
 assert.equal(cardViews().length,0,'The card closes from its own frame');
 console.log('OK Hark card: one card, first open bottom left 360x520, move and resize, keeps its place, visible under panels with a hole in Home, minimize-safe, shortcut and close.');
 app.exit(0);
}catch(e){console.error(e);app.exit(1)}})();
