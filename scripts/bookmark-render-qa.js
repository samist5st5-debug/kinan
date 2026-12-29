const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const read=f=>fs.readFileSync(require('path').join(__dirname,'../ui',f),'utf8');
const html=read('index.html');
assert(html.indexOf('src="text-utils.js"')>=0&&html.indexOf('src="text-utils.js"')<html.indexOf('src="bookmarks-explorer.js"'));
const c={window:{},document:{addEventListener(){},readyState:'loading',documentElement:{}},KinanIcons:{svg:()=>''},URL,URLSearchParams,Intl,requestAnimationFrame(){},MutationObserver:class{observe(){}}};
vm.createContext(c);vm.runInContext(read('motion-curve.js'),c);vm.runInContext(read('kinan-motion.js'),c);c.KinanMotion=c.window.KinanMotion;
for(const f of ['text-utils.js','bookmarks-explorer.js']) vm.runInContext(read(f),c);
for(const lang of ['ar','en']){
 const root={querySelector:()=>({}),querySelectorAll:()=>[],contains:()=>false,addEventListener(){}};
 const app=c.window.KINAN_BOOKMARKS_EXPLORER({root,api:{},t:k=>lang+k});
 const title="\u0643\u0646\u0627\u0646 &<>\"'";
 app.update({bookmarks:[{title,url:'https://example.test/?a=1&b=2',folderId:'f'}],bookmarkFolders:[{id:'f',name:title}]},lang);
 app.setActive(true);
 assert(root.innerHTML.includes('&amp;&lt;&gt;&quot;&#39;'));
 assert(root.innerHTML.includes('?a=1&amp;b=2'));
 assert.equal(root.dir,lang==='ar'?'rtl':'ltr');
 console.log(lang,require('crypto').createHash('sha256').update(root.innerHTML).digest('hex'));
}
