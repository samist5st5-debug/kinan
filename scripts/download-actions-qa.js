'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{EventEmitter}=require('node:events');
const source=['main.js','downloads-controller.js','context-menus.js','page-actions.js'].map(file=>fs.readFileSync(path.join(__dirname,'../electron/'+file),'utf8')).join('\n'); // the download tracking lives in its own controller
const contextMenuStart=source.indexOf('function showPageContextMenu('),contextMenuEnd=source.indexOf('function ',contextMenuStart+10);
let template,requested='',saveDialog=null,directPath=null;
const nativeWC={id:7,
isDestroyed:()=>false,getURL:()=> 'https://site.example/page',downloadURL:value=>{requested=value},navigationHistory:{canGoBack:()=>false,canGoForward:()=>false}};
const defaultSession=new EventEmitter();defaultSession.webRequest={onResponseStarted(){}};defaultSession.setPermissionCheckHandler=()=>{};defaultSession.setPermissionRequestHandler=()=>{};
const downloads=new Map(),forced=new Map(),store={downloadAskLocation:false},profile={win:{}};
const context=vm.createContext({screenShare:null,URL,Date,Map,console,path,fs,AUTOFILL:require('../electron/vault/autofill-policy.js'),REVERSE_ENGINES:require('../electron/media-panel.js').REVERSE_ENGINES,reverseSearchUrl:require('../electron/media-panel.js').reverseSearchUrl,safeWebURL:value=>/^https?:/.test(value),
 nativeText:key=>key,isPageTranslated:()=>false,newTab(){},popupNativeMenu:(_p,items)=>{template=items},popupThemedMenu:(_p,items)=>{template=items},Menu:{buildFromTemplate:value=>{template=value;return{popup(){}}}},clipboard:{writeText(){}},
 extensionStoreId:()=>'',mediaCatalog:{list:()=>[],observe(){}},shortcutHint:()=>'',forcedImageDownloads:forced,accountMenuItems:()=>[],noteDownloadRoute(){},persistentSession:value=>value===defaultSession,forcedPositions:new Map(),app:{getPath:()=> '/tmp'},downloadsDir:()=>'/tmp',session:{defaultSession},store,
 safeDownloadFilename:value=>value,describedDownloadFilename:value=>value,setTimeout,clearTimeout,dialog:{},uniqueDownloadDestination:(_folder,name)=>'/tmp/'+name,
 restoreFastDownloads:()=>{},responseInfo:new WeakMap(),pendingScans:new Map(),downloadCounter:0,downloadUpdateAt:0,activeDownloads:downloads,profiles:new Map(),notify(){},persist(){},
 resumeAvailable:()=>false,normalizeFinishedDownload:value=>value,siteOf:require('../electron/download-state.js').siteOf,sameDownload:require('../electron/download-state.js').sameDownload});
const editableStart=source.indexOf('function editableSelectionItems(');
assert(editableStart>=0&&editableStart<contextMenuStart,'the actual editing-menu helper is part of the context menu fixture');
vm.runInContext(source.slice(editableStart,contextMenuEnd),context);
const gateStart=source.indexOf('let installGate=false'),gateEnd=source.indexOf('const responseInfo=new WeakMap()',gateStart);
assert(gateStart>0&&gateEnd>gateStart,'actual download gate and retry reservation state found');
vm.runInContext(source.slice(gateStart,gateEnd),context);
const tracking=source.indexOf('function trackDownload('),trackingEnd=source.indexOf('function setupDownloads(',tracking);vm.runInContext(source.slice(tracking,trackingEnd),context);
assert.equal(context.isInstallGate(),false,'normal fixture starts without installer gate');
assert.equal(context.beginInstallGate(),true,'installer gate acquired only with empty download map');
let gatePrevented=0,gateCanceled=0;
assert.equal(context.trackDownload(defaultSession,{cancel(){gateCanceled++}},nativeWC,undefined,{preventDefault(){gatePrevented++}}),false,'actual gate refuses new download');
assert.equal(gatePrevented,1);assert.equal(gateCanceled,1);assert.equal(downloads.size,0);
context.releaseInstallGate();assert.equal(context.isInstallGate(),false,'failed installer attempt releases gate for ordinary image saving');
const start=source.indexOf('function setupDownloads('),end=source.indexOf('\nreturn {',start);
vm.runInContext(source.slice(start,end),context);
context.setupDownloads(defaultSession);
for(const image of ['https://site.example/photo.png','data:image/png;base64,aGVsbG8=','blob:https://site.example/uuid']){
 template=null;context.showPageContextMenu(profile,{view:{webContents:nativeWC}},{mediaType:'image',srcURL:image});
 const save=template.find(x=>x.label==='ctxSaveImageAs');assert(save,'Save image as is present for '+image.split(':')[0]);save.click();assert.equal(requested,image);
 const item=new EventEmitter();
 Object.assign(item,{getFilename:()=> 'photo.png',getTotalBytes:()=>128,getURL:()=>image,setSaveDialogOptions:options=>{saveDialog=options},setSavePath:value=>{directPath=value}});
 saveDialog=null;directPath=null;defaultSession.emit('will-download',{},item,nativeWC);
 assert.equal(saveDialog.defaultPath,'/tmp/photo.png');assert.equal(directPath,null,'Save image as always offers a destination');
 assert(!forced.size,'Intent is consumed once');
}
template=null;context.showPageContextMenu(profile,{view:{webContents:nativeWC}},{mediaType:'image',srcURL:'blob:https://unrelated.example/uuid'});
assert(!template.some(x=>x.label==='ctxSaveImageAs'),'Foreign blob URL cannot borrow a page origin');
const ordinary=new EventEmitter();Object.assign(ordinary,{getFilename:()=> 'normal.zip',getTotalBytes:()=>1,getURL:()=> 'https://site.example/file',setSaveDialogOptions:()=>{throw Error('Normal download preference changed')},setSavePath:value=>{directPath=value}});
defaultSession.emit('will-download',{},ordinary,nativeWC);assert.equal(directPath,'/tmp/normal.zip');
// Page menu: source, inspect, page address, link extras.
template=null;context.showPageContextMenu(profile,{view:{webContents:nativeWC}},{linkURL:'https://site.example/a',x:5,y:6});
for(const label of ['ctxViewSource','ctxInspect','ctxCopyPageAddress','ctxSaveLinkAs','ctxOpenLinkPrivate','ctxOpenLinkNewTab','ctxCopyLink'])assert(template.some(x=>x.label===label),label+' is in the page menu');
// Windows test item 5 (owner 2026-12-11): the page menu is grouped by what it acts on, in this order, a separator between
// groups: link, image, selection, navigation, page, site, developer.
{
 context.getQuickPeek=()=>({open(){}});context.accountMenuItems=()=>[{label:'account'}];context.translateSelectionOn=()=>true;
 const wc={...nativeWC,copyImageAt(){}};template=null;
 context.showPageContextMenu(profile,{view:{webContents:wc}},{linkURL:'https://site.example/a',mediaType:'image',srcURL:'https://site.example/p.png',selectionText:'words',x:5,y:6});
 const got=template.map(x=>x.type==='separator'?'|':x.label).join(' ');
 const want=['ctxOpenLinkNewTab ctxOpenLinkPrivate ctxOpenLinkAccount ctxQuickPeek ctxCopyLink ctxSaveLinkAs','ctxOpenImageNewTab ctxSaveImageAs ctxCopyImage ctxCopyImageAddress ctxReverseImageSearch ctxDecodeQr',
  'ctxCopy ctxSearchSelection ctxTranslateSelection','back forward reload','kxSavePage kxPrint ctxTranslatePage ctxCopyPageAddress','siteAppsInstallCurrent ctxOpenPageAccount','ctxViewSource ctxInspect'].join(' | ');
 assert.equal(got,want,'the page menu is grouped link, image, selection, navigation, page, site, developer');
 template=null;context.showPageContextMenu(profile,{view:{webContents:wc}},{isEditable:true,editFlags:{canCut:true,canCopy:true,canPaste:true,canSelectAll:true}});
 assert.equal(template.map(x=>x.type==='separator'?'|':x.label).join(' ').split(' | ').slice(0,3).join(' | '),'ctxUndo ctxRedo | ctxCut ctxCopy ctxPaste ctxSelectAll | back forward reload','a field: editing first, then navigation');
 context.getQuickPeek=undefined;context.accountMenuItems=()=>[];
}
// Direct save: a server that refuses requests without the page's Referer, and one that answers with an HTML wall.
(async()=>{
 const http=require('node:http'),os=require('node:os');const {DirectDownload}=require('../electron/media-download.js');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
 const server=http.createServer((req,res)=>{
  if(req.url==='/photo'){if(req.headers.referer!=='https://site.example/page'){res.writeHead(403,{'content-type':'text/html'});return res.end('<html>no</html>')}res.writeHead(200,{'content-type':'image/png','content-length':png.length});return res.end(png)}
  res.writeHead(200,{'content-type':'text/html'});res.end('<html>wall</html>');
 }).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 const fetchImpl=(address,options)=>fetch(address,options),referer={Referer:'https://site.example/page'};
 await assert.rejects(()=>new DirectDownload({url:base+'/photo',fetchImpl,filename:'photo'}).prepare(),/direct-http-403/,'Without the page Referer the server refuses');
 await assert.rejects(()=>new DirectDownload({url:base+'/other',fetchImpl,headers:referer,filename:'x'}).prepare(),/direct-not-media/,'An HTML answer is not saved as an image');
 const item=new DirectDownload({url:base+'/photo',fetchImpl,headers:referer,filename:'photo'});
 assert.equal(await item.prepare(),'photo.png','The extension comes from the content type');
 const file=path.join(os.tmpdir(),'kinan-direct-'+process.pid+'.png');item.setSavePath(file);const done=new Promise(r=>item.once('done',(_e,state)=>r(state)));await item.start();
 assert.equal(await done,'completed');assert.deepEqual(fs.readFileSync(file),png,'Saved bytes match');fs.rmSync(file,{force:true});
 const bytes=new DirectDownload({url:'blob:https://site.example/u',buffer:png,mime:'image/png',filename:'drawn'});assert.equal(bytes.getFilename(),'drawn.png');bytes.setSavePath(file);await bytes.start();assert.deepEqual(fs.readFileSync(file),png);fs.rmSync(file,{force:true});
 server.close();console.log('PASS direct save: page Referer sent, HTML wall refused, extension from type, bytes taken from the page.');
})().catch(error=>{console.error(error);process.exit(1)});
console.log('PASS image save context actions: HTTP/data/blob, source ownership, forced Save As, one-shot destination prompt, normal-download preference preserved.');
