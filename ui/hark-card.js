'use strict';
// Frame of the Hark card: the bar moves the card, the edges resize it. Pointer positions are read in
// screen coordinates so they stay steady while the card itself moves under the pointer.
(function(){
  const api=window.harkCard,$=id=>document.getElementById(id);
  if(!api)return;
  const text={
    ar:{title:'هارك',min:'تصغير إلى دائرة',pop:'فتح في نافذة مستقلة',close:'إغلاق هارك',loading:'جارٍ تحميل هارك…'},
    en:{title:'Hark',min:'Minimize to a bubble',pop:'Open in a separate window',close:'Close Hark',loading:'Loading Hark…'}
  };
  function paint(lang){
    const t=text[lang]||text.ar;
    document.documentElement.lang=lang;document.documentElement.dir=lang==='en'?'ltr':'rtl';
    $('title').textContent=t.title;document.title=t.title;
    for(const [id,key] of [['min','min'],['pop','pop'],['close','close']]){$(id).title=t[key];$(id).setAttribute('aria-label',t[key])}
    $('loadingText').textContent=t.loading;
  }
  // Until the Hark page has loaded (it stays hidden till then), the card shows the busy icon of the price watch (UX item 11).
  if(window.KinanIcons)$('loadingIcon').append(document.createRange().createContextualFragment(window.KinanIcons.svg('reload')));
  api.onLoading?.(loading=>document.body.classList.toggle('is-loading',loading));
  paint(api.lang);api.onLang(paint);
  // System follows the Windows brightness.
  const systemDark=window.matchMedia('(prefers-color-scheme: dark)');let theme=api.theme,accent=api.accent,bg=api.bg,wash=api.wash,radius=api.radius;
  function shade(){
    const dark=theme==='midnight'||(theme==='system'&&systemDark.matches);
    document.documentElement.dataset.theme=dark?'dark':'light';
    if(/^#[0-9a-f]{6}$/i.test(accent))document.documentElement.style.setProperty('--card-accent',accent);
    if(/^#[0-9a-f]{6}$/i.test(bg))document.documentElement.style.setProperty('--card-bg',bg);
    document.documentElement.toggleAttribute('data-wash',!!wash);
    document.documentElement.style.setProperty('--wash-stops',wash||'');
    document.documentElement.dataset.radius=radius||'soft';
  }
  shade();systemDark.addEventListener('change',shade);
  api.onTheme?.((nextTheme,nextAccent,nextBg,nextWash,nextRadius)=>{theme=nextTheme;accent=nextAccent;bg=nextBg;wash=nextWash;radius=nextRadius;shade()});
  function drag(element,step){
    element.addEventListener('pointerdown',event=>{
      if(event.button!==0||event.target.closest('button'))return;
      element.setPointerCapture(event.pointerId);
      let lastX=event.screenX,lastY=event.screenY;
      const move=moved=>{
        const dx=Math.round(moved.screenX-lastX),dy=Math.round(moved.screenY-lastY);
        if(!dx&&!dy)return;
        lastX+=dx;lastY+=dy;step(dx,dy);
      };
      const stop=()=>{element.removeEventListener('pointermove',move);element.removeEventListener('pointerup',stop);element.removeEventListener('pointercancel',stop)};
      element.addEventListener('pointermove',move);element.addEventListener('pointerup',stop);element.addEventListener('pointercancel',stop);
      event.preventDefault();
    });
  }
  drag($('bar'),(dx,dy)=>api.move(dx,dy));
  for(const edge of document.querySelectorAll('.edge'))drag(edge,(dx,dy)=>api.resize(edge.dataset.edge,dx,dy));
  $('min').addEventListener('click',()=>api.collapse(true));
  api.onMode(collapsed=>document.body.classList.toggle('is-bubble',collapsed));
  // The bubble: drag it anywhere; a click (no drag) expands the card again.
  {
    const bubble=$('bubble');let lastX=0,lastY=0,moved=0;
    bubble.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      bubble.setPointerCapture(event.pointerId);lastX=event.screenX;lastY=event.screenY;moved=0;event.preventDefault();
    });
    bubble.addEventListener('pointermove',event=>{
      if(!bubble.hasPointerCapture(event.pointerId))return;
      const dx=Math.round(event.screenX-lastX),dy=Math.round(event.screenY-lastY);
      if(!dx&&!dy)return;
      lastX+=dx;lastY+=dy;moved+=Math.abs(dx)+Math.abs(dy);
      if(moved>4)api.move(dx,dy);
    });
    const drop=expand=>event=>{
      if(!bubble.hasPointerCapture(event.pointerId))return;
      bubble.releasePointerCapture(event.pointerId);
      if(expand&&moved<=4)api.collapse(false);
    };
    bubble.addEventListener('pointerup',drop(true));
    // A cancelled pointer (pen/touch or the window losing focus) must not leave the bubble captured.
    bubble.addEventListener('pointercancel',drop(false));
  }
  $('pop').addEventListener('click',()=>api.pop());
  $('close').addEventListener('click',()=>api.close());
})();
