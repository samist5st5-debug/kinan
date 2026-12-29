'use strict';
// Vertical rail tiles (branch hark/wheel-and-rail-fix, 2026-12-04). Node.js only: the shell's CSS cascade (top-level rules
// of every stylesheet in ui/index.html, in load order). The measured version of the same checks is
// scripts/rail-tiles-runtime.js (npm run check:rail-tiles, Electron).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');

// CSS cascade helper for the shell: every stylesheet in ui/index.html in load order, top-level rules only (rules inside
// @media/@supports are skipped), comments removed. lastValue(matchSelector, prop) is the value of the last declaration of
// prop in a rule whose selector list has a selector accepted by matchSelector.
const shellCss=(()=>{
  const files=[...read('ui/index.html').matchAll(/href="([\w-]+\.css)"/g)].map(m=>m[1]);
  const rules=[];
  for(const file of files){
    const css=read('ui/'+file).replace(/\/\*[\s\S]*?\*\//g,'');let i=0;
    while(i<css.length){
      const open=css.indexOf('{',i);if(open<0)break;
      const prelude=css.slice(i,open).trim();let depth=1,j=open+1;
      for(;j<css.length&&depth;j++){if(css[j]==='{')depth++;else if(css[j]==='}')depth--}
      if(!prelude.startsWith('@'))rules.push({file,selectors:prelude.split(/,(?![^(]*\))/).map(x=>x.trim()),body:css.slice(open+1,j-1)});
      i=j;
    }
  }
  return rules;
})();
function declValue(body,prop){let v=null;for(const m of body.matchAll(new RegExp('(?:^|;|\\s)'+prop.replace(/[-]/g,'\\-')+'\\s*:([^;]+)','g')))v=m[1].trim();return v}
function lastValue(match,prop){let found=null;for(const r of shellCss)if(r.selectors.some(match)){const v=declValue(r.body,prop);if(v!==null)found={value:v,file:r.file,selector:r.selectors.join(',')}}return found}
const sel=(...needles)=>s=>needles.every(n=>n instanceof RegExp?n.test(s):s.includes(n));
const passed=[];
const px=v=>{const m=/^(\d+(?:\.\d+)?)px$/.exec(String(v||'').replace(/!important/,'').trim());return m?Number(m[1]):NaN};

// 1. The dashed pin drop slot (shown at the top of the pinned group while an unpinned tab is dragged) sits inside the
//    pinned group with the same inset as the pinned tiles: in the icon rail the group is 56px wide with a 4px padding, so
//    the slot is a 48px border-box square like the tiles (it was 48px and ran 4px out of the group's rounded box).
{
  const rail=sel('kx-vertical-icons','#verticalTabs');
  const group=lastValue(s=>rail(s)&&/\.tabs-pins(\.tabs-pins)?$/.test(s),'width');
  const pad=lastValue(s=>rail(s)&&/\.tabs-pins(\.tabs-pins)?$/.test(s),'padding');
  const tile=lastValue(s=>rail(s)&&/\.tabs-pins>\.tab\.pinned$/.test(s),'width');
  const slotTile=lastValue(s=>rail(s)&&/\.pin-zone$/.test(s),'--tab-tile');
  const sizing=lastValue(s=>/\.pin-zone$/.test(s),'box-sizing');
  assert.equal(px(group?.value),56,'rail pinned group is 56px wide (48px tiles + 4px inset, owner 2026-12-09)');assert.equal(px(pad?.value),4,'rail pinned group has a 4px inset');
  assert.equal(px(slotTile?.value),px(tile?.value),'the pin drop slot is as wide as a pinned tile ('+slotTile?.value+' in '+slotTile?.selector+', tiles '+tile?.value+')');
  assert.equal(sizing?.value,'border-box','the pin drop slot counts its dashed border inside its size');
  assert(px(slotTile.value)<=px(group.value)-2*px(pad.value),'the pin drop slot fits inside the group with its inset');
  passed.push('pin drop slot inside the rail pinned group');
}

// 2. A folded tab group in the icon rail is a folder tile like the tab tiles: 48x48, the tab tiles' corner (var(--tab-r)),
//    a soft tint of the group colour with a 3px strip of that colour on top, holding the real favicons of its tabs in a
//    phone-folder grid: 1 tab one icon, 2-4 a 2x2 grid, 5-9 a 3x3 grid, more than 9 the first 8 and a "+N" cell. A tab
//    without a favicon shows its site's first letter, or a globe. The tip names the group and its tab count (Arabic and
//    English). The click still folds/unfolds (data-group-toggle, aria-expanded) as before.
{
  const {parseHTML}=require('linkedom');
  const toolbar=require('./ui-source.js').partSource('app-toolbar.js').replace(/\r\n/g,'\n');
  const fnSource=(source,name)=>{
    const start=source.search(new RegExp('(?:^|\\n)function '+name+'\\('));assert(start>=0,'function '+name+' not found');
    const open=source.indexOf('{',source.indexOf(')',start));let depth=0,i=open,quote=null;
    for(;i<source.length;i++){const c=source[i];
      if(quote){if(c==='\\'){i++;continue}if(c===quote)quote=null;continue}
      if(c==='\''||c==='"'||c==='`'){quote=c;continue}
      if(c==='{')depth++;else if(c==='}'&&--depth===0)break}
    return source.slice(source.indexOf('function',start),i+1);
  };
  const I18N=require('../ui/i18n.js');
  for(const key of ['tabGroupTileOne','tabGroupTileTwo','tabGroupTileFew','tabGroupTileMany'])for(const l of ['ar','en'])assert(I18N.t(l,key)&&I18N.t(l,key)!==key,'string '+l+'.'+key);
  const make=locale=>new Function('esc','t','KinanIcons','iconData','kinanPageIcon','locale',fnSource(toolbar,'groupFolderFaces')+'\n'+fnSource(toolbar,'groupTileTip')+'\nreturn {groupFolderFaces,groupTileTip};')(
    v=>String(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),k=>I18N.t(locale,k),{svg:n=>'<svg data-icon="'+n+'"></svg>'},
    v=>/^data:image\//.test(String(v||'')),url=>String(url||'').startsWith('kinan://')?'settings':'',locale);
  const {groupFolderFaces,groupTileTip}=make('en');
  const tabs=n=>Array.from({length:n},(_,i)=>({id:i+1,url:'https://site'+i+'.example/',title:'Site '+i,favicon:'data:image/png;base64,AA'+i}));
  const faces=list=>{const {document}=parseHTML('<!doctype html><html><body>'+groupFolderFaces(list)+'</body></html>');return document.querySelector('.group-faces')};
  for(const [n,grid,cells] of [[1,1,1],[2,2,2],[4,2,4],[5,3,5],[9,3,9],[10,3,9],[14,3,9]]){
    const box=faces(tabs(n));assert(box,'faces for '+n+' tabs');
    assert.equal(box.getAttribute('data-grid'),String(grid),n+' tabs: '+grid+'x'+grid+' grid');
    assert.equal(box.querySelectorAll('.group-face').length,cells,n+' tabs: '+cells+' cells');
    const more=box.querySelector('.group-face-more');
    if(n>9){assert(more&&more.textContent.trim()==='+'+(n-8),n+' tabs: the ninth cell says +'+(n-8));assert.equal(box.querySelectorAll('img').length,8,'first 8 favicons')}
    else{assert(!more,n+' tabs: no +N cell');assert.equal(box.querySelectorAll('img').length,n,'every favicon shown')}
  }
  const mixed=faces([{url:'https://www.haraj.com.sa/1',title:'حراج',favicon:''},{url:'kinan://settings',title:'Settings'},{url:'about:blank',title:'',favicon:''}]);
  const [letter,own,globe]=mixed.querySelectorAll('.group-face');
  assert.equal(letter.textContent.trim(),'H','a tab without a favicon shows its site\u2019s first letter');
  assert(own.querySelector('svg[data-icon="settings"]'),'a KINAN page shows its own icon');
  assert(globe.querySelector('svg[data-icon="globe"]'),'no site, no favicon: a globe');
  assert.equal(groupTileTip('Haraj',1),'Haraj — 1 tab');assert.equal(groupTileTip('Haraj',7),'Haraj — 7 tabs');
  const ar=make('ar').groupTileTip;
  assert.equal(ar('حراج',1),'حراج — تبويب واحد');assert.equal(ar('حراج',2),'حراج — تبويبان');assert.equal(ar('حراج',5),'حراج — 5 تبويبات');assert.equal(ar('حراج',12),'حراج — 12 تبويبًا');
  // The heading uses them and keeps its toggle.
  assert(/groupFolderFaces\(/.test(toolbar.slice(toolbar.indexOf('groupHeader=\'<div class="tab-group-heading')-600,toolbar.indexOf('groupHeader=\'<div class="tab-group-heading')+1600)),'the group heading draws the faces');
  assert(/data-group-toggle="'\+esc\(group\.id\)\+'" aria-expanded="'\+!group\.collapsed\+'"/.test(toolbar),'the toggle still folds and unfolds the group');
  // Geometry and colour (theme variables only).
  const folded=s=>s.includes('kx-vertical-icons')&&s.includes('#verticalTabs')&&s.includes('.tab-group-heading')&&s.includes('[aria-expanded="false"]')&&!/\s(\.group-|svg|img)/.test(s.split('.tab-group-heading')[1]||'');
  for(const [prop,want] of [['width','48px'],['height','48px'],['border-radius','var(--tab-r']]){
    const v=lastValue(s=>folded(s)&&/\.tab-group-heading:has\(>\[aria-expanded="false"\]\)$/.test(s),prop);
    assert(v&&v.value.replace(/\s*!important/,'').startsWith(want),'folded rail group: '+prop+' '+want+' (got '+(v&&v.value)+')');
  }
  const bg=lastValue(s=>folded(s)&&/\.tab-group-heading:has\(>\[aria-expanded="false"\]\)$/.test(s),'background');
  assert(bg&&/linear-gradient\(var\(--group-ink\),var\(--group-ink\)\)[^,]*3px/.test(bg.value)&&/color-mix\(in oklch,var\(--group-ink\) \d+%,transparent\)/.test(bg.value),'folded rail group: 3px strip of the group colour over a soft tint of it (got '+(bg&&bg.value)+')');
  const shadow=lastValue(s=>folded(s)&&/\.tab-group-heading:has\(>\[aria-expanded="false"\]\)$/.test(s),'box-shadow');
  assert(shadow&&/^none/.test(shadow.value),'folded rail group: no ring (the old pill had a 1.5px ring)');
  passed.push('folded rail group is a favicon folder tile');
}

console.log('PASS rail tiles: '+passed.join('; ')+'.');
