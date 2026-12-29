'use strict';
// Test files for the PDF editor checks, made on the spot (nothing binary is kept in the repository):
//   form.pdf    3 pages, Arabic labels, AcroForm text fields, check boxes, a radio group and a list
//   plain.pdf   3 pages of Arabic text and no fields («write anywhere»); each page names its number
//   locked.pdf  plain.pdf locked with the password 1234 (opens read-only in the editor)
// The Arabic labels are written with the editor's own writer (ui/pdf-editor/pdf-compose.js) and a font on this device.
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const PDFLib=require(path.join(root,'vendor/pdf/pdf-lib.min.js'));
const fontkit=require(path.join(root,'vendor/pdf/fontkit.umd.min.js'));
const bidi=require(path.join(root,'vendor/pdf/bidi.min.js'))();
const {createComposer}=require(path.join(root,'ui/pdf-editor/pdf-compose.js'));
const {createPdfFonts}=require(path.join(root,'electron/pdf/pdf-fonts.js'));

const PAGE_WORDS=['الصفحة الأولى','الصفحة الثانية','الصفحة الثالثة'];
function fontSetup(){
 const fonts=createPdfFonts(),list=fonts.list();
 const fam=list.families.find(f=>f.family===list.defaultFamily);
 if(!fam)throw new Error('no font with Arabic letters on this device');
 return {fonts,list,font:fam.regular,fontBold:fam.bold,fallbacks:list.fallbacks,loadFont:id=>fonts.fontBytes(id)};
}
const label=(f,text,x,y,size=12,extra={})=>({type:'text',text,x,y,w:extra.w??0,size,color:[0.1,0.1,0.1],align:extra.align||'start',font:f.font,fontBold:f.fontBold,bold:!!extra.bold});
async function makeFixtures(dir){
 fs.mkdirSync(dir,{recursive:true});
 const f=fontSetup(),composer=createComposer({PDFLib,fontkit,bidi});
 // form.pdf
 const doc=await PDFLib.PDFDocument.create();
 const pages=[doc.addPage([595.28,841.89]),doc.addPage([595.28,841.89]),doc.addPage([595.28,841.89])];
 const form=doc.getForm(),H=841.89,at=(y,h)=>H-y-h;
 const text=(name,page,x,y,w,h,opts={})=>{const t=form.createTextField(name);if(opts.multiline)t.enableMultiline();if(opts.required)t.enableRequired();t.addToPage(page,{x,y:at(y,h),width:w,height:h,borderWidth:1});return t};
 text('full_name',pages[0],60,170,475,24,{required:true});
 text('phone',pages[0],300,230,235,24,{required:true});
 text('company',pages[0],60,290,475,24);
 const savings=form.createCheckBox('savings');savings.addToPage(pages[0],{x:515,y:at(350,16),width:16,height:16});
 const current=form.createCheckBox('current');current.addToPage(pages[0],{x:385,y:at(350,16),width:16,height:16});
 const kind=form.createRadioGroup('kind');kind.addOptionToPage('personal',pages[0],{x:515,y:at(400,16),width:16,height:16});kind.addOptionToPage('business',pages[0],{x:385,y:at(400,16),width:16,height:16});
 const city=form.createDropdown('city');city.setOptions(['الرياض','جدة','الدمام']);city.addToPage(pages[0],{x:300,y:at(450,24),width:235,height:24});
 text('notes',pages[1],60,120,475,90,{multiline:true});
 const agree=form.createCheckBox('agree');agree.addToPage(pages[1],{x:515,y:at(240,16),width:16,height:16});
 const base=await doc.save({updateFieldAppearances:false});
 const formEdits={pages:[
  {src:0,items:[label(f,'نموذج فتح حساب',60,70,20,{w:475,align:'right',bold:true}),label(f,PAGE_WORDS[0],60,110,11,{w:475,align:'right'}),
   label(f,'الاسم الكامل',60,150,11,{w:475,align:'right'}),label(f,'رقم الجوال',300,210,11,{w:235,align:'right'}),
   label(f,'اسم الشركة',60,270,11,{w:475,align:'right'}),label(f,'حساب ادخار',300,350,11,{w:205,align:'right'}),label(f,'حساب جار',170,350,11,{w:205,align:'right'}),
   label(f,'فرد',300,400,11,{w:205,align:'right'}),label(f,'شركة',170,400,11,{w:205,align:'right'}),label(f,'المدينة',300,430,11,{w:235,align:'right'})]},
  {src:1,items:[label(f,PAGE_WORDS[1],60,70,14,{w:475,align:'right'}),label(f,'ملاحظات',60,100,11,{w:475,align:'right'}),label(f,'أوافق على الشروط',60,240,11,{w:445,align:'right'})]},
  {src:2,items:[label(f,PAGE_WORDS[2],60,70,14,{w:475,align:'right'}),label(f,'نهاية النموذج',60,110,11,{w:475,align:'right'})]}]};
 fs.writeFileSync(path.join(dir,'form.pdf'),await composer.build(base,formEdits,{loadFont:f.loadFont,fallbacks:f.fallbacks}));
 // plain.pdf
 const plain=await PDFLib.PDFDocument.create();
 for(let i=0;i<3;i++)plain.addPage([595.28,841.89]);
 const plainBase=await plain.save();
 const para='هذا نموذج مطبوع لا يحتوي على حقول قابلة للتعبئة، فيكتب الشخص فوق السطور.';
 const plainEdits={pages:[0,1,2].map(i=>({src:i,items:[label(f,PAGE_WORDS[i],60,70,18,{w:475,align:'right',bold:true}),label(f,para,60,120,12,{w:475,align:'right'}),
  label(f,'الاسم: ..............................',60,180,12,{w:475,align:'right'}),label(f,'التاريخ: ..............................',60,220,12,{w:475,align:'right'})]}))};
 const plainBytes=await composer.build(plainBase,plainEdits,{loadFont:f.loadFont,fallbacks:f.fallbacks});
 fs.writeFileSync(path.join(dir,'plain.pdf'),plainBytes);
 // locked.pdf
 const locked=await PDFLib.PDFDocument.load(plainBytes);
 locked.encrypt({userPassword:'1234',ownerPassword:'kinan-owner',permissions:{printing:'highResolution',modifying:false,copying:true}});
 fs.writeFileSync(path.join(dir,'locked.pdf'),await locked.save());
 return {dir,form:path.join(dir,'form.pdf'),plain:path.join(dir,'plain.pdf'),locked:path.join(dir,'locked.pdf'),font:f};
}
module.exports={makeFixtures,fontSetup,PAGE_WORDS};
if(require.main===module)makeFixtures(process.argv[2]||path.join(require('node:os').tmpdir(),'kinan-pdf-fixtures')).then(r=>console.log('fixtures in '+r.dir),e=>{console.error(e);process.exit(1)});
