'use strict';
// Builds electron/floating/floating-tabs.css: the main window's own horizontal tab strip rules (tiles, pinned, groups,
// split and account tiles, sound and close buttons, the hover card), copied in ui/index.html's stylesheet order from the
// shell's stylesheets, so the floating browser draws its tabs with exactly the main browser's CSS. Vertical-tab, drag,
// tab-search menu and window-chrome rules are left out (the floating window has no vertical strip). The grey glass
// colours come from floating-tabs-theme.css (the theme tokens these rules read), never from editing this output.
// Run: node scripts/build-floating-tabs-css.js        (writes the file)
//      node scripts/build-floating-tabs-css.js --check (exit 1 when the file is not what the shell's CSS gives)
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),ui=path.join(root,'ui'),OUT=path.join(root,'electron','floating','floating-tabs.css');
const TAB=/(#tabs\b|\.tabstrip\b|#tabPreview\b|\.tab-preview\b|\.tab(?![\w-])|\.tab-(?:mark|pair|symbol|pip|audio|sound|account-bar|loading-ring|sleep-mark|failed-symbol|group-(?:dot|heading|toggle|edit|teal|violet|blue|amber|grey|red|yellow|green|pink|purple|cyan|orange)|action|favicon)\b|\.tabname\b|\.tabclose\b|\.site-acc|\.site-favicon\b|\.site-symbol\b|\.group-(?:folder|faces|face|chevron|name)\b|\.pin-zone\b|\.tabs-pins\b|\.tabs-scroll\b|#newtab\b|\.add-tab\b|#tabSearchButton\b)/;
const SKIP=/kx-vertical|#verticalTabs|vtabs|kx-sidebar|private-mode|website-fullscreen|tab-search|tab-saved|tab-drag|drag-|kx-booting|site-live|theme-midnight|kx-high-contrast|kinan-drag|#tabContext|\.window-controls|kx-shell-under|page-framed|accounts-open|kx-keyboard-navigation|\.tab-context|#tabOverflowMenu|is-dragging|\.dragging|#customizeModal|kx-studio|\.kx-hint|#kHintTip|#sidePeek|#quickPeek/;
// What a tile also reads from the shell's base rules: a group's and an account's colour, and the shell's button reset
// (kept to the tab row as #browserChrome button).
const BASE=/^(?:\[class\*="tab-group-"\]|\[data-acc-color=[^\]]+\]|button)$/;
// The shell's stylesheets in the order ui/index.html loads them.
function sheets(){const page=fs.readFileSync(path.join(ui,'index.html'),'utf8');return [...page.matchAll(/<link rel="stylesheet" href="([^"]+\.css)">/g)].map(m=>m[1]).filter(f=>!/^(?:\.\.|https?:)/.test(f))}
// A small CSS reader: top-level rules, and @media/@supports/@container blocks read again inside; comments dropped.
function parse(text){
 text=text.replace(/\/\*[\s\S]*?\*\//g,'');
 function block(start){let depth=0,j=start;for(;j<text.length;j++){const c=text[j];if(c==='"'||c==="'"){const q=c;j++;while(j<text.length&&text[j]!==q){if(text[j]==='\\')j++;j++}continue}if(c==='{')depth++;else if(c==='}'){depth--;if(!depth)return j}}return j}
 function list(from,to){const items=[];let k=from;while(k<to){const open=text.indexOf('{',k);if(open<0||open>=to)break;const head=text.slice(k,open).trim();
   if(/^@(?:import|charset|namespace)/.test(head)&&head.includes(';')){k=text.indexOf(';',k)+1;continue}
   const close=block(open);const body=text.slice(open+1,close);
   if(/^@(media|supports|container)/.test(head))items.push({type:'group',head,items:list(open+1,close)});
   else if(/^@(?:-webkit-)?keyframes/.test(head))items.push({type:'keyframes',head,name:head.split(/\s+/)[1],body});
   else if(head.startsWith('@'))items.push({type:'other',head,body});
   else items.push({type:'rule',selectors:split(head),body:body.trim()});
   k=close+1}return items}
 return list(0,text.length);
}
function split(sel){const parts=[];let depth=0,cur='';for(const c of sel){if(c==='('||c==='[')depth++;if(c===')'||c===']')depth--;if(c===','&&!depth){parts.push(cur.trim());cur='';continue}cur+=c}if(cur.trim())parts.push(cur.trim());return parts.map(s=>s.replace(/\s+/g,' '))}
// The selector without what its :not(), :is() and :where() list (balanced brackets): a negation names what a rule is not
// about, and a list that also names other parts (#quickSidebar, .window-controls) still holds the tab part.
function outer(sel){let out='',depth=0;for(let i=0;i<sel.length;i++){if(!depth&&/^:(?:not|is|where)\(/.test(sel.slice(i))){depth=1;i=sel.indexOf('(',i);continue}if(depth){if(sel[i]==='(')depth++;else if(sel[i]===')')depth--;continue}out+=sel[i]}return out}
function pick(items,used){const out=[];for(const item of items){
 if(item.type==='group'){const inner=pick(item.items,used);if(inner.length)out.push(item.head+'{'+inner.join('')+'}');continue}
 if(item.type!=='rule')continue;
 // A negation names what a rule is not about («.tabstrip:not(#verticalTabs)» is the horizontal strip itself, «:not(.accounts-open)»
 // a tile at rest): only a selector that is about a left-out part (the vertical strip, an open account tile...) is left out.
 const keep=item.selectors.filter(s=>(TAB.test(s)||BASE.test(s))&&!SKIP.test(outer(s))).map(s=>s==='button'?'#browserChrome button':s);if(!keep.length||!item.body)continue;
 for(const m of item.body.matchAll(/animation(?:-name)?\s*:\s*([^;]+)/g))for(const w of m[1].split(/[\s,]+/))used.add(w);
 out.push(keep.join(',')+'{'+item.body+'}')}return out}
function build(){
 const used=new Set(),frames=new Map(),parts=[];
 for(const file of sheets()){const items=parse(fs.readFileSync(path.join(ui,file),'utf8').replace(/\r\n/g,'\n'));
  const walk=list=>{for(const it of list){if(it.type==='keyframes')frames.set(it.name,it.head+'{'+it.body+'}');if(it.type==='group')walk(it.items)}};walk(items);
  const rules=pick(items,used);if(rules.length)parts.push('/* ui/'+file+' */\n'+rules.join('\n'))}
 const keyframes=[...frames].filter(([name])=>used.has(name)).map(([,css])=>css);
 // The motion tokens these rules read come from ui/kinan-motion.css itself (floating-surface.css imports it).
 return ('/* GENERATED by scripts/build-floating-tabs-css.js from the main window\'s stylesheets (ui/index.html order). Do not edit:\n   change the shell\'s CSS and run the script again. Colours: floating-tabs-theme.css. */\n'+parts.join('\n')+(keyframes.length?'\n/* keyframes */\n'+keyframes.join('\n'):'')+'\n').replace(/\n/g,'\r\n'); // CRLF like the other floating files
}
const css=build();
if(process.argv.includes('--check')){const now=fs.existsSync(OUT)?fs.readFileSync(OUT,'utf8'):'';if(now!==css){console.error('FAIL electron/floating/floating-tabs.css is out of date: run node scripts/build-floating-tabs-css.js');process.exit(1)}console.log('PASS floating tab CSS matches the shell ('+css.length+' bytes)')}
else{fs.writeFileSync(OUT,css);console.log('wrote',path.relative(root,OUT),css.length,'bytes')}
module.exports={build};
