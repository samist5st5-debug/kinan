'use strict';
/* The shell UI script (ui/app.js) is being split into several classic scripts that share one global scope.
   QA checks that look for code in "the app" read it through appSource() so they keep working wherever
   the code lives. Convention for split parts: ui/app-<name>.js, loaded by ui/index.html before or after app.js. */
const fs=require('node:fs'),path=require('node:path');
const ui=path.join(__dirname,'..','ui');
function appFiles(){
  const parts=fs.readdirSync(ui).filter(f=>/^app-[\w-]+\.js$/.test(f)).sort();
  // Split plan phase 3: the shell's feature parts moved verbatim into ui/features/*.js (same global scope).
  const features=fs.existsSync(path.join(ui,'features'))?fs.readdirSync(path.join(ui,'features')).filter(f=>/\.js$/.test(f)).sort().map(f=>'features/'+f):[];
  return ['app.js',...parts,...features].map(f=>path.join(ui,f));
}
function appSource(){
  // Windows checkouts may use CRLF; checks match multi-line snippets, so line endings are always LF here.
  return appFiles().map(f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n')).join('\n');
}
// Split plan phase 3: a shell file and the ui/features/*.js parts moved out of it, read as one text in load order
// (index.html loads each part right after the file it came from), so a check on a moved line keeps finding it.
function partFiles(name){
  const page=fs.readFileSync(path.join(ui,'index.html'),'utf8');
  const srcs=[...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m=>m[1]);
  const at=srcs.indexOf(name);if(at<0)throw Error('ui/index.html does not load '+name);
  const files=[name];for(let i=at+1;i<srcs.length&&srcs[i].startsWith('features/');i++)files.push(srcs[i]);
  return files.map(f=>path.join(ui,f));
}
function partSource(name){return partFiles(name).map(f=>fs.readFileSync(f,'utf8')).join('\n')}
module.exports={appSource,appFiles,partFiles,partSource};
