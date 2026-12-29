(function(root){
'use strict';
// The one thing shown after a capture, shaped like a tooltip. Copied only: a small line that leaves after two seconds,
// with nothing to press. Saved: the same line with a little picture (press it to edit) and two icons. A failure uses
// the same line. It rises above the page the way the update card does (a 'passive' overlay), never takes the focus,
// waits while the pointer or the keyboard is on it, and Escape closes it. Like the Windows snipping tool's note,
// it sits at the bottom centre, clear of the vertical tab strip on either edge.
let timer=0,visible=false,fade=0,hold=0;
const HOLD={tip:2000,message:4000,saved:3000};const el=()=>document.getElementById('captureToast');
// The shell's own translator (ui/app.js defines `t` in the shared script scope) and, if this card ever runs without
// it, the same dictionary through KINAN_I18N. Never a raw key in either language.
// The shell's bridge is its own `api` global (ui/app.js); `window.api` is only a fallback for other hosts.
function bridgeApi(){try{if(typeof api==='object'&&api)return api}catch{}return root.api||null}
function tr(key){
  try{if(typeof t==='function')return t(key)}catch{}
  const i18n=root.KINAN_I18N;
  try{if(i18n&&typeof locale==='string')return i18n.t(locale,key)}catch{}
  return i18n?i18n.t('ar',key):key;
}
function statusKey(result){
  if(result.messageKey)return result.messageKey;
  if(result.format==='pdf')return result.saved?'screenshotToastPdfSaved':'screenshotPdfFailed';
  if(result.copied&&result.saved)return 'screenshotToastCopiedSaved';
  if(result.copied)return 'screenshotToastCopied';
  if(result.saved){
    if(result.copyReason==='split')return 'screenshotToastSplit';
    if(result.copyReason==='too-large')return 'screenshotToastTooLarge';
    if(result.copyReason==='copy-failed')return 'screenshotToastCopyFailed';
    if(result.copyReason==='private')return 'screenshotToastPrivate';
    return 'screenshotToastSaved';
  }
  return 'screenshotFailed';
}
// Every action is the shared expanding row action (KinanMotion.action): an icon at rest that grows to icon + name under
// the pointer or the keyboard, like the clipboard and downloads rows.
function action(label,icon,run){
  return root.KinanMotion.actionEl({label:tr(label),name:icon},()=>run());
}
function node(tag,className,text){
  const el=document.createElement(tag);
  if(className)el.className=className;
  if(text!==undefined)el.textContent=text;
  return el;
}
const PICTURE=/\.(png|jpe?g|webp)$/i;
// Which of the three shapes this result takes.
const shapeOf=result=>result.messageKey?'message':result.saved?'saved':'tip';
function build(result){
  const shape=shapeOf(result),parts=[];
  const file=shape==='saved'&&!result.private&&Array.isArray(result.files)&&result.files.length===1&&PICTURE.test(result.files[0])?result.files[0]:'';
  const picture=shape==='saved'&&typeof result.thumb==='string'&&result.thumb.startsWith('data:image/');
  const mark=node('span','capture-toast-mark');mark.setAttribute('aria-hidden','true');
  mark.appendChild(root.KinanIcons.el(shape==='message'?'info':'check'));parts.push(mark);
  if(picture){
    const image=document.createElement('img');image.src=result.thumb;image.alt='';
    if(file){
      const button=node('button','capture-toast-thumb');button.type='button';button.appendChild(image);
      button.dataset.kTip=tr('screenshotEdit');button.setAttribute('aria-label',tr('screenshotEdit'));
      button.addEventListener('click',event=>{event.stopPropagation();void edit(file)});
      parts.push(button);
    }else{const frame=node('span','capture-toast-thumb');frame.appendChild(image);parts.push(frame)}
  }
  parts.push(node('p','capture-toast-status',tr(statusKey(result))));
  if(shape==='saved'){
    const actions=node('div','capture-toast-actions km-actions');
    if(file)actions.appendChild(action('screenshotEdit','edit',()=>{void edit(file)}));
    actions.appendChild(action('screenshotOpenFolder','folder',()=>{void bridgeApi()?.captureFolderOpen?.()}));
    parts.push(actions);
  }
  return parts;
}async function edit(file){
  const bridge=bridgeApi();
  if(!bridge||typeof bridge.captureEditLoad!=='function')return;
  const loaded=await bridge.captureEditLoad(file).catch(()=>null);
  if(!loaded||!loaded.dataUrl){say(loaded?.error==='too-large'?'screenshotEditTooLarge':'screenshotActionFailed');return}
  const editor=root.KinanEditor;
  if(!editor||typeof editor.open!=='function')return;
  hide();
  editor.open(loaded);
}
// The shell's plain notice is drawn under a live page, so a message about a capture uses the card.
function say(key){show({messageKey:key})}
async function canRead(){
  try{return (await bridgeApi()?.captureOcr?.(null))?.available===true}catch{return false}
}
async function pin(file){
  const result=await bridgeApi()?.capturePin?.(file)?.catch(()=>null);
  if(!result?.ok)say(result?.error==='too-many'?'screenshotPinTooMany':result?.error==='too-large'?'screenshotEditTooLarge':'screenshotActionFailed');
}
async function readText(file){
  const result=await bridgeApi()?.captureOcr?.(file)?.catch(()=>null);
  if(!result?.ok){say(result?.error==='empty'?'screenshotOcrEmpty':result?.error==='too-large'?'screenshotEditTooLarge':'screenshotActionFailed');return}
  const area=node('textarea','capture-ocr-text');
  area.readOnly=true;area.rows=6;area.dir='auto';area.value=result.text;area.setAttribute('aria-label',tr('screenshotOcrTitle'));
  popView('screenshotOcrTitle','read-text',[node('p','site-info-note',tr(result.copied?'screenshotOcrCopied':'screenshotOcrSelect')),area]);
  area.focus();area.select();
}
// Recent screenshots and the text read from one are small views of the screenshot popover, not a dialog of their own.
function popView(titleKey,icon,content){
  const panel=document.getElementById('screenshotPopover');if(!panel)return;
  if(typeof activeModal!=='undefined'&&activeModal)closeDialog();
  if(panel.hidden)void openScreenshotPopover();
  const heading=node('div','chrome-popover-heading'),title=node('strong'),tools=node('div','chrome-popover-heading-tools');
  title.append(root.KinanIcons.el(icon),document.createTextNode(tr(titleKey)));
  for(const [key,name,mark] of [['back','back','captureBack'],['close','close','captureClose']]){
    const button=node('button');button.type='button';button.dataset[mark]='';button.dataset.kTip=tr(key);
    button.setAttribute('aria-label',tr(key));button.appendChild(root.KinanIcons.el(name));tools.appendChild(button);
  }
  heading.append(title,tools);
  const body=node('div','site-info-body');body.append(...content);
  panel.replaceChildren(heading,body);
  panel.setAttribute('aria-label',tr(titleKey));
  placeScreenshotPopover();
}
async function openHistory(){
  const result=await bridgeApi()?.captureHistory?.()?.catch(()=>null);
  if(!result?.ok){say(result?.error==='private'?'screenshotHistoryPrivate':'screenshotActionFailed');return}
  const readable=await canRead();
  const list=node('ul','capture-history');
  if(!result.items.length)list.appendChild(node('li','site-info-note',tr('screenshotHistoryEmpty')));
  for(const item of result.items){
    const row=document.createElement('li');
    const image=document.createElement('img');image.alt='';if(String(item.thumb).startsWith('data:image/'))image.src=item.thumb;
    const name=document.createElement('bdi');name.textContent=item.name;
    const actions=node('div','capture-toast-actions km-actions');
    actions.appendChild(action('screenshotEdit','edit',()=>{closeScreenshotPopover();void edit(item.name)}));
    actions.appendChild(action('screenshotPin','pin',()=>{void pin(item.name)}));
    if(readable)actions.appendChild(action('screenshotReadText','read-text',()=>{void readText(item.name)}));
    const text=node('div','capture-history-text');text.append(name,actions);
    row.append(image,text);list.appendChild(row);
  }
  popView('screenshotHistory','history',[list]);
}
function arm(){
  clearTimeout(timer);
  // The pointer or focus leaving a message that is already going must not cancel its removal: it stayed hidden but
  // counted as open, with the shell over the page.
  if(!visible)return;
  clearTimeout(fade);
  timer=setTimeout(hide,hold);
}
function show(result){
  const node=el();if(!node)return;
  const data=result||{};
  node.replaceChildren(...build(data));
  node.dataset.shape=shapeOf(data);hold=HOLD[node.dataset.shape];
  node.hidden=false;visible=true;
  requestAnimationFrame(()=>{if(visible)node.classList.add('is-in')});
  if(typeof root.overlay==='function')root.overlay();
  arm();
}function hide(){
  const node=el();clearTimeout(timer);clearTimeout(fade);
  if(!node||node.hidden){visible=false;return}
  node.classList.remove('is-in');visible=false;
  // The shell comes down only once the card is really hidden: asked while it was still fading, it stayed raised over
  // the page, and the page (or the next region picker) got no mouse until something else asked again.
  fade=setTimeout(()=>{node.hidden=true;node.replaceChildren();if(typeof root.overlay==='function')root.overlay()},180);
}
function init(){
  const node=el();if(!node)return;
  node.addEventListener('mouseenter',()=>clearTimeout(timer));
  node.addEventListener('mouseleave',arm);
  // The card also waits while the keyboard is inside it.
  node.addEventListener('focusin',()=>clearTimeout(timer));
  node.addEventListener('focusout',event=>{if(!node.contains(event.relatedTarget))arm()});
  // Unified editor: the PDF mode hands a picked picture to this same picture editor.
  bridgeApi()?.onOpenImageEditor?.(payload=>{
    const editor=root.KinanEditor;
    if(!payload?.dataUrl||!editor||typeof editor.open!=='function')return;
    hide();
    editor.open(payload);
  });
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||!visible)return;
    event.stopPropagation();hide();
  },true);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
else init();
root.KinanCaptureToast=Object.freeze({show,hide,statusKey,openHistory});
})(typeof window==='object'?window:globalThis);
