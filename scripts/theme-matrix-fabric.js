'use strict';
// The «one fabric» part of theme-matrix-runtime.js (docs/project/team-rules.md, ي4): real pixels of the real shell.
// Seams: every edge shared by the top bars, the vertical tab list, the side panel and the open KINAN page (Settings or
// Bookmarks) is read 3px on each side (the accent hairline itself is skipped), with the content hidden so only the
// surfaces are compared. Text: every visible line of text in those parts, against the colour that fills its own box.
const PARTS = ['browserChrome', 'verticalTabs', 'quickSidebar', 'settingsView', 'bookmarkExplorerView'];
const COMBOS = [['#3f74d1'], ['#9479ec', '#9fd46e'], ['#3f74d1', '#ffc56a', '#bf3060'], ['#6797d6', '#b0c1d6', '#b0d6a3'], ['#000000'], ['#ffffff'], ['#ffff00'],
  ['#3f74d1', '#ffc56a'], ['#ffffff', '#000000']];
const MODES = [['light', 'soft', 'standard'], ['dark', 'midnight', 'dim'], ['midnight', 'midnight', 'standard']];
const STEP = 6; // the most one channel may differ across an edge (6px of the gradient itself moves it by under 2)
const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');

module.exports = async ({ w, js, pause, ratio, over, failures, accents }) => {
  let checks = 0, states = 0, seams = 0, texts = 0, worst = 0, lowest = 99;
  const only = process.env.KINAN_MATRIX_FABRIC || '';
  const shot = async () => {
    w.webContents.invalidate(); await pause(120);
    const image = await w.webContents.capturePage(), size = image.getSize(), px = image.toBitmap();
    const scale = size.width / await js('innerWidth');
    const at = (x, y) => { const i = (Math.min(size.height - 1, Math.max(0, Math.round(y * scale))) * size.width + Math.min(size.width - 1, Math.max(0, Math.round(x * scale)))) * 4; return [px[i + 2], px[i + 1], px[i]]; };
    // The colour that fills most of a box is what the text sits on; glyph pixels are a minority.
    const backdrop = b => {
      const counts = new Map(); let best, top = 0;
      for (let y = b.y; y < b.y + b.height; y += 1) for (let x = b.x; x < b.x + b.width; x += 1) {
        const c = at(x, y), key = c[0] >> 3 << 10 | c[1] >> 3 << 5 | c[2] >> 3, n = (counts.get(key) || 0) + 1; counts.set(key, n);
        if (n > top) { top = n; best = c; }
      }
      return best;
    };
    return { at, backdrop };
  };
  const sideEdge = (a, b, inside, outside) => [k => { const from = Math.max(a.t, b.t) + 14, to = Math.min(a.b, b.b) - 14, y = from + (to - from) * k; return [[inside, y], [outside, y]]; }];
  const seamCheck = async (label, expected) => {
    await js(`(()=>{let s=document.getElementById('kx-matrix-bare');if(!s){s=document.createElement('style');s.id='kx-matrix-bare';document.head.append(s)}
      s.textContent=':is(${PARTS.map(id => '#' + id).join(',')}) *{visibility:hidden!important}:is(.shade,#notice,.k-hint-tip,.tab-preview){display:none!important}'})()`);
    await pause(150);
    const rects = await js(`${JSON.stringify(PARTS)}.map(id=>{const e=document.getElementById(id);if(!e||!e.offsetWidth||getComputedStyle(e).display==='none')return null;
      const r=e.getBoundingClientRect();return{id,l:Math.round(r.left),t:Math.round(r.top),r:Math.round(r.right),b:Math.round(r.bottom)}}).filter(Boolean)`);
    const { at } = await shot(), found = new Set();
    for (const a of rects) for (const b of rects) {
      if (a === b) continue;
      const edges = [];
      if (Math.abs(a.r - b.l) <= 2) { const from = Math.max(a.t, b.t) + 14, to = Math.min(a.b, b.b) - 14; if (to > from) edges.push([k => { const y = from + (to - from) * k; return [[a.r - 3, y], [b.l + 3, y]]; }]); }
      if (Math.abs(a.b - b.t) <= 2) { const from = Math.max(a.l, b.l) + 3, to = Math.min(a.r, b.r) - 3; if (to - from > 20) edges.push([k => { const x = from + (to - from) * k; return [[x, a.b - 3], [x, b.t + 3]]; }]); }
      // The side panel lies over the open page: its inner edge is a seam too.
      if (a.id === 'quickSidebar' && /View$/.test(b.id) && b.l <= a.l + 2 && a.r < b.r) edges.push(sideEdge(a, b, a.r - 3, a.r + 3));
      if (a.id === 'quickSidebar' && /View$/.test(b.id) && b.r >= a.r - 2 && a.l > b.l) edges.push(sideEdge(a, b, a.l + 3, a.l - 3));
      for (const [edge] of edges) {
        found.add(a.id + '|' + b.id); let max = 0, where = '';
        for (let n = 0; n <= 10; n++) {
          const [p, q] = edge(n / 10), x = at(...p), y = at(...q), d = Math.max(...x.map((v, i) => Math.abs(v - y[i])));
          if (d > max) { max = d; where = `${p.map(Math.round)} ${hex(x)} | ${q.map(Math.round)} ${hex(y)}`; }
        }
        checks++; seams++; worst = Math.max(worst, max);
        if (max > STEP) failures.push(`${label} seam ${a.id} | ${b.id}: step ${max} (${where})`);
      }
    }
    for (const pair of expected) { checks++; if (!found.has(pair) && !found.has(pair.split('|').reverse().join('|'))) failures.push(`${label}: the parts ${pair} do not touch (${JSON.stringify(rects)})`); }
    await js(`document.getElementById('kx-matrix-bare').textContent=''`);
    await pause(120);
  };
  // Every visible, enabled, uncovered line of text of the parts on screen (the current tab included).
  const textBoxes = () => js(`(()=>{const out=[],cv=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    for(const id of ${JSON.stringify(PARTS)}){const root=document.getElementById(id);if(!root||!root.offsetWidth)continue;const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      while(walk.nextNode()){const node=walk.currentNode,el=node.parentElement;if(!node.textContent.trim()||!el||el.closest('option,select,[disabled],[inert],[hidden],[aria-hidden="true"]'))continue;
        const range=document.createRange();range.selectNodeContents(node);const r=range.getClientRects()[0];if(!r||r.width<6||r.height<8||r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)continue;
        const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);if(!hit||!(el===hit||el.contains(hit)||hit.contains(el)))continue;
        const s=getComputedStyle(el);if(s.visibility==='hidden')continue;let opacity=1;for(let e=el;e;e=e.parentElement)opacity*=Number(getComputedStyle(e).opacity);if(opacity<.05)continue;
        cv.clearRect(0,0,1,1);cv.fillStyle=s.color;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;
        out.push({part:id,text:node.textContent.trim().slice(0,24),cls:el.tagName.toLowerCase()+'.'+[...el.classList].join('.'),x:Math.floor(r.left),y:Math.floor(r.top),width:Math.ceil(r.width),height:Math.ceil(r.height),color:[d[0],d[1],d[2],d[3]/255*opacity]})}}
    for(const el of document.querySelectorAll('#address'))if(el.offsetWidth&&el.value){const r=el.getBoundingClientRect(),s=getComputedStyle(el);cv.clearRect(0,0,1,1);cv.fillStyle=s.color;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;
      out.push({part:'browserChrome',text:el.value.slice(0,24),cls:'address',x:Math.floor(r.left)+4,y:Math.floor(r.top)+4,width:Math.ceil(r.width)-8,height:Math.ceil(r.height)-8,color:[d[0],d[1],d[2],d[3]/255]})}
    for(const el of document.querySelectorAll('#quickSidebar button'))if(el.offsetWidth&&el.querySelector('svg')&&!el.disabled){const r=el.getBoundingClientRect();cv.clearRect(0,0,1,1);cv.fillStyle=getComputedStyle(el.querySelector('svg')).color;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;
      out.push({part:'quickSidebar',icon:true,text:el.id||el.title,cls:'icon',x:Math.floor(r.left),y:Math.floor(r.top),width:Math.ceil(r.width),height:Math.ceil(r.height),color:[d[0],d[1],d[2],d[3]/255]})}
    return out})()`);
  const textCheck = async (label, parts) => {
    const boxes = await textBoxes(), { backdrop } = await shot();
    for (const part of parts) { checks++; if (!boxes.some(b => b.part === part)) failures.push(`${label}: nothing measured in ${part}`); }
    const reported = new Set();
    for (const b of boxes) {
      const bg = backdrop(b), value = ratio(over(b.color, bg), bg), min = b.icon ? 3 : 4.5;
      checks++; texts++; if (!b.icon) lowest = Math.min(lowest, value);
      if (value < min && !reported.has(b.part + b.cls)) { reported.add(b.part + b.cls); failures.push(`${label} ${b.part} ${b.cls} «${b.text}»: ${value.toFixed(2)}:1 (rgb(${b.color.slice(0, 3)} / ${b.color[3].toFixed(2)}) on rgb(${bg}))`); }
    }
  };

  // The three tabs the pages live in, and the vertical list with the side panel: opposite sides, then the same side.
  await js(`(async()=>{await api.newTab('kinan://bookmarks')})()`); await pause(900);
  const open = async page => { await js(`(async()=>{const t=browser.tabs.find(x=>x.url==='kinan://${page}');if(t)await api.activate(t.id)})()`); await pause(450); };
  const sets = [...COMBOS.map(p => ({ name: p.join(','), look: { accent: 'custom', customColor: p[0], customAccent: '', customGradient: p } })),
    ...accents.map(id => ({ name: id, look: { accent: id, customAccent: '' } }))].filter(s => !only || s.name.includes(only));
  let n = 0;
  for (const set of sets) for (const [mode, theme, darkTone] of MODES) {
    const sameSide = n++ % 2 === 1; // rail and panel side by side in every other state
    await js(`(()=>{pref.theme='${theme}';Object.assign(pref.look,${JSON.stringify(set.look)},{darkTone:'${darkTone}',tint:'${n % 3 ? 'soft' : 'strong'}',accentGradient:${n % 4 !== 3},loadingGradient:true});
      pref.verticalTabs=true;pref.verticalTabsIcons=false;pref.sidebarVisible=true;pref.sidebarAutoHide=false;pref.sidebarSide=${sameSide}?(document.documentElement.dir==='rtl'?'right':'left'):'auto';pref.bookmarkBarVisible=true;save();applyTheme();kex.appearance();renderBrowser();sendBounds()})()`);
    for (const page of ['settings', 'bookmarks']) {
      await open(page);
      // Appearance holds the chips and switches a picked colour reaches.
      if (page === 'settings') { await js(`kex.openSettings('appearance')`); await pause(350); }
      const view = page === 'settings' ? 'settingsView' : 'bookmarkExplorerView', label = `fabric ${set.name} ${mode} ${page}`;
      await seamCheck(label, [`browserChrome|${view}`, 'browserChrome|verticalTabs', sameSide ? 'verticalTabs|quickSidebar' : `quickSidebar|${view}`]);
      await textCheck(label, ['browserChrome', 'verticalTabs', view]);
    }
    states++;
  }
  // The mini tabs of an open split tab: the page names in the list.
  if (!only || only === 'split') {
    // Only a web page can be split (no network here: the address stays, the page is KINAN's error page).
    await js(`(async()=>{await api.newTab('https://example.com/')})()`); await pause(1500);
    for (const [mode, theme, darkTone] of MODES) for (const vertical of [false, true]) {
      await js(`(async()=>{pref.theme='${theme}';Object.assign(pref.look,{darkTone:'${darkTone}',accent:'duskViolet',tint:'soft',accentGradient:true});pref.verticalTabs=${vertical};pref.sidebarVisible=false;save();applyTheme();kex.appearance();
        if(!browser.split)await api.splitView('new',browser.activeId);await refresh();renderBrowser();sendBounds()})()`);
      await pause(1200);
      await js(`setAccountsOpen('split')`); await pause(400);
      const root = vertical ? '#verticalTabs' : '.tabstrip:not(#verticalTabs)';
      const halves = await js(`[...document.querySelectorAll('${root} .tab.split-group .site-acc')].filter(e=>e.offsetWidth).map(h=>{const name=h.querySelector('.site-acc-name'),el=name&&name.offsetWidth?name:h.querySelector('.site-acc-icon'),r=el.getBoundingClientRect();
        const cv=document.createElement('canvas').getContext('2d');cv.fillStyle=getComputedStyle(el).color;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;let opacity=1;for(let e=el;e;e=e.parentElement)opacity*=Number(getComputedStyle(e).opacity);
        return{text:el===name,on:h.classList.contains('on'),current:!!h.closest('.tab.current'),x:Math.floor(r.left),y:Math.floor(r.top),width:Math.ceil(r.width),height:Math.ceil(r.height),color:[d[0],d[1],d[2],d[3]/255*opacity]}})`);
      const { backdrop } = await shot(); checks++;
      if (!halves.length) failures.push(`split ${mode} vertical:${vertical}: no split tab on screen`);
      for (const h of halves.filter(x => x.text)) {
        const bg = backdrop(h), value = ratio(over(h.color, bg), bg); checks++; lowest = Math.min(lowest, value);
        console.log(`split ${mode} vertical:${vertical} ${h.on ? 'open' : 'other'} half ${value.toFixed(2)}:1 rgb(${h.color.slice(0, 3)}) on rgb(${bg})`);
        if (value < 4.5) failures.push(`split ${mode} vertical:${vertical} ${h.on ? 'open' : 'other'} half name: ${value.toFixed(2)}:1 (rgb(${h.color.slice(0, 3)}) on rgb(${bg}))`);
      }
      if (process.env.KINAN_MATRIX_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.KINAN_MATRIX_SHOTS, `split-${mode}-${vertical}.png`), (await w.webContents.capturePage()).toPNG());
    }
    await js(`(async()=>{if(browser.split)await api.splitView('close')})()`);
  }
  // High contrast and a private window: no gradient anywhere (the layers are flat).
  const flat = await js(`(()=>{const read=()=>['body','#browserChrome','#verticalTabs','#quickSidebar','#settingsView','#bookmarkExplorerView'].map(s=>{const e=document.querySelector(s),img=getComputedStyle(e).backgroundImage;
      return{s,bad:(img.match(/linear-gradient\\((?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*\\)/g)||[]).filter(g=>{const c=g.match(/(?:rgba?|oklch|oklab|color)\\([^()]*\\)|#[0-9a-f]{3,8}|transparent/g)||[];return new Set(c).size>1})}}).filter(x=>x.bad.length);
    const out={};for(const c of ['kx-high-contrast','private-mode']){const had=document.body.classList.contains(c);document.body.classList.add(c);out[c]=read();if(!had)document.body.classList.remove(c)}out.normal=read().length;return out})()`);
  checks += 3;
  if (flat['kx-high-contrast'].length) failures.push('high contrast still draws a gradient: ' + JSON.stringify(flat['kx-high-contrast']));
  if (flat['private-mode'].length) failures.push('a private window still draws a gradient: ' + JSON.stringify(flat['private-mode']));
  if (!flat.normal) failures.push('the gradient detector found nothing in a normal window');
  await js(`pref.verticalTabs=false;pref.sidebarVisible=false;pref.sidebarSide='auto';save();kex.appearance();renderBrowser();sendBounds()`);
  await open('home');
  const summary = `one fabric: ${states} colour states x settings and bookmarks, ${seams} edges (largest step ${worst} of 255), ${texts} texts and side icons (lowest text ${lowest.toFixed(2)}:1)`;
  console.log(summary);
  return { checks, summary };
};
