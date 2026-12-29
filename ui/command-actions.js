(function(root){
'use strict';
// Command bar, phase two: everything in KINAN that is not a tab or a window. One registry, read by
// command-parser.js, so a feature is reachable from the bar by adding one row here:
//   FEATURES  switches (on / off / toggle): VPN, ad blocker, video skip, floating browser, Hark, ...
//   THEMES, LANGUAGES, ZOOM, SCREENSHOT, CLEAR    fixed choices
//   SYNONYMS  extra Arabic words for things the shell already names itself
// Things the shell already names are not listed here, they arrive in ctx.catalog from their own source of truth:
// every shortcut command (ui/shortcuts.js labels), every settings section (kex.sections()), every toolbar button
// and every accent color. A new one of those is reachable from the bar the day it is added; a new switch or
// service needs a FEATURES row, and scripts/command-coverage-qa.js fails until it has one.
// Data only: the parser normalises every phrase once when it loads this table.
const ON=['شغل','شغلي','فعل','فعلي','ابدا','وصل','اتصل','افتح','اظهر','ورني','turn on','switch on','enable','start','connect','activate','show'];
const OFF=['اطفي','اطف','طفي','اوقف','وقف','عطل','افصل','سكر','اقفل','قفل','الغ','الغي','اخف','اخفي','turn off','switch off','disable','stop','disconnect','deactivate','hide'];
const TOGGLE=['بدل','غير حاله','toggle'];
const OPEN=['افتح','اعرض','ورني','روح','انتقل الى','اذهب الى','open','show','go to'];

// id: what the shell runs (app-commands.js runFeature). settings: the section a bare mention opens.
const FEATURES=[
 {id:'fastDownloadEnabled',settings:'downloads',names:['التنزيل السريع','تنزيل سريع','fast download','multiple connections']},
 {id:'linkPrefetchEnabled',settings:'performance',names:['التحميل المسبق للروابط','تحميل الروابط مسبقا','التحميل المسبق','link prefetch','prefetch links','prefetch on hover']},
 {id:'networkDiagnostics',settings:'system',names:['تشخيص الشبكه','فحص الشبكه','لماذا لا يفتح الموقع','network diagnostics','diagnose network','why wont the site open']},
 {id:'vpn',settings:'vpn',names:['الشبكه الخاصه','شبكه خاصه','الشبكه الافتراضيه','الاتصال المشفر','vpn','في بي ان','الفي بي ان','الفيبي ان','وارب','warp','البروكسي','proxy']},
 {id:'adblock',settings:'extensions',site:true,names:['مانع الاعلانات','المانع','حاجب الاعلانات','الحاجب','حجب الاعلانات','adblock','ad blocker','ad block','blocker']},
 {id:'videoSkip',settings:'extensions',names:['تخطي المقاطع','تخطي مقاطع الفيديو','تخطي الاعلانات','تخطي اعلانات الفيديو','التخطي','video skip','sponsorblock','skip segments']},
 // The two gradient switches of Customize → Colors (look.accentGradient / loadingGradient).
 {id:'accentGradient',settings:'appearance',names:['تدرج الازرار','تدرج الالوان','تدرج المفاتيح','الازرار المتدرجه','button gradient','accent gradient','gradient buttons']},
 {id:'loadingGradient',settings:'appearance',names:['تدرج التحميل','تدرج شريط التحميل','تدرج شريط التقدم','loading gradient','loading bar gradient','progress gradient']},
 {id:'homeGradient',settings:'appearance',names:['لوني خلفيه الرئيسيه','طبق لوني خلفيه الرئيسيه','لوني الرئيسيه','تدرج الرئيسيه','my colour on home','my color on home','home gradient']},
 {id:'floating',settings:'floating',names:['المتصفح العائم','العائم','الشريط العائم','floating browser','floating']},
 {id:'hark',names:['هارك','hark']},
 {id:'bookmarkBar',names:['شريط المفضله','شريط العلامات','bookmarks bar','bookmark bar']},
 {id:'weatherCity',names:['اختر المدينه','مدينه الطقس','تغيير المدينه','مكان الطقس','weather city','choose city']},
 {id:'showHints',settings:'appearance',names:['التلميحات','تلميحات الازرار','اظهار التلميحات','tooltips','hints','tips']},
 {id:'reducedMotion',settings:'accessibility',names:['تقليل الحركه','تقليل تاثيرات الحركه','الحركه','reduced motion','reduce motion','animations']},
 {id:'highContrast',settings:'accessibility',names:['التباين العالي','تباين عالي','high contrast']},
 {id:'autoUpdate',settings:'system',names:['التحديث التلقائي','التحديثات التلقائيه','تحديث تلقائي','تنزيل التحديثات تلقائيا','auto update','automatic updates','auto-update']},
 {id:'httpsFirst',settings:'privacy',names:['الاتصال الامن اولا','الاتصال الامن','الاتصال المشفر اولا','https اولا','https first','https only']},
 {id:'stripTracking',settings:'privacy',names:['ازالة التتبع من الروابط','ازالة التتبع','حذف التتبع من الروابط','معرفات التتبع','remove tracking','strip tracking','tracking parameters','utm']},
 {id:'downloadScan',settings:'downloads',names:['فحص التنزيلات','فحص الملفات','فحص الفيروسات','مكافح الفيروسات','ديفندر','defender','download scan','scan downloads','antivirus']},
 {id:'setup',names:['الاعداد الاول','اعداد كنان','نافذه الاعداد','setup','first run setup']}
];
// Detach the account the current tab shows from its site tab. Whole phrases only, checked before the switches: «افصل»
// alone turns things off.
const DETACH_ACCOUNT=['فصل الحساب','افصل الحساب','فصل هذا الحساب','افصل هذا الحساب','فصل الحساب عن المجموعه','افصل الحساب عن المجموعه','فك الحساب','detach account','detach this account','detach the account','separate this account'];
const THEMES=[
 // Dark tones first: "dark gray" must not stop at the plain dark theme. Each keeps the dark theme and sets look.darkTone.
 {theme:'midnight',darkTone:'dim',names:['الداكن الخفيف','داكن خفيف','الوضع الداكن الخفيف','الداكن الهادئ','dim dark','dim mode','dim']},
 {theme:'midnight',darkTone:'gray',names:['الرمادي الداكن','رمادي داكن','الداكن الرمادي','داكن رمادي','الوضع الرمادي','dark gray','dark grey','gray dark','charcoal']},
 {theme:'midnight',darkTone:'standard',names:['الداكن العميق','داكن عميق','الاسود','اسود','الوضع الاسود','deep dark','black mode','black']},
 {theme:'midnight',names:['الوضع الداكن','الوضع الليلي','الثيم الداكن','السمه الداكنه','الداكن','الليلي','داكن','ليلي','dark mode','dark theme','dark']},
 {theme:'soft',names:['الوضع الفاتح','الوضع النهاري','الثيم الفاتح','السمه الفاتحه','الفاتح','النهاري','فاتح','نهاري','light mode','light theme','light']},
 {theme:'system',names:['حسب الجهاز','حسب النظام','ثيم الجهاز','سمه الجهاز','مثل الجهاز','system theme','follow system','system']}
];
const LANGUAGES=[{code:'en',names:['الانجليزيه','الانجليزي','انجليزي','انقليزي','english']},{code:'ar',names:['العربيه','العربي','عربي','arabic']}];
const ZOOM=[
 {id:'zoomIn',names:['كبر الصفحه','كبر الخط','كبر','تكبير','zoom in','bigger','larger text']},
 {id:'zoomOut',names:['صغر الصفحه','صغر الخط','صغر','تصغير','zoom out','smaller']},
 {id:'zoomReset',names:['الحجم الطبيعي','حجم طبيعي','ارجع الحجم','اعد الحجم','reset zoom','actual size']}
];
const SCREENSHOT=[
 {mode:'history',names:['سجل اللقطات','اخر اللقطات','لقطاتي','screenshot history','recent screenshots','last screenshots']},
 {mode:'video',names:['سجل فيديو','سجل الصفحه','سجل الشاشه','تسجيل فيديو','تسجيل الشاشه','صور فيديو','record video','record the page','record screen','record']},
 {mode:'full',names:['صور الصفحه كامله','صور الصفحه كلها','لقطه للصفحه كامله','لقطه كامله','full screenshot','full page screenshot','screenshot full page','capture full page']},
 {mode:'region',names:['صور جزء','صور منطقه','لقطه لجزء','لقطه لمنطقه','region screenshot','screenshot region','capture region','capture area']},
 {mode:'visible',names:['صور الصفحه','صور الشاشه','صوره للصفحه','لقطه شاشه','لقطه','خذ لقطه','التقط الشاشه','التقط صوره','screenshot','take a screenshot','capture']}
];
const CLEAR=[
 {preset:'history',names:['امسح السجل','احذف السجل','امسح سجل التصفح','امسح بيانات التصفح','clear history','clear browsing data','delete history']},
 {preset:'cache',names:['امسح الكاش','امسح الذاكره المؤقته','clear cache']},
 {preset:'cookies',names:['امسح الكوكيز','احذف الكوكيز','امسح ملفات تعريف الارتباط','clear cookies']}
];
// Extra words for names the shell supplies (shortcut ids, settings sections, toolbar ids).
const SYNONYMS={
 commands:{clipboard:['مدير الحافظه','الحافظه','سجل الحافظه','سجل النسخ','ما نسخته','clipboard','clipboard manager','clipboard history'],pdfEditor:['محرر كنان','افتح محرر كنان','kinan editor','محرر بي دي اف','افتح محرر بي دي اف','تحرير ملف بي دي اف','pdf editor','edit pdf'],siteStyles:['مظهر الموقع','تخصيص المظهر','تغميق الموقع','الوضع الداكن للموقع','site styles','site appearance','darken this site','site dark mode'],splitView:['تقسيم العرض','تقسيم الشاشه','انهاء التقسيم','split view','split screen','end split view'],bookmarkBar:['اظهار شريط المفضله','show bookmarks bar'],
  canvas:['اللوح','canvas','open the spatial canvas'],quickPeek:['نظره سريعه','quick peek'],
  history:['السجل','سجل التصفح'],downloads:['التنزيلات','التحميلات','الملفات المحمله'],bookmarks:['المفضله','مدير المفضله','العلامات'],
  notes:['الملاحظات','ملاحظاتي'],passwords:['كلمات المرور','كلمات السر','الباسوردات','الخزنه'],sessions:['الجلسات','الجلسات المحفوظه'],
  reader:['وضع القراءه','القارئ','وضع القارئ','اقرا الصفحه'],translate:['ترجم','ترجم الصفحه','ترجمه الصفحه','ترجمه'],find:['ابحث في الصفحه','البحث في الصفحه','find in page'],
  print:['اطبع','اطبع الصفحه','طباعه'],save:['احفظ الصفحه','حفظ الصفحه'],bookmark:['اضف للمفضله','اضف الي المفضله','احفظ في المفضله','ضيف للمفضله','bookmark this'],
  fullscreen:['ملء الشاشه','شاشه كامله','full screen'],devTools:['ادوات المطور','dev tools'],settings:['الاعدادات','الضبط'],extensions:['الاضافات','add-ons','addons'],
  privacy:['الخصوصيه','بيانات التصفح'],home:['الرئيسيه','الصفحه الرئيسيه'],tabSearch:['ابحث في التبويبات'],viewSource:['مصدر الصفحه','كود الصفحه']},
 sections:{profile:['الملف الشخصي','الحسابات','profile','accounts'],backup:['النسخ الاحتياطي','نسخه احتياطيه','استعاده النسخه','backup','restore'],appearance:['المظهر','السمه','السمات','سماتي','الثيم','الثيمات','الالوان','لون التمييز','الخلفيه','المظهر والتخصيص','appearance','theme','themes','my themes','colors','accent','wallpaper'],autofill:['كلمات المرور','الملء التلقائي','الخزنه','passwords','autofill'],
  privacy:['الخصوصيه','الكوكيز','الصلاحيات','privacy','cookies','permissions'],search:['محرك البحث','البحث','search engine','search'],vpn:['الشبكه الخاصه','vpn','في بي ان'],extensions:['الاضافات','المانع'],
  startup:['البدء','بدء التشغيل','startup'],downloads:['التنزيلات','downloads'],floating:['المتصفح العائم','العائم','floating browser'],shortcuts:['الاختصارات','اختصارات لوحه المفاتيح','shortcuts','keyboard shortcuts'],
  language:['اللغه','اللغات','language','languages'],performance:['الاداء','الذاكره','نوم التبويبات','performance','memory'],accessibility:['سهوله الوصول','امكانيه الوصول','accessibility'],default:['المتصفح الافتراضي','default browser'],
  system:['النظام','التحديث','التحديثات','معلومات النظام','system','updates','update'],reset:['اعاده الضبط','استعاده الافتراضي','reset'],legal:['التراخيص','الشروط','licenses','legal'],about:['حول كنان','عن كنان','حول','النسخه','about','version']},
 toolbar:{split:['تقسيم العرض','زر التقسيم','العرض المقسوم'],private:['النافذه الخاصه','زر النافذه الخاصه','التصفح الخاص'],screenshot:['الالتقاط','التقاط الشاشه','زر الالتقاط'],videoSkip:['تخطي المقاطع'],adblock:['المانع'],vpn:['الشبكه الخاصه'],hark:['هارك'],extensions:['الاضافات'],
  canvas:['اللوح المكاني','زر اللوح'],downloads:['التنزيلات'],history:['السجل'],home:['الرئيسيه'],bookmark:['المفضله'],bookmarks:['فتح المفضله','زر فتح المفضله','مدير المفضله'],settings:['الاعدادات'],priceWatch:['مراقب الاسعار','مراقبه الاسعار','الاسعار','زر مراقب الاسعار'],mediaPanel:['وسائط الصفحه','صور الصفحه','روابط الصفحه','فيديوهات الصفحه','زر وسائط الصفحه','page media','media panel'],pdfEditor:['محرر بي دي اف','زر محرر بي دي اف','محرر الملفات']}
};
const api=Object.freeze({ON,OFF,TOGGLE,OPEN,FEATURES,DETACH_ACCOUNT,THEMES,LANGUAGES,ZOOM,SCREENSHOT,CLEAR,SYNONYMS});
if(typeof module==='object'&&module.exports)module.exports=api;else root.KINAN_COMMAND_ACTIONS=api;
})(typeof window==='object'?window:globalThis);
