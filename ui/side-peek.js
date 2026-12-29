'use strict';
// The sidebar's peek view's page (electron/side-peek-view.js). Main calls render() with two pictures of the shell's own
// bar (at rest, and with every button in its hover look), hot(key) as the pointer moves over a button, and slide(true /
// false) to bring the bar in from its window edge and take it away. Only transform moves: the view itself never resizes.
let data=null,motion=null;
const off=()=>data&&data.side==='right'?'translateX(100%)':'translateX(-100%)';
const reduced=()=>!!window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// Motion tokens from ui/kinan-motion.css (this view loads it; it has no KinanMotion script of its own).
const css=(name,fb)=>getComputedStyle(document.body).getPropertyValue(name).trim()||fb;
const tok=(name,fb)=>{const n=parseFloat(css(name,''));return Number.isFinite(n)?n:fb};
window.render=function render(next){
  data=next||{};
  const bar=document.getElementById('bar'),rest=document.getElementById('rest'),hots=document.getElementById('hots');
  if(motion){motion.cancel();motion=null}
  bar.classList.add('parked');bar.style.transform=off();
  for(const el of [bar,rest]){el.style.width=data.width+'px';el.style.height=data.height+'px'}
  hots.replaceChildren(...(data.buttons||[]).map(b=>{
    const el=document.createElement('div');el.className='hot';el.dataset.key=b.key;
    Object.assign(el.style,{left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px',
      backgroundImage:data.hover?'url("'+data.hover+'")':'none',backgroundSize:data.width+'px '+data.height+'px',backgroundPosition:(-b.x)+'px '+(-b.y)+'px'});
    return el}));
  rest.src=data.rest||'';
  const decode=Promise.all([rest.decode().catch(()=>{}),data.hover?(()=>{const i=new Image();i.src=data.hover;return i.decode().catch(()=>{})})():null]);
  return decode.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))).then(()=>true);
};
window.hot=function hot(key){
  for(const el of document.querySelectorAll('.hot'))el.classList.toggle('on',!!key&&el.dataset.key===key);
  return true;
};
// In: from the window edge, ease-out (the shell's own slide was 180ms). Out: shorter, ease-in. Either one starts from where
// the bar is now, so a fold that is called back mid-way turns round without a jump.
window.slide=function slide(open){
  const bar=document.getElementById('bar');if(!data)return Promise.resolve(false);
  const from=getComputedStyle(bar).transform,to=open?'translateX(0px)':off();
  if(motion){motion.cancel();motion=null}
  bar.classList.remove('parked');
  bar.style.transform=to;
  if(!open)window.hot('');
  if(reduced())return Promise.resolve(true);
  const run=motion=bar.animate([{transform:from==='none'?'translateX(0px)':from},{transform:to}],{duration:tok(open?'--t-quick':'--t-fast',open?160:120),easing:open?css('--ease-settle','ease-out'):css('--ease-exit','ease-in')});
  return run.finished.then(()=>{if(motion===run)motion=null;if(!open&&motion===null)bar.classList.add('parked');return true},()=>false);
};
