'use strict';
// For Electron runtime checks that read the page / address-bar right-click menu from Electron's Menu
// (Menu.buildFromTemplate or Menu.prototype.popup) and press its items.
// Since UI audit B3 (f7133a54) the shell draws those menus itself (ui/app-managers.js showThemedContext) and Electron's
// native menu is only the fallback when the shell cannot draw (electron/context-menus.js popupThemedMenu). These checks
// test the menu's items and what they do, not how it is drawn (check:page-menu-direction and check:context-menu-align do
// that), so they take the fallback: every KINAN window's shell gets a showThemedContext that declines to draw.
// Require this before electron/main.js.
const {app}=require('electron');
const DECLINE='window.showThemedContext=()=>false;true';
// The shell is a WebContentsView loading ui/index.html (electron/window-controller.js), so it is found by its address.
app.on('web-contents-created',(_event,wc)=>{
  const off=()=>{if(!wc.isDestroyed()&&/\/ui\/index\.html(?:[?#]|$)/.test(wc.getURL()))wc.executeJavaScript(DECLINE).catch(()=>{})};
  wc.on('dom-ready',off);wc.on('did-finish-load',off);
});
module.exports={DECLINE};
