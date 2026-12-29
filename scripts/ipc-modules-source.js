'use strict';
// The text of every module moved out of main.js (the channel modules electron/*-ipc.js and the helper modules listed below), for the checks that read main.js as text: handlers that moved out
// of main.js still have to be found by the tests that look for them. Appended after main.js, so slices of main.js are unchanged.
const fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'..','electron');
const MOVED=['field-memory.js','home-feeds.js','hark-controller.js','downloads-controller.js','block-counts.js','reader-sleep-controller.js','link-routing.js','browser-vpn-setup.js','page-actions.js','context-menus.js','app-icons.js','view-layout.js','tabs-controller.js','window-controller.js'];
module.exports='\n'+require('./electron-files.js').electronFiles().filter(name=>/-ipc\.js$/.test(name)||MOVED.includes(path.basename(name))).sort((a,b)=>path.basename(a)<path.basename(b)?-1:1).map(name=>fs.readFileSync(path.join(dir,name),'utf8').replace(/\r\n/g,'\n')).join('\n');
