/* KINAN PDF editor: its own in-page dialogs (owner 2026-12-08: no Windows message boxes in the editor).
 * The same shape as the shell's kinanConfirm (ui/app-toolbar.js): a shade, a card with a close button, a title, a detail
 * line, optional content and a row of buttons; theme variables only (pdf-editor.css .kpdf-dialog).
 *   ask({title, detail, kind:'question'|'warning'|'error'|'info', body:Node, buttons:[{id,label,primary,danger}],
 *        cancel:'cancel', name:'close'}) -> Promise<button id> (Escape, the shade and the close button answer `cancel`).
 * One dialog at a time: a new one answers the open one with its cancel first. */
(function(){
'use strict';
window.KinanPdfDialog={create({h,t,icon}){
 let current=null;
 function close(answer){
  const c=current;if(!c)return;current=null;
  document.removeEventListener('keydown',c.keys,true);
  c.root.remove();
  try{c.returnTo?.focus?.({preventScroll:true})}catch{}
  c.resolve(answer);
 }
 function ask({title='',detail='',kind='question',body=null,buttons=[],cancel='cancel',name='',wide=false,canDismiss=()=>true}={}){
  if(current&&!current.canDismiss())return Promise.resolve(cancel);
  if(current)close(current.cancel);
  return new Promise(resolve=>{
   const returnTo=document.activeElement instanceof HTMLElement?document.activeElement:null;
   const row=h('div',{class:'kpdf-dialog-row'});
   for(const b of buttons)row.append(h('button',{type:'button',class:'kpdf-btn'+(b.primary?' primary':'')+(b.danger?' danger':''),'data-answer':b.id,disabled:b.disabled,
    onclick:()=>close(b.id)},b.icon?h('span',{html:icon(b.icon,18)}).firstChild:null,h('span',{text:b.label})));
   const mark=kind==='warning'||kind==='error'?h('span',{class:'kpdf-dialog-mark is-'+kind,html:icon(kind==='error'?'alert':'info',22)}):null;
   const card=h('section',{class:'kpdf-dialog-card'+(wide?' is-wide':''),role:kind==='warning'||kind==='error'?'alertdialog':'dialog','aria-modal':'true','aria-label':title},
    h('button',{type:'button',class:'k-ib kpdf-dialog-close','aria-label':t('close'),title:t('close'),'data-answer':cancel,onclick:()=>close(cancel),html:icon('close',18)}),
    h('div',{class:'kpdf-dialog-head'},mark,h('h2',{dir:'auto',text:title})),
    detail?h('p',{class:'kpdf-dialog-detail',dir:'auto',text:detail}):null,
    body,row);
   const root=h('div',{class:'kpdf-dialog','data-dialog':name||null,onpointerdown:e=>{if(e.target===root&&canDismiss())close(cancel)}},card);
   const keys=e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(canDismiss())close(cancel);return}
    if(e.key==='Enter'&&!e.target.closest('textarea,button,select')){const p=buttons.find(b=>b.primary&&!b.disabled);if(p){e.preventDefault();e.stopPropagation();close(p.id)}return}
    if(e.key==='Tab'){const list=[...card.querySelectorAll('button:not(:disabled),input,select,textarea,[tabindex="0"]')].filter(x=>x.offsetParent);if(!list.length)return;
     const i=list.indexOf(document.activeElement);if(e.shiftKey&&i<=0){e.preventDefault();list[list.length-1].focus()}else if(!e.shiftKey&&i===list.length-1){e.preventDefault();list[0].focus()}}
    e.stopPropagation();
   };
   current={root,resolve,cancel,keys,returnTo,canDismiss};
   document.addEventListener('keydown',keys,true);
   document.body.append(root);
   (card.querySelector('input,textarea')||row.querySelector('.primary')||row.querySelector('button'))?.focus();
  });
 }
 return {ask,close:()=>close(current?.cancel),isOpen:()=>!!current};
}};
})();
