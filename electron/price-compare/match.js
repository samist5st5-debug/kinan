'use strict';
// Is a listing at another store the same product the user watches? Same barcode is sure. Otherwise the brand and the
// model numbers must agree, every variant the two titles state (storage, volume, weight, pack count, colour, the
// pro/max/mini tier, the generation number) must be the same, and the remaining words must overlap enough. The answer
// is sure, likely (the panel asks the user to confirm) or reject. Arabic and English titles are compared after both
// are folded to one spelling: alef/taa marbuta/yaa forms, diacritics, Arabic-Indic digits, and the brand and product
// words Saudi stores write in either script.

const BRANDS=[
 ['apple','ابل','أبل','آبل','ابـل'],['samsung','سامسونج','سامسونغ','سامسونق'],['huawei','هواوي','هواوى'],['xiaomi','شاومي','شاومى','شياومي'],
 ['redmi','ريدمي'],['oppo','اوبو','أوبو'],['vivo','فيفو'],['honor','هونر','هونور','اونر'],['realme','ريلمي'],['nokia','نوكيا'],['google','جوجل','قوقل'],
 ['sony','سوني','سونى'],['lg','ال جي','إل جي'],['dell','ديل'],['hp','اتش بي','إتش بي','اچ بي'],['lenovo','لينوفو'],['asus','اسوس','أسوس'],['acer','ايسر','أيسر'],
 ['microsoft','مايكروسوفت'],['playstation','بلايستيشن','بلاي ستيشن'],['nintendo','نينتندو'],['anker','انكر','أنكر'],['jbl','جي بي ال'],['bose','بوز'],
 ['philips','فيليبس','فلبس'],['braun','براون'],['panasonic','باناسونيك'],['tefal','تيفال'],['kenwood','كينوود'],['dyson','دايسون'],['canon','كانون'],['nikon','نيكون'],
 ['bosch','بوش'],['dewalt','ديوالت','دي والت'],['stanley','ستانلي'],['black decker','بلاك اند ديكر','بلاك ديكر','بلاك +ديكر','black+decker','black & decker'],
 ['almarai','المراعي'],['nadec','نادك'],['alsafi','الصافي'],['puck','بوك'],['nestle','نستله','نستلة'],['nido','نيدو'],['kdd','كي دي دي'],['lipton','ليبتون'],
 ['nescafe','نسكافيه','نسكافية'],['pepsi','بيبسي'],['coca cola','كوكا كولا'],['al alali','العلالي'],['afia','عافية'],['herfy','هرفي'],['sunbulah','السنبلة'],
 ['panadol','بنادول','بانادول'],['adol','أدول','ادول'],['fevadol','فيفادول'],['brufen','بروفين'],['vicks','فيكس'],['centrum','سنتروم'],['cerave','سيرافي'],
 ['la roche posay','لاروش بوزيه','لا روش بوزيه'],['vichy','فيشي'],['nivea','نيفيا'],['dove','دوف'],['loreal','لوريال','لوريال باريس','l oreal paris','l oreal','loreal paris'],['maybelline','ميبيلين'],
 ['dior','ديور'],['chanel','شانيل'],['gucci','غوتشي','قوتشي'],['nike','نايك','نايكي'],['adidas','اديداس','أديداس'],['puma','بوما'],['new balance','نيو بالانس'],
 ['ikea','ايكيا','إيكيا'],['pampers','بامبرز'],['huggies','هاجيز','هجيز','هاغيز'],['molfix','مولفيكس','مولفكس'],['abu kass','ابو كاس','أبو كاس'],['baby joy','بيبي جوي'],['bambi','بامبي'],['sanita','سانيتا'],['fine','فاين'],['tide','تايد'],['ariel','اريال','أريال'],['persil','برسيل'],['clorox','كلوركس']
];
const WORDS=[
 ['iphone','ايفون','آيفون','أيفون','ايفون'],['ipad','ايباد','آيباد','أيباد'],['macbook','ماك بوك','ماكبوك'],['airpods','ايربودز','إيربودز','اير بودز'],['watch','ساعه','ساعة'],
 ['galaxy','جالكسي','جالاكسي','غالاكسي','جلاكسي'],['pro','برو'],['max','ماكس'],['plus','بلس'],['ultra','الترا','ألترا'],['mini','ميني'],['lite','لايت'],['air','اير','إير'],
 ['fold','فولد'],['flip','فليب'],['note','نوت'],['tab','تاب'],['buds','بودز'],['laptop','لابتوب','حاسب محمول','كمبيوتر محمول'],['phone','جوال','هاتف'],
 ['milk','حليب'],['laban','لبن'],['yogurt','زبادي'],['cheese','جبن','جبنه'],['water','مياه','ماء'],['juice','عصير'],['extra','اكسترا','إكسترا'],
 ['tablets','اقراص','أقراص','قرص','حبه','حبوب','tablet','tabs','caplets'],['capsules','كبسولات','كبسوله'],['syrup','شراب'],['cream','كريم'],['shampoo','شامبو'],
 ['full fat','كامل الدسم','full cream'],['low fat','قليل الدسم','lowfat'],['fat free','خالي الدسم','خاليالدسم','منزوع الدسم','skimmed','skim','fat-free','nonfat'],['long life','طويل الاجل','طويل الأجل','uht'],['fresh','طازج'],['black','اسود'],['white','ابيض'],['blue','ازرق'],['green','اخضر'],['red','احمر'],
 ['pink','وردي','زهري'],['silver','فضي'],['gold','ذهبي'],['gray','رمادي','grey'],['purple','بنفسجي'],['yellow','اصفر'],['titanium','تيتانيوم'],['natural','طبيعي','ناتشورال','ناتشرال'],
 ['midnight','ميدنايت'],['cream','قشطه','كريمه'],['mascara','ماسكرا'],['paris','باريس'],['drill','مثقاب','دريل'],['hammer','مطرقي','مطرقه'],['perfume','عطر'],
 ['powder','بودره','مجفف','بودرة'],['case','كفر','جراب','غطاء','حافظه','حافظة','cover','كفرات'],['charger','شاحن'],['cable','كابل','كيبل'],['protector','حمايه','لاصقه','واقي شاشه','واقي','screen protector'],['disc','القرص','قرص مدمج','دسك','ديسك','disk'],['digital','رقمي','الرقمي','ديجيتال'],['game','لعبه','لعبة','العاب','games'],['set','مجموعه','طقم','kit','bundle'],['keyboard','كيبورد','لوحه مفاتيح'],['mouse','ماوس'],['stylus','قلم'],['edition','نسخه','اصدار'],['slim','سليم'],
 ['diapers','حفاضات','حفاضه','حفاض','حفايض','حفاظات','حفاظه','حفاظ','diaper','nappy','nappies'],
 ['starlight','ستارلايت'],['orange','برتقالي'],['brown','بني'],['beige','بيج']
];
const COLORS=new Set(['black','white','blue','green','red','pink','silver','gold','gray','purple','yellow','titanium','midnight','starlight','orange','brown','beige']);
const TIERS=new Set(['pro','max','plus','ultra','mini','lite','air','fold','flip','fe','se','note','edge','neo','disc','digital']);
const STOP=new Set(['و','مع','من','في','على','الى','ل','ب','with','and','for','the','of','in','by','new','جديد','اصلي','original','الاصدار','نسخه','version','global','العالميه',
 'سعه','بسعه','ميجا','جامبو','ضخمه','اقتصاديه','اقتصادي','صندوق','عائليه','توفير','count','jumbo','mega','giant','economy','value','box','ذاكره','لون','باللون','عبوه','حجم','مقاس','size','color','colour','pack','pcs','قطعه','قطع','x','×','-','–','|','/','،',',','5g','4g','lte','wifi','dual','sim','esim',
 'smartphone','ذكي','الذكي','هاتف','جوال','phone','mobile','سماعه','سماعات','سماعة','headphones','earphones','earbuds','generation','facetime','فيس','تايم','يدعم','شبكه','الجيل','الخامس','الرابع']);

function foldArabic(value){
 return String(value==null?'':value)
  .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g,'').replace(/\u0640/g,'')
  .replace(/[أإآٱ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي')
  .replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/٫/g,'.').replace(/٬/g,',');
}
const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const fold=value=>foldArabic(value).toLowerCase();
// Aliases sorted longest first so "لوريال باريس" wins over "لوريال".
const ALIASES=[];
for(const [list,kind] of [[BRANDS,'brand'],[WORDS,'word']])for(const group of list){
 const canon=group[0];
 for(const alias of group)ALIASES.push({alias:fold(alias),canon,kind});
}
ALIASES.sort((a,b)=>b.alias.length-a.alias.length);
const BRAND_CANON=new Set(BRANDS.map(group=>group[0]));
// A product line that names its maker: a title with "iPhone" is Apple's even when it leaves the brand out.
const LINE_BRAND={iphone:'apple',ipad:'apple',macbook:'apple',airpods:'apple',galaxy:'samsung',playstation:'sony',pixel:'google',redmi:'xiaomi'};
function canonical(value){
 // Typographic hyphens are hyphens (USB‑C); an ordinal is its number ("2nd generation" is generation 2).
 let text=' '+fold(value).replace(/[\u2010-\u2015]/g,'-').replace(/(\d+)(?:st|nd|rd|th)(?![a-z])/g,'$1').replace(/[()[\]{}"'«»“”‘’!?؟:;]/g,' ').replace(/\s+/g,' ')+' ';
 for(const {alias,canon} of ALIASES){
  if(alias===canon&&/^[a-z ]+$/.test(alias))continue;
  // Arabic aliases may carry the definite article or a joined و/ب prefix.
  const re=/[\u0600-\u06ff]/.test(alias)?new RegExp('(^|[\\s،,/|-])(?:ال|و|ب|بال|وال)?'+escape(alias)+'(?=$|[\\s،,/|-])','g'):new RegExp('(^|[^a-z0-9])'+escape(alias)+'(?=$|[^a-z0-9])','g');
  text=text.replace(re,'$1'+canon+' ');
 }
 // Galaxy model letters written out in Arabic: "اس 24" is S24, "اي 55" is A55, "زد فولد" is Z Fold.
 text=text.replace(/(^|\s)(اس|اي|ايه|ام|زد|اكس)\s*(\d+)/g,(_,pre,letter,n)=>pre+({'اس':'s','اي':'a','ايه':'a','ام':'m','زد':'z','اكس':'x'})[letter]+n);
 text=text.replace(/(^|\s)([sazmx])\s+(\d{2})(?=\s|$)/g,'$1$2$3');
 return text.replace(/\s+/g,' ').trim();
}
// Units: everything to gb, ml, g, and a pack count. "6×170 جرام" is six packs of 170 g; "1.5 لتر" is 1500 ml.
const UNIT={
 tb:['tb','تيرابايت','تيرا بايت','تيرا'],gb:['gb','جيجابايت','جيجا بايت','جيجا','غيغابايت','قيقابايت','قيقا','جيجابايت'],
 l:['l','lt','ltr','liter','litre','liters','litres','لتر','ل','لترات'],ml:['ml','مل','ملل','مللتر','ملليلتر','مليلتر'],
 kg:['kg','kgs','كجم','كج','كغ','كلغ','كيلو','كيلوجرام','كيلوغرام'],g:['g','gm','gms','gr','grams','gram','جم','غ','جرام','غرام','جرامات','غرامات'],
 mg:['mg','ملغ','ملجم','مجم','مغ'],w:['w','watt','واط','وات'],mah:['mah','ملي امبير'],inch:['inch','in','"','بوصه','انش','إنش'],mm:['mm','ملم'],cm:['cm','سم']
};
const UNIT_RE=Object.entries(UNIT).map(([canon,list])=>[canon,new RegExp('(\\d+(?:[.,]\\d+)?)\\s*(?:'+list.map(u=>escape(fold(u))).sort((a,b)=>b.length-a.length).join('|')+')(?=$|[^a-z0-9\\u0621-\\u064a\\u0660-\\u0669])','g')]); // an Arabic comma after the unit ends it too ("2.5 كيلوجرام،")
function attributes(raw){
 const text=fold(raw).replace(/(\d),(\d{3})(?!\d)/g,'$1$2').replace(/(\d)\s*\+\s*(?=kg|kgs|كجم|كغ|كيلو)/g,'$1 ');
 const out={storage:[],ram:[],volume:[],weight:[],strength:[],watts:[],pack:null,count:null,size:[]};
 let rest=text;
 // RAM: "8gb ram", "رام 8 جيجا", "8gb + 256gb" (the smaller of a pair is RAM).
 for(const m of text.matchAll(/(\d+)\s*(?:gb|جيجا\S*|قيقا\S*)\s*(?:ram|رام|ذاكره عشوائيه)/g))out.ram.push(+m[1]);
 for(const m of text.matchAll(/(?:ram|رام)\s*:?\s*(\d+)\s*(?:gb|جيجا\S*|قيقا\S*)/g))if(+m[1]<=32)out.ram.push(+m[1]);
 for(const [canon,re] of UNIT_RE){
  for(const m of text.matchAll(re)){
   const n=parseFloat(m[1].replace(',','.'));
   if(!isFinite(n))continue;
   if(canon==='tb')out.storage.push(n*1024);
   else if(canon==='gb'){if(!out.ram.includes(n))out.storage.push(n)}
   else if(canon==='l')out.volume.push(Math.round(n*1000));
   else if(canon==='ml')out.volume.push(Math.round(n));
   else if(canon==='kg')out.weight.push(Math.round(n*1000));
   else if(canon==='g')out.weight.push(Math.round(n));
   else if(canon==='mg')out.strength.push(n);
   else if(canon==='w')out.watts.push(n);
   else if(canon==='inch'||canon==='cm'||canon==='mm')out.size.push(canon+n);
   rest=rest.replace(m[0],' ');
  }
 }
 // Pack count: "6×170", "x6", "pack of 6", "6 pcs", "6 حبات", "عبوه 6", "24 قرص" (a count of tablets is a pack size too).
 // Two kinds of count: a multipack (6×200 مل, pack of 6, عبوه 6) is another product than one unit, so a pack on one side
 // only is a clash; a content count (24 قرص, 58 count, 6 pcs) is often left out of a store's title, so a count on one
 // side only makes the match likely (asked) rather than wrong, and two different counts still clash.
 const packs=[],counts=[];
 for(const m of text.matchAll(/(\d+)\s*[x×*]\s*\d/g))packs.push(+m[1]);
 for(const m of text.matchAll(/(?:^|\s)[x×]\s*(\d+)(?!\d|\s*(?:مل|ml|g|جم|جرام|غرام|l|لتر))/g))packs.push(+m[1]);
 // "Jumbo Pack 58": a pack-size word before Pack makes the number the diapers inside, not 58 packs.
 for(const m of text.matchAll(/(?:jumbo|mega|giant|economy|value|family|super|big)\s+pack\s*(?:of\s*)?(\d+)/g))counts.push(+m[1]);
 for(const m of text.matchAll(/(?<!(?:jumbo|mega|giant|economy|value|family|super|big)\s)(?:pack of|pack|عبوه|عبوات|علبه|كرتون|set of)\s*(?:من\s*)?(\d+)(?!\d|\s*(?:count|ct|pcs|pieces|diapers?|nappies|wipes|tablets?|capsules?|حفاض|حفايض|حفاظ|حبه|قطع|قطعه|قرص|اقراص|كلوت|منديل))/g))packs.push(+m[1]);
 // "6 عبوة ضخمة" is size 6 in a big pack, not six packs: a single pack/عبوة followed by a size word is no multipack.
 for(const m of text.matchAll(/(\d+)\s*(?:(?:packs|عبوات|اكياس|كيس)|(?:pack|عبوه)(?!\s*(?:ضخمه|ميجا|جامبو|اقتصاديه|اقتصادي|كبيره|صغيره|عائليه|توفير|jumbo|mega|giant|economy|value|large|big)))(?![a-z])/g))packs.push(+m[1]);
 for(const m of text.matchAll(/(\d+)\s*(?:pcs|pieces|piece|count|ct|diapers|diaper|nappies|wipes|حبات|حبه|قطع|قطعه|اقراص|قرص|tablets|tabs|caplets|capsules|كبسوله|كبسولات|رول|لفات|حفاض|حفاضات|منديل)(?![a-z])/g))counts.push(+m[1]);
 // A diaper's kg range (9-14 kg, 15+ kg) is its size, not a weight: stores print other ranges for one size.
 if(DIAPER.test(text))out.weight=[];
 if(packs.length)out.pack=Math.max(...packs);
 if(counts.length)out.count=Math.max(...counts);
 // A pair like 8gb/256gb or "256 + 8": the smaller is RAM when both are stated as gb.
 if(out.storage.length>1&&!out.ram.length){const sorted=[...new Set(out.storage)].sort((a,b)=>a-b);if(sorted.length===2&&sorted[0]<=24&&sorted[1]>=64){out.ram.push(sorted[0]);out.storage=[sorted[1]]}}
 return{...out,rest};
}
// Anchored so "للحفاظ على" (to preserve) is not a diaper; bare حفاظ is left out because "الحفاظ" means preserving.
const DIAPER=/(?:^|[\s(])(?:ال|و|ب|بال|وال)?(?:حفاض|حفايض|حفاظات|حفاظه|كلوت)|diaper|napp/;
const DIAPER_NOISE=['كبير','جدا','صغير','وسط','متوسط','للاطفال','اطفال','large','medium','small','newborn'];
const UNIT_WORDS=new Set(Object.values(UNIT).flat().map(u=>fold(u)));
const ACCESSORY=new Set(['keyboard','mouse','stylus','game','case','cover','charger','cable','protector','strap','adapter','holder','stand','skin','sleeve','pouch','mount','refill','replacement','spare']);
// Refurbished, renewed, used or open-box stock is a different offer from a new one.
// Fat level (milk, laban, cheese): full, low and fat-free are different products.
const FAT=[['free',/fat free/],['low',/low fat/],['full',/full fat/]];
const fatOf=text=>{for(const [level,re] of FAT)if(re.test(text))return level;return ''};
// What the product is: two titles that each name a kind of product (milk, yogurt, a case, a charger) must share one.
const TYPES=new Set(['milk','laban','yogurt','cheese','juice','water','cream','shampoo','syrup','tablets','capsules','perfume','mascara','powder','case','charger','cable','protector','drill','hammer']);
// A bundle ("bread + milk") is not the single product.
const BUNDLE=/\s\+\s+[^\d\s]/;
const CONDITION=/(^|[^a-z])(refurbished|renewed|used|open box|pre-?owned|grade [abc])([^a-z]|$)|مجدد|مستعمل|مستخدم|درجه [ابج](\s|$)/;
const scriptOf=set=>{let ar=0,la=0;for(const w of set){if(/[\u0600-\u06ff]/.test(w))ar++;else la++}return ar>la?'ar':la>ar?'la':'mixed'};
function tokens(raw){
 const text=canonical(raw).replace(/(\d)\s*[x×*]\s*(\d)/g,'$1 × $2');
 return text.split(/[\s،,/|+&()]+/).map(t=>t.replace(/^[-–.]+|[-–.]+$/g,'')).filter(t=>t&&!STOP.has(t)&&!UNIT_WORDS.has(t)&&t.length>0&&!/^\d+(?:[.,]\d+)?-\d+(?:[.,]\d+)?$/.test(t));
}
// A model code mixes letters and digits ("sm-s921b", "mtml3aha", "bmp04-10"), or is a long number that is not a unit.
const isModel=token=>/[a-z]/.test(token)&&/\d/.test(token)&&token.length>=4&&!/^\d+(gb|tb|ml|l|g|kg|mg|w|mah|mm|cm)$/.test(token);
const modelKey=token=>token.replace(/[^a-z0-9]/g,'');
function profile(product){
 const title=String(product.title||'');
 const used=CONDITION.test(fold(title));
 const fat=fatOf(canonical(title));
 const bundle=BUNDLE.test(fold(title));
 const attrs=attributes(title+' '+(product.variant||''));
 const toks=tokens(title);
 const words=new Set(),numbers=new Set(),models=new Set(),colors=new Set(),tiers=new Set();
 for(const raw of toks){
  const t=raw.toLowerCase();
  if(COLORS.has(t)){colors.add(t);continue}
  if(TIERS.has(t))tiers.add(t);
  if(isModel(t)){models.add(modelKey(t));continue}
  if(/^\d+(?:\.\d+)?$/.test(t)){numbers.add(t);continue}
  if(/^\d+(?:\.\d+)?[a-z\u0600-\u06ff]+$/.test(t))continue;
  if(t.length>=2)words.add(t);
 }
 for(const value of [product.mpn,product.model])if(value){const key=modelKey(fold(value));if(key.length>=4&&/\d/.test(key))models.add(key)}
 let brand=product.brand?canonical(product.brand).split(' ').filter(Boolean).join(' '):'';
 if(!BRAND_CANON.has(brand)){
  const known=[...BRAND_CANON].find(b=>(' '+canonical(title)+' ').includes(' '+b+' '));
  if(known)brand=known;
 }
 if(brand)for(const part of brand.split(' '))words.delete(part);
 // Diaper stores describe the same size with different words (كبير جدا / ضخمة / للأطفال): none names the product line.
 if(DIAPER.test(fold(title)))for(const w of DIAPER_NOISE)words.delete(w);
 // Numbers that are part of a unit are not generation numbers.
 for(const n of [...attrs.storage,...attrs.ram,...attrs.volume,...attrs.weight,...attrs.strength,...attrs.watts])numbers.delete(String(n));
 for(const m of fold(title).replace(/(\d)\s*\+\s*(?=kg|kgs|كجم|كغ|كيلو)/g,'$1 ').matchAll(/(\d+(?:[.,]\d+)?)\s*(?:[a-z\u0600-\u06ff]+)/g))if(attrs.rest.indexOf(m[0])<0)numbers.delete(m[1].replace(',','.'));
 if(attrs.pack)numbers.delete(String(attrs.pack));
 if(attrs.count)numbers.delete(String(attrs.count));
 // An accessory names itself before the product it fits ("Spigen case for iPhone 15"); a product that comes with one
 // names it after "with"/"مع" ("AirPods Pro with MagSafe Case"), which does not make it an accessory.
 const head=fold(title).replace(/^\s*[(\[][^)\]]*[)\]]\s*/,'').split(/\s(?:with|مع|includes?|يشمل|\+)\s|[(\[]/)[0];
 const headTokens=tokens(head);
 const accessory=headTokens.some(w=>ACCESSORY.has(w));
 // The words that name the product line: the head's, without what comes with it.
 const headWords=new Set(headTokens.map(t=>t.toLowerCase()).filter(t=>words.has(t)));
 return{title,brand,words,headWords,numbers,models,colors,tiers,attrs,used,fat,bundle,accessory,gtin:normalizeGtin(product.gtin)};
}
function normalizeGtin(value){
 const digits=fold(value).replace(/\D/g,'');
 if(digits.length<8||digits.length>14)return '';
 return digits.replace(/^0+/,'');
}
const sameSet=(a,b)=>a.length===b.length&&a.every(v=>b.includes(v));
const uniq=list=>[...new Set(list)];
// Conflicts that make two listings different products, whatever else they share.
function conflicts(a,b){
 const out=[];
 if(a.used!==b.used)out.push('condition');
 if(a.fat&&b.fat&&a.fat!==b.fat)out.push('fat');
 if(a.bundle!==b.bundle)out.push('bundle');
 const typesA=[...a.words].filter(w=>TYPES.has(w)),typesB=[...b.words].filter(w=>TYPES.has(w));
 if(typesA.length&&typesB.length&&!typesA.some(w=>typesB.includes(w)))out.push('type');
 const both=(x,y)=>x.length&&y.length;
 const big=list=>Math.max(...list);
 if(both(a.attrs.storage,b.attrs.storage)&&big(a.attrs.storage)!==big(b.attrs.storage))out.push('storage');
 if(both(a.attrs.ram,b.attrs.ram)&&!sameSet(uniq(a.attrs.ram),uniq(b.attrs.ram)))out.push('ram');
 if(both(a.attrs.volume,b.attrs.volume)&&!uniq(a.attrs.volume).some(v=>b.attrs.volume.includes(v)))out.push('volume');
 if(both(a.attrs.weight,b.attrs.weight)&&!uniq(a.attrs.weight).some(v=>b.attrs.weight.includes(v)))out.push('weight');
 if(both(a.attrs.strength,b.attrs.strength)&&!uniq(a.attrs.strength).some(v=>b.attrs.strength.includes(v)))out.push('strength');
 if(both(a.attrs.size,b.attrs.size)&&!uniq(a.attrs.size).some(v=>b.attrs.size.includes(v)))out.push('size');
 if((a.attrs.pack||1)!==(b.attrs.pack||1)&&(a.attrs.pack||b.attrs.pack))out.push('pack');
 else if(a.attrs.count&&b.attrs.count&&a.attrs.count!==b.attrs.count)out.push('pack');
 if(a.colors.size&&b.colors.size&&![...a.colors].some(c=>b.colors.has(c)))out.push('color');
 const tierA=[...a.tiers].sort().join(','),tierB=[...b.tiers].sort().join(',');
 if(tierA!==tierB)out.push('tier');
 if(a.numbers.size&&b.numbers.size&&![...a.numbers].some(n=>b.numbers.has(n)))out.push('generation');
 else if(a.numbers.size&&b.numbers.size&&!sameSet([...a.numbers],[...b.numbers])){
  const small=n=>[...n].filter(v=>+v<100);
  if(!sameSet(small(a.numbers),small(b.numbers)))out.push('generation');
 }
 // A short series code (S24, A55, M3) is a generation: the same letters with another number is another product.
 const series=p=>{const out=new Map();for(const w of p.words){const m=w.match(/^([a-z]{1,2})(\d{1,3})$/);if(m)out.set(m[1],m[2])}return out};
 {const sa=series(a),sb=series(b);if([...sa].some(([letter,n])=>sb.has(letter)&&sb.get(letter)!==n))out.push('generation')}
 if(a.models.size&&b.models.size&&![...a.models].some(m=>[...b.models].some(n=>n===m||(m.length>=6&&n.length>=6&&(n.startsWith(m)||m.startsWith(n))))))out.push('model');
 if(a.brand&&b.brand&&!sameBrandOf(a.brand,b.brand))out.push('brand');
 if(a.accessory!==b.accessory)out.push('accessory');
 // A set or kit is not the one product in it.
 if(a.words.has('set')!==b.words.has('set'))out.push('bundle');
 // Liquid (ml, litres) against a weight (g, kg) is another form of the product: fresh milk is not milk powder.
 const liquid=p=>p.attrs.volume.length&&!p.attrs.weight.length,solid=p=>p.attrs.weight.length&&!p.attrs.volume.length;
 if(liquid(a)&&solid(b)||solid(a)&&liquid(b))out.push('form');
 // Same language, and each title has its own product word the other lacks (laban vs milk, Advance vs Extra).
 if(scriptOf(a.words)===scriptOf(b.words)&&scriptOf(a.words)!=='mixed'){
 const script=scriptOf(a.words),inScript=w=>(/[\u0600-\u06ff]/.test(w)?'ar':'la')===script;
  // Only the product-line words of the head, and only those written in the titles' shared script, can disagree.
  const onlyA=[...a.headWords].filter(w=>inScript(w)&&!b.words.has(w)),onlyB=[...b.headWords].filter(w=>inScript(w)&&!a.words.has(w));
  const sharedModel=[...a.models].some(m=>b.models.has(m));
  if(onlyA.length&&onlyB.length&&similarity(a,b)<0.7&&!sharedModel)out.push('line');
 }
 return out;
}
// A word's consonant skeleton, the same for its Arabic and Latin spellings: يوجرين and ugreen are both "grn",
// نيكسود and nexode both "nksd". Vowels and the letters Arabic writes for them (ا و ي ع) drop out; letters a store may
// write either way share one class (ج/ق/غ/g/j, ك/k/c/q, س/ص/ش/s, ف/f/v, ب/b/p).
const AR_SKELETON={'ب':'b','ت':'t','ث':'s','ج':'g','ح':'h','خ':'k','د':'d','ذ':'z','ر':'r','ز':'z','س':'s','ش':'s','ص':'s','ض':'d','ط':'t',
 'ظ':'z','غ':'g','ف':'f','ق':'g','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','پ':'b','چ':'g','ڤ':'f','گ':'g'};
function skeleton(word){
 const w=fold(word);
 if(/[\u0600-\u06ff]/.test(w)){
  let text=w.replace(/^(?:وال|بال|ال)(?=\S{3})/,'').replace(/ه$/,'');
  return [...text].map(ch=>AR_SKELETON[ch]||'').join('').replace(/(.)\1+/g,'$1');
 }
 return w.replace(/[^a-z]/g,'').replace(/ph/g,'f').replace(/sh|ch/g,'s').replace(/th/g,'t').replace(/kh/g,'k').replace(/gh/g,'g').replace(/ck/g,'k')
  .replace(/c(?=[eiy])/g,'s').replace(/x/g,'ks').replace(/[cq]/g,'k').replace(/j/g,'g').replace(/v/g,'f').replace(/p/g,'b')
  .replace(/h(?![aeiou])/g,'').replace(/[aeiouyw]/g,'').replace(/(.)\1+/g,'$1');
}
const crossScript=(x,y)=>/[\u0600-\u06ff]/.test(x)!==/[\u0600-\u06ff]/.test(y);
// One word in two scripts: their skeletons agree and are long enough to mean something.
function sameAcross(x,y){
 if(!crossScript(x,y))return false;
 const sx=skeleton(x),sy=skeleton(y);
 return sx.length>=3&&sx===sy;
}
// Brands outside the alias list (UGREEN, Baseus...) still agree across scripts by their skeleton.
// "Abu Kass" and "ابو كاس": each part is too short for sameAcross, the whole name is not.
function wholeAcross(x,y){
 if(!crossScript(x,y))return false;
 const sx=skeleton(x.replace(/\s/g,'')),sy=skeleton(y.replace(/\s/g,''));
 return sx.length>=3&&sx===sy;
}
function sameBrandOf(x,y){
 if(!x||!y)return false;
 if(x===y)return true;
 const px=x.split(' '),py=y.split(' ');
 return px.length===py.length&&px.every((part,i)=>part===py[i]||sameAcross(part,py[i]))||wholeAcross(x,y);
}
// Does a title name this brand (written either way)?
function brandInTitle(brand,title){
 if(!brand)return false;
 const words=canonical(title).split(' ');
 const parts=brand.split(' ');
 return parts.every(part=>words.some(word=>word===part||sameAcross(word,part)));
}
function similarity(a,b){
 const A=a.words,B=b.words;
 if(!A.size||!B.size)return 0;
 let shared=0;
 for(const w of A)if(B.has(w)||[...B].some(x=>x.length>=4&&w.length>=4&&(x.startsWith(w)||w.startsWith(x))||sameAcross(w,x)))shared++;
 return shared/Math.min(A.size,B.size)*0.6+shared/Math.max(A.size,B.size)*0.4;
}
// source: the watched product's identity {title, brand, gtin, mpn, model}; offer: a store listing.
function match(source,offer){
 const a=profile(source),b=profile(offer);
 if(a.gtin&&b.gtin&&a.gtin===b.gtin)return{match:'sure',score:1,reason:'gtin'};
 const clash=conflicts(a,b);
 if(clash.length)return{match:'reject',score:0,reason:clash.join(',')};
 const sim=similarity(a,b);
 const sharedModel=a.models.size&&b.models.size&&[...a.models].some(m=>b.models.has(m));
 // The brand agrees when both name it (in either script), or when one side's brand is written in the other's title.
 const implied=p=>[...p.words].map(w=>LINE_BRAND[w]).find(Boolean)||'';
 const sameBrand=a.brand&&b.brand?sameBrandOf(a.brand,b.brand):a.brand?brandInTitle(a.brand,offer.title)||implied(b)===a.brand:b.brand?brandInTitle(b.brand,source.title)||implied(a)===b.brand:false;
 const brandUnknown=!a.brand||!b.brand;
 // A brand the alias list knows (Panadol, Almarai...) that the other title does not name in any script is another
 // maker's product ("Alka-Seltzer Extra Strength" for "بنادول اكسترا").
 if(a.brand&&!b.brand&&BRAND_CANON.has(a.brand)&&!sameBrand)return{match:'reject',score:0,reason:'brand'};
 if(b.brand&&!a.brand&&BRAND_CANON.has(b.brand)&&!sameBrand)return{match:'reject',score:0,reason:'brand'};
 const sharedNumbers=a.numbers.size&&[...a.numbers].every(n=>b.numbers.has(n))&&b.numbers.size===a.numbers.size;
 let score=sim;
 if(sameBrand)score+=0.15;
 if(sharedModel)score+=0.35;
 if(sharedNumbers)score+=0.1;
 if(a.attrs.storage.length&&b.attrs.storage.length)score+=0.05;
 if((a.attrs.volume.length&&b.attrs.volume.length)||(a.attrs.weight.length&&b.attrs.weight.length))score+=0.05;
 // A stated variant on one side only (256 GB here, nothing there) is never sure.
 const oneSided=['storage','volume','weight','strength'].some(k=>!!a.attrs[k].length!==!!b.attrs[k].length)||(!!a.colors.size!==!!b.colors.size&&(a.colors.size||b.colors.size))||
  (!!a.attrs.count!==!!b.attrs.count);
 // Different barcodes for one product happen (regional editions), but then it is never sure on words alone.
 const gtinDiffers=a.gtin&&b.gtin&&a.gtin!==b.gtin;
 score=Math.min(1,Math.round(score*100)/100);
 if(!brandUnknown&&!sameBrand)return{match:'reject',score:0,reason:'brand'};
 // No brand known for the product (most grocery pages): an Arabic title's first word is usually the brand ("ساديا" vs
 // "وفرة صدور دجاج طرية 2 كيلو"), so the other title must contain it. Only when both titles are Arabic, so a
 // cross-language pair is never judged by it.
 const lead=fold(String(source.title||'').trim().split(/\s+/)[0]||'');
 if(!a.brand&&/^[\u0600-\u06FF]{3,}$/.test(lead)&&/^[\u0600-\u06FF]/.test(String(offer.title||'').trim())&&
  !fold(String(offer.title||'')).split(/\s+/).includes(lead))return{match:'reject',score:0,reason:'brand'};
 const longModel=sharedModel&&[...a.models].some(m=>b.models.has(m)&&m.length>=6);
 const storageOneSided=['storage','volume','weight','strength'].some(k=>!!a.attrs[k].length!==!!b.attrs[k].length);
 if(sharedModel&&(sameBrand||longModel&&brandUnknown)&&!storageOneSided&&!gtinDiffers)return{match:'sure',score:Math.max(score,0.9),reason:'model'};
 // A likely match must still carry most of what names the product here: "بانادول اكسترا" is not "بانادول مزيل
 // المفاصل", a Wolverine game is not the console. Only the words the other title could have written are counted (an
 // Arabic word is not expected in an English title).
 {
  const latinB=scriptOf(b.words)==='la',arabicB=scriptOf(b.words)==='ar';
  const want=[...a.headWords].filter(w=>!TIERS.has(w)&&!TYPES.has(w)&&(latinB?!/[\u0600-\u06ff]/.test(w):arabicB?true:true));
  const has=w=>b.words.has(w)||[...b.words].some(x=>x.length>=4&&w.length>=4&&(x.startsWith(w)||w.startsWith(x))||sameAcross(w,x));
  if(want.length>=1&&want.filter(has).length/want.length<0.5&&!sharedModel)return{match:'reject',score,reason:'weak'};
 }
 // Arabic title against an English one: the words cannot be compared, so the brand and every stated variant decide,
 // and the answer is at most likely.
 const cross=scriptOf(a.words)!==scriptOf(b.words)&&scriptOf(a.words)!=='mixed'&&scriptOf(b.words)!=='mixed';
 const agreed=['storage','volume','weight','strength'].some(k=>a.attrs[k].length&&b.attrs[k].length)||(a.attrs.pack&&b.attrs.pack)||(a.attrs.count&&b.attrs.count)||sharedNumbers||(a.colors.size&&b.colors.size);
 if(cross&&sameBrand&&agreed&&sim<0.5)return{match:'likely',score:Math.max(score,0.6),reason:'cross-language'};
 if(score>=0.85&&sameBrand&&!oneSided&&!gtinDiffers&&(sharedNumbers||!a.numbers.size))return{match:'sure',score,reason:'title'};
 if(score>=0.5&&(sameBrand||brandUnknown&&sim>=0.6))return{match:'likely',score,reason:oneSided?'variant-missing':gtinDiffers?'gtin-differs':'title'};
 return{match:'reject',score,reason:'weak'};
}
// Search words for a product: barcode, then brand + model code, then a short cleaned title.
function queries(identity){
 const out=[];
 const gtin=normalizeGtin(identity.gtin||identity.searchGtin);
 if(gtin)out.push({kind:'gtin',q:String(identity.gtin||identity.searchGtin).replace(/\D/g,'')});
 const p=profile(identity);
 const model=String(identity.mpn||identity.model||identity.searchMpn||'').trim();
 if(model&&/\d/.test(model)&&model.length>=4)out.push({kind:'model',q:[identity.brand||p.brand,model].filter(Boolean).join(' ')});
 const words=String(identity.title||'').replace(/[()[\]{}|،,؛:«»"']/g,' ').replace(/\s[-–]\s.*$/,'').split(/\s+/).filter(Boolean);
 const short=words.filter(w=>!STOP.has(fold(w))).slice(0,8).join(' ');
 if(short)out.push({kind:'title',q:short});
 // Shops that need every word (Danube's index) find nothing for "ساديا صدور دجاج طرية 2 كج": the name alone, without sizes.
 // A generation number stays ("ايفون 16 برو ماكس"); a number followed by a unit ("256 جيجابايت") or joined to one goes.
 const name=words.filter((w,i)=>{
  const f=fold(w);
  if(STOP.has(f)||UNIT_WORDS.has(f))return false;
  if(/^\d{1,3}$/.test(f))return !UNIT_WORDS.has(fold(words[i+1]||''))&&+f<100;
  return !/\d/.test(f);
 }).slice(0,5).join(' ');
 // The same product's name as another store wrote it in the other language (found on the way, see index.js), so
 // catalogues in that language find it too.
 const alt=String(identity.altTitle||'').replace(/[()[\]{}|،,؛:«»"']/g,' ').split(/\s+/).filter(w=>w&&!STOP.has(fold(w))).slice(0,7).join(' ');
 if(alt)out.push({kind:'alt',q:alt});
 if(name.split(' ').length>=2)out.push({kind:'name',q:name});
 const seen=new Set();
 return out.filter(entry=>{const key=fold(entry.q);if(!key||seen.has(key))return false;seen.add(key);return true});
}
module.exports={match,queries,profile,attributes,canonical,fold,conflicts};
