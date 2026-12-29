 (function installSelectScrolling(){
 // Lists open downward everywhere (theme-system.css). Before one opens, the page around the field scrolls so the list
 // fits under it: the nearest scrolling box moves up by what is missing (never past its end).
 const SELECT_LIST_MAX=320;
 function roomForSelect(select){
  if(!(select instanceof HTMLSelectElement)||select.disabled)return;
  const want=Math.min(SELECT_LIST_MAX,select.options.length*36+20)+10,r=select.getBoundingClientRect();
  let box=select.parentElement;
  while(box&&box!==document.body){const y=getComputedStyle(box).overflowY;if((y==='auto'||y==='scroll')&&box.scrollHeight>box.clientHeight)break;box=box.parentElement}
  if(!box||box===document.body)return;
  const bottom=Math.min(box.getBoundingClientRect().bottom,innerHeight),missing=want-(bottom-r.bottom);
  if(missing>0)box.scrollTop=Math.min(box.scrollTop+missing,box.scrollHeight-box.clientHeight);
 }
 document.addEventListener('mousedown',e=>{if(e.button===0&&e.target instanceof HTMLSelectElement)roomForSelect(e.target)},true);
 document.addEventListener('keydown',e=>{if(e.target instanceof HTMLSelectElement&&[' ','Enter','ArrowDown','ArrowUp'].includes(e.key)&&(e.altKey||e.key===' '||e.key==='Enter'))roomForSelect(e.target)},true);
 })();
