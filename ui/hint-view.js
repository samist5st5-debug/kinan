'use strict';
// The tip view's page (electron/hint-view.js): main calls render() with the tip's lines, direction and the colours and
// type the shell's own tip has in the active theme; it resolves once the tip is laid out (fonts ready, and two frames
// when the view is on screen), so main places and shows the view with the new tip in it.
window.render=function render(data){
  const root=document.documentElement,tip=document.getElementById('tip'),s=data.style||{};
  const set=(name,value)=>root.style.setProperty(name,String(value));
  set('--tip-fg',s.fg);set('--tip-bg',s.bg);set('--tip-border',s.border);set('--tip-border-width',s.borderWidth);
  set('--tip-radius',s.radius);set('--tip-padding',s.padding);set('--tip-font',s.fontFamily);set('--tip-size',s.fontSize);
  set('--tip-line',s.lineHeight);set('--tip-weight',s.fontWeight);
  root.dir=data.dir==='ltr'?'ltr':'rtl';root.lang=root.dir==='ltr'?'en':'ar';
  tip.classList.toggle('one-line',s.nowrap===true);
  const lines=Array.isArray(data.lines)?data.lines:[];
  if(lines.length>1){const ul=document.createElement('ul');for(const line of lines){const li=document.createElement('li');li.textContent=line;ul.append(li)}tip.replaceChildren(ul)}
  else tip.textContent=lines[0]||'';
  // Owner O2 (tips cut off): the size these words need here, at the width the shell asked for (one line: their own width),
  // with this view's fonts; main grows the view to it and keeps it inside the window.
  const measure=()=>{
    const asked=Number(data.width)>0?Number(data.width):0;
    tip.style.height='auto';tip.style.overflow='visible';tip.style.width=s.nowrap===true||!asked?'max-content':asked+'px';
    const box=tip.getBoundingClientRect(),need={width:Math.ceil(Math.max(box.width,tip.scrollWidth)),height:Math.ceil(Math.max(box.height,tip.scrollHeight))};
    tip.style.width=tip.style.height=tip.style.overflow='';
    return need;
  };
  // A hidden view draws no frames: then the fonts being ready is enough (after 20 ms), and the frame comes once it is shown.
  const drawn=new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))));
  return document.fonts.ready.then(()=>Promise.race([drawn,new Promise(resolve=>setTimeout(()=>resolve(true),20))])).then(measure);
};
