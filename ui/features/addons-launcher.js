'use strict';
// Add-ons launcher card (moved verbatim from ui/app-managers.js; same global scope, loads right after it).
// ---------- Extensions card / launcher (sami, 2026-11-24) ----------
// One toolbar icon (#addons) opens a card of rounded icon tiles: every toolbar icon whose side is «pack». Only the arrows,
// reload and stop are fixed; every other icon drags freely between the two toolbar sides and the card (and inside each).
// A tile shows the icon only (its name on hover) and only switches the tool on or opens its own window; the tool's other options live in Settings or in that window.
function addonTools(){
  return normalizedToolbarItems(pref.toolbarItems).filter(id=>id!=='extensions'&&toolbarSide(id)==='pack'&&(id!=='pdfEditor'||pref.pdfEditorEnabled!==false));
}
function closeAddonsLauncher(){const m=$('addonsLauncher');if(m&&!m.hidden){m.hidden=true;$('addons')?.setAttribute('aria-expanded','false');overlay();KinanFocus.closed(m)}}
function openAddonsLauncher(){
  let m=$('addonsLauncher');
  if(m&&!m.hidden){closeAddonsLauncher();return}
  if(!m){
    m=document.createElement('div');m.id='addonsLauncher';m.className='toolbar-more-menu addons-launcher';m.setAttribute('role','menu');m.hidden=true;document.body.append(m);
    m.addEventListener('click',e=>{
      const b=e.target.closest('[data-addon]');if(!b)return;
      const node=toolbarNodes()[b.dataset.addon];
      if(!node){closeAddonsLauncher();return}
      // A tile hands the open launcher to its tool (pointer or keyboard). Use
      // the existing popup swap marker, not a second standalone spring.
      const handoff=performance.now();popupSwapAt=handoff;
      try{closeAddonsLauncher();node.click()}
      finally{
        // These tool popovers open in this turn. MutationObserver applies their
        // swap class first; a non-popover tool or failed click must not leak it.
        queueMicrotask(()=>{if(popupSwapAt===handoff)popupSwapAt=-1e9});
      }
    });
    m.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeAddonsLauncher()}});
  }
  fillAddonsLauncher();
  m.hidden=false;$('addons').setAttribute('aria-expanded','true');overlay(true);
  positionChromePopover(m,$('addons'));KinanFocus.opened(m,{opener:$('addons')}); // UI audit B6: the first tile, back to the button on close
}
function fillAddonsLauncher(){
  const m=$('addonsLauncher'),nodes=toolbarNodes();if(!m)return;
  const tiles=addonTools().map(id=>{
    const n=nodes[id],on=n?.getAttribute('aria-pressed')==='true'||n?.classList.contains('is-active'),name=esc(n?.getAttribute('aria-label')||n?.title||id);
    return '<div class="addon-cell"><button type="button" role="menuitem" class="addon-tile'+(on?' is-on':'')+'" data-addon="'+id+'" data-k-tip="'+name+'" aria-label="'+name+'">'+
      '<span class="addon-tile-icon" aria-hidden="true">'+(n?.querySelector('svg')?.outerHTML||KinanIcons.svg('extensions'))+'</span></button>'+
'</div>'}).join('');
  // At most three tiles a row, rows as even as possible and centred: 5 tools = 3 + 2, 4 = 2 + 2, 6 = 3 + 3.
  const count=addonTools().length,rows=Math.max(1,Math.ceil(count/3));
  m.style.setProperty('--cols',String(Math.max(1,Math.ceil(count/rows))));
  m.innerHTML=tiles||'<p class="addon-empty">'+esc(t('kxToolbarExtensions'))+'</p>';
}
