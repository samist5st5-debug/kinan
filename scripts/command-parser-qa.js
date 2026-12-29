'use strict';
// Command bar parser (ui/command-parser.js): Arabic and English sentences become the same plans, unclear sentences
// never guess, private windows never name sites, and tab/window references resolve against the given state only.
const assert=require('assert');
const C=require('../ui/command-parser.js');

const tabs=[
 {id:1,title:'لوحة التحكم',url:'https://track.example.com/dashboard'},
 {id:2,title:'وصفة كبسة - YouTube',url:'https://www.youtube.com/watch?v=a'},
 {id:3,title:'Music - YouTube',url:'https://m.youtube.com/watch?v=b'},
 {id:4,title:'Amazon.sa',url:'https://www.amazon.sa/dp/1'},
 {id:5,title:'نون',url:'https://www.noon.com/saudi-ar/'},
 {id:6,title:'تتبع الشحنة | أرامكس',url:'https://www.aramex.com/track'},
 {id:7,title:'وصفة كبسة - YouTube',url:'https://www.youtube.com/watch?v=a#t=3'},
 {id:8,title:'الرئيسية',url:'kinan://home'}
];
const windows=[{index:1,current:true,tabCount:8},{index:2,current:false,tabCount:3}];
const ctx={tabs,activeId:2,windows,aliases:{'track.example.com':'منصة التتبع'}};
const parse=(text,extra={})=>C.parse(text,{...ctx,...extra});
const planOf=(text,extra)=>{const r=parse(text,extra);assert.ok(r.ok,text+' → '+JSON.stringify(r));return r.plan};

// Normalisation: diacritics, alef forms, ta marbuta, alef maqsura and Arabic-Indic digits.
assert.equal(C.normalize('أَغْلِقْ  النافذةَ ٢'),'اغلق النافذه 2');
assert.equal(C.normalize('سكّر إلى'),'سكر الي');

// Conversational requests are exact and never drop destination or privacy qualifiers.
for(const [text,action]of [["\u064a\u0627 \u0643\u0646\u0627\u0646 \u0627\u0641\u062a\u062d \u0644\u064a \u062a\u0628\u0648\u064a\u0628 \u062c\u062f\u064a\u062f","new-tab"],["\u0623\u064e\u0628\u0652\u063a\u064e\u0649 \u062a\u0628\u0648\u064a\u0628 \u062c\u062f\u064a\u062f","new-tab"],["\u0645\u0645\u0643\u0646 \u0623\u0628\u064a \u0646\u0627\u0641\u0630\u0629 \u062c\u062f\u064a\u062f\u0629","new-window"],["\u0627\u0641\u062a\u062d \u0644\u064a \u0646\u0627\u0641\u0630\u0629 \u062c\u062f\u064a\u062f\u0629","new-window"]])assert.equal(planOf(text).action,action,text);
for(const [text,action]of [["\u0627\u0641\u062a\u062d \u0644\u064a \u062a\u0628\u0648\u064a\u0628 \u062c\u062f\u064a\u062f \u0644\u0644\u064a\u0648\u062a\u064a\u0648\u0628","new-tab"],["\u0623\u0628\u064a \u0646\u0627\u0641\u0630\u0629 \u062c\u062f\u064a\u062f\u0629 \u062e\u0627\u0635\u0629","new-window"]])assert.notEqual(parse(text).plan?.action,action,text);

// Closing by site, Arabic and dialect verbs, English, with "except this" and duplicates.
assert.deepEqual(planOf('أغلق كل تبويبات يوتيوب').tabIds,[2,3,7]);
assert.deepEqual(planOf('سكّر كل اليوتيوب').tabIds,[2,3,7]);
assert.deepEqual(planOf('close all youtube tabs').tabIds,[2,3,7]);
assert.deepEqual(planOf('أغلق كل تبويبات يوتيوب ما عدا هذا').tabIds,[3,7]);
assert.deepEqual(planOf('أغلق كل شيء ما عدا هذا').tabIds,[1,3,4,5,6,7,8]);
assert.deepEqual(planOf('اغلق التبويبات المكررة').tabIds,[7],'the active copy stays');
assert.equal(planOf('أغلق كل تبويبات يوتيوب').undoable,true);
assert.deepEqual(planOf('اغلق').tabIds,[2],'no target is this tab');
assert.deepEqual(planOf('سكرها').tabIds,[2],'a glued pronoun is this tab');
assert.deepEqual(planOf('لو سمحت اغلق هذا').tabIds,[2]);

// The person's own names, title words and categories.
assert.deepEqual(planOf('افتح منصة التتبع'),{action:'activate',tabId:1,title:'لوحة التحكم',summary:'activate'});
assert.deepEqual(planOf('انتقل لتبويب منصة التتبع').action,'activate');
assert.deepEqual(planOf('أغلق منصة التتبع').tabIds,[1]);
assert.deepEqual(planOf('اجمع تبويبات التسوق'),{action:'group',tabIds:[4,5],name:'التسوق',summary:'group'});
assert.equal(planOf('اجمع تبويبات يوتيوب باسم موسيقى').name,'موسيقى');
assert.deepEqual(planOf('اغلق تبويب أرامكس').tabIds,[6]);
assert.deepEqual(planOf('اكتم يوتيوب'),{action:'mute',tabIds:[2,3,7],muted:true,summary:'mute'});
assert.equal(planOf('شغّل الصوت في يوتيوب').muted,false);

// Several matches to switch to are offered, not guessed.
assert.deepEqual(planOf('افتح يوتيوب'),{action:'choose',tabIds:[2,3,7],summary:'choose'});
// A known site that is not open opens; a typed host opens; anything else is a search.
assert.equal(planOf('افتح جيميل').url,'https://mail.google.com');
assert.deepEqual(planOf('افتح طقس جدة'),{action:'search',query:'طقس جدة',display:'طقس جدة',summary:'search'});
// «open X» follows the address bar's own rule (ui/address-input.js): «3.14», «file.pdf», «node.js», «v1.2.3» are searched;
// real or local domains, localhost, IPs and an Arabic domain open, as in the address bar.
for(const typed of ['3.14','file.pdf','node.js','v1.2.3','٣.١٤','report.docx']){
 assert.equal(planOf('افتح '+typed).action,'search','Arabic: searched, not opened: '+typed);
 assert.equal(planOf('open '+typed).action,'search','English: searched, not opened: '+typed);
}
{const A=require('../ui/address-input.js');
 for(const typed of ['example.org','kinan.sa/path','localhost:3000','192.168.1.1','intranet.corp:8443','موقع.السعودية','EXAMPLE.ORG']){
  assert.equal(planOf('افتح '+typed).url,A.addressTarget(typed),'Arabic: opens like the address bar: '+typed);
  assert.equal(planOf('open '+typed).url,A.addressTarget(typed),'English: opens like the address bar: '+typed);
 }}
assert.equal(planOf('open https://example.org/a?b=1').url,'https://example.org/a?b=1','a typed http(s) address opens as typed');
{const fs=require('node:fs'),path=require('node:path'),src=fs.readFileSync(path.join(__dirname,'..','ui','command-parser.js'),'utf8'),html=fs.readFileSync(path.join(__dirname,'..','ui','index.html'),'utf8');
 assert.ok(!/\[\\w-\]\+\(\\\.\[\\w-\]\+\)\+/.test(src),'the command bar has no dotted-word rule of its own');
 assert.ok(html.indexOf('src="address-input.js"')>0&&html.indexOf('src="address-input.js"')<html.indexOf('src="command-parser.js"'),'the shell loads address-input.js before command-parser.js');}
assert.equal(parse('انتقل الى ريديت').ok,true,'known site opens');
assert.equal(parse('انتقل الى شيء غير موجود').reason,'noMatch');

// Searching a site.
assert.equal(planOf('ابحث في يوتيوب عن وصفة كبسة').url,'https://www.youtube.com/results?search_query='+encodeURIComponent('وصفة كبسة'));
assert.equal(planOf('ابحث عن وصفة كبسة في يوتيوب').url,'https://www.youtube.com/results?search_query='+encodeURIComponent('وصفة كبسة'));
assert.equal(planOf('search youtube for lofi').url,'https://www.youtube.com/results?search_query=lofi');
assert.ok(planOf('ابحث في ويكيبيديا عن جدة').url.startsWith('https://ar.wikipedia.org/'));
assert.deepEqual(planOf('ابحث عن مطاعم في جدة'),{action:'search',query:'مطاعم في جدة',display:'مطاعم في جدة',summary:'search'},'a place is not a site');
assert.equal(parse('ابحث').reason,'noQuery');

// Windows: new, numbered, ordinal, gather here, close, and nothing invented.
assert.deepEqual(planOf('انقل منصة التتبع لنافذة جديدة'),{action:'move-window',tabIds:[1],window:'new',summary:'move-new'});
assert.deepEqual(planOf('اجمع تبويبات يوتيوب في نافذة').window,'new');
assert.deepEqual(planOf('انقل هذا التبويب إلى النافذة الثانية'),{action:'move-window',tabIds:[2],window:2,summary:'move-window'});
assert.equal(planOf('move this tab to window 2').window,2);
assert.deepEqual(planOf('اجمع كل تبويبات النافذة الثانية هنا'),{action:'gather',window:2,count:3,summary:'gather'});
assert.deepEqual(planOf('أغلق النافذة الثانية'),{action:'close-window',window:2,current:false,summary:'close-window'});
assert.equal(planOf('اغلق النافذة الأخيرة').window,2);
assert.equal(parse('انقل هذا إلى النافذة الخامسة').reason,'noWindow');
assert.equal(parse('انقل هذا الى نافذة العمل').reason,'noWindow');
assert.equal(parse('انقل هذا إلى النافذة الأولى').reason,'sameWindow');
assert.equal(parse('انقل هذا إلى النافذة الخاصة').reason,'privateMove');

// Restore, naming, undo, fixed commands.
assert.deepEqual(planOf('افتح آخر تبويب أغلقته'),{action:'restore',count:1,summary:'restore'});
assert.equal(planOf('استرجع آخر ٣').count,3);
assert.deepEqual(planOf('سمّ هذا التبويب منصة الطلبات'),{action:'alias-set',host:'youtube.com',name:'منصة الطلبات',summary:'alias-set'});
assert.equal(parse('سم هذا التبويب منصة',{activeId:8}).reason,'needsWebsite');
assert.equal(parse('سم هذا التبويب منصة',{private:true}).reason,'private');
assert.deepEqual(planOf('احذف اسم منصة التتبع'),{action:'alias-remove',host:'track.example.com',name:'منصة التتبع',summary:'alias-remove'});
assert.equal(parse('تراجع').reason,'nothingToUndo');
assert.equal(planOf('تراجع',{undo:true}).action,'undo');
assert.equal(planOf('نافذة خاصة').action,'private-window');
assert.equal(planOf('new tab').action,'new-tab');
assert.equal(parse('').reason,'empty');
assert.equal(parse('اكتم موقع غير مفتوح').reason,'noMatch');

// Aliases only accept real hosts and clean names; a script-shaped name never becomes markup.
assert.equal(C.validHost('track.example.com'),true);
assert.equal(C.validHost('javascript:alert(1)'),false);
assert.equal(C.cleanName('<b>اسم</b>'),'bاسم/b');
assert.equal(C.cleanName('x'.repeat(80)).length,40);
assert.equal(planOf('افتح منصة',{aliases:{'bad host':'منصة'}}).action,'search','invalid alias hosts are ignored');

// Suggestions come from the shortcut labels in either language.
const commands=[{id:'screenshot',label:'التقاط الشاشة',labelOther:'Screenshot'},{id:'downloads',label:'التنزيلات',labelOther:'Downloads'},{id:'reader',label:'وضع القراءة',labelOther:'Reader mode'}];
assert.equal(C.suggest('التنزيلات',commands)[0].id,'downloads');
assert.equal(C.suggest('screenshot please',commands)[0].id,'screenshot');
assert.deepEqual(C.suggest('',commands),[]);

console.log('PASS command bar parser: Arabic/English/dialect verbs, own names, sites, categories, duplicates, windows, search, restore, naming and suggestions resolve without guessing.');
