'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {imageDimensions}=require('../electron/capture/image-dimensions.js');
const {readPicture}=require('../electron/editor-files.js');
// Valid 12x7 fixture files generated once, no image utility needed to run QA.
const cases={
 'kinan-good-alpha.webp':'UklGRmgAAABXRUJQVlA4WAoAAAAQAAAACwAABgAAQUxQSA0AAAABDzD/ERFiDiL6HxUAAFZQOCA0AAAAsAEAnQEqDAAHAAIANCWgAuwylUHIAAD++Id//0Xoth/8TuoiBZf/H+zwfy6n/yu7l4mgAA==',
 'kinan-good-baseline.jpg':'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAAHAAwBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAA/AKpj/9k=',
 'kinan-good-lossless.webp':'UklGRh4AAABXRUJQVlA4TBEAAAAvC4ABAAfQ//73v/+BiOh/AAA=',
 'kinan-good-lossy.webp':'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoMAAcAAgA0JaQAA3AA/vuUAAA=',
 'kinan-good-progressive.jpg':'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wgALCAAHAAwBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/2gAIAQEAAAABql//xAAUEAEAAAAAAAAAAAAAAAAAAAAQ/9oACAEBAAEFAj//xAAUEAEAAAAAAAAAAAAAAAAAAAAQ/9oACAEBAAY/Aj//xAAUEAEAAAAAAAAAAAAAAAAAAAAQ/9oACAEBAAE/IT//2gAIAQEAAAAQ/wD/xAAUEAEAAAAAAAAAAAAAAAAAAAAQ/9oACAEBAAE/ED//2Q==',
 'kinan-good.bmp':'Qk2GAQAAAAAAAIoAAAB8AAAADAAAAAcAAAABABgAAAAAAPwAAAAAAAAAAAAAAAAAAAAAAAAAAAD/AAD/AAD/AAAAAAAA/0JHUnOPwvUoUbgeFR6F6wEzMzMTZmZmJmZmZgaZmZkJPQrXAyhcjzIAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAA////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////',
 'kinan-good.gif':'R0lGODlhDAAHAPAAAP///wAAACH5BAAAAAAALAAAAAAMAAcAAAIIhI+py+0PVQEAOw==',
};
(async()=>{
 const vm=require('node:vm');
 const browser={};vm.createContext(browser);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../ui/image-dimensions.js'),'utf8'),browser);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-editor-metadata-'));
 try{
  for(const [name,base64] of Object.entries(cases)){
   const bytes=Buffer.from(base64,'base64'),ext=path.extname(name).slice(1),kind=ext==='jpg'?'jpeg':ext;
   assert.deepEqual(imageDimensions(bytes),{kind,width:12,height:7},name);
   assert.deepEqual({...browser.KinanImageDimensions.imageDimensions(new Uint8Array(bytes))},{kind,width:12,height:7},name+' in the browser');
   fs.writeFileSync(path.join(dir,name),bytes);
   const opened=await readPicture(path.join(dir,name));
   assert.equal(opened.ok,true,name);assert.match(opened.dataUrl,new RegExp('^data:image/'+kind+';'));
  }
  assert.equal(imageDimensions(Buffer.from('ordinary text')),null);
  // Exercise the actual insertion functions without opening Electron or reading personal clipboard data.
  const source=fs.readFileSync(path.join(__dirname,'../ui/editor.js'),'utf8');
  const images=[],revoked=[],commits=[],messages=[],objects=[];
  const ctx={doc:{},MAX_PIXELS:4096,MIN_SIDE:1,tool:'',KinanImageDimensions:{imageDimensions},Uint8Array,
   Image:class { constructor(){this.naturalWidth=12;this.naturalHeight=7;images.push(this)} },
   URL:{createObjectURL(file){objects.push(file);return 'blob:fixture-'+objects.length},revokeObjectURL(url){revoked.push(url)}},
   picture:()=>({width:192,height:108}),seenBox:()=>({x:0,y:0,w:192,h:108}),
   commit(op){commits.push(op)},select(){},say(message){messages.push(message)}
  };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('function placeImage('),source.indexOf('function syncExportControls(')),ctx);
  const valid=Buffer.from(cases['kinan-good.gif'],'base64');
  const fileFor=bytes=>({type:'image/gif',size:bytes.length,arrayBuffer:async()=>bytes});
  const tooLarge=Buffer.from(valid);tooLarge.writeUInt16LE(10000,6);tooLarge.writeUInt16LE(10000,8);
  await ctx.readImageFile(fileFor(tooLarge));
  assert.deepEqual(messages.splice(0),['screenshotEditTooLarge']);
  assert.equal(images.length,0,'reject before allocating any image');
  const original=ctx.doc,file=fileFor(valid);
  await ctx.readImageFile(file);
  assert.equal(objects[0],file,'decode the same file by object URL, not a base64 copy');
  assert.equal(images[0].src,'blob:fixture-1');
  ctx.doc={};images[0].onload();
  assert.equal(commits.length,0,'a different document must not receive a late decode');
  assert.deepEqual(revoked,['blob:fixture-1']);
  ctx.doc=original;
  await ctx.readImageFile(file,{x:37,y:40});images[1].onload();
  assert.deepEqual([commits[0].x,commits[0].y,commits[0].x2,commits[0].y2],[31,36.5,43,43.5]);
  assert.deepEqual(revoked,['blob:fixture-1','blob:fixture-2']);
  await ctx.readImageFile(file);images[2].onerror();
  assert.deepEqual(revoked,['blob:fixture-1','blob:fixture-2','blob:fixture-3']);
  assert.deepEqual(messages,['editorImagePlaced','editorImageBad']);

  console.log('PASS editor metadata and local ingress: progressive/baseline JPEG, lossy/lossless/alpha WebP, GIF and BMP');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
