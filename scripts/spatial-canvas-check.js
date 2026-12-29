'use strict';
// npm run check:canvas: the board runtime check, then the restart check in two KINAN runs on one profile
// (scripts/spatial-canvas-restart-runtime.js). Needs a display (xvfb-run -a, or DISPLAY=:99). Extra arguments
// (e.g. --no-sandbox) are passed to every Electron run. The fixture pages are served from here so the same
// addresses answer in both restart phases (no internet).
const {spawn}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const electron=require('electron');
const args=process.argv.slice(2);
const run=(script,env={})=>new Promise(resolve=>spawn(electron,[path.join(__dirname,script),...args],{stdio:'inherit',env:{...process.env,...env}})
 .on('exit',code=>resolve(code)).on('error',()=>resolve(1)));
const page=(title,color)=>`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:0;background:${color};font:40px sans-serif"><h1>${title}</h1></body>`;
const ROUTES={'/a':page('Alpha','#c33'),'/b':page('Beta','#3c3'),'/c':page('Gamma','#33c')};
(async()=>{
 if(!process.env.KINAN_CANVAS_ONLY_RESTART&&await run('spatial-canvas-runtime.js')!==0)process.exit(1);
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://x').pathname;if(ROUTES[p]){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(ROUTES[p])}res.statusCode=404;res.end()});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-canvas-restart-'));
 const env={KINAN_CANVAS_PROFILE:profile,KINAN_CANVAS_SITE:'http://127.0.0.1:'+server.address().port};
 let code=await run('spatial-canvas-restart-runtime.js',{...env,KINAN_CANVAS_PHASE:'1'});
 if(code===0)code=await run('spatial-canvas-restart-runtime.js',{...env,KINAN_CANVAS_PHASE:'2'});
 else console.error('Restart phase 1 failed (exit '+code+'); phase 2 not run.');
 server.close();try{fs.rmSync(profile,{recursive:true,force:true})}catch{}
 process.exit(code===0?0:1);
})();
