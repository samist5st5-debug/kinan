'use strict';
// One focus rule for every popover and sheet of the shell (UI audit B6, owner decision 2026-12-05). Before this each
// surface did its own thing: the downloads list and the main menu left focus on their button, the sports sheet took its
// ×, the search-engine page focused nothing, and the canvas gave focus back to <body> instead of its button.
//  - On open, focus moves to the surface's first control (KinanFocus.first): in a search surface its search field; a
//    close button only when the surface has nothing else.
//  - On close (Esc, a press outside, the opener pressed again, a button inside) focus returns to the control that
//    opened it, unless the user has already put it somewhere else (a press on another control keeps that control).
// Used by the downloads list (app-panels.js), the extensions card (app-managers.js), tab search (app-toolbar.js), the
// main menu (kinan-experience.js / app.js hideMenu), every sheet drawn by showDialog (app-toolbar.js; closeDialog in
// app-autofill.js already returns focus) and the spatial canvas (canvas.js). scripts/focus-rule-runtime.js checks it.
const KinanFocus=(()=>{
 const CONTROLS='button,[href],input:not([type=hidden]),select,textarea,[tabindex]';
 const CLOSE='[data-close-dialog],.dialog-close,[data-close],.kx-sheet-close,[data-league-close]';
 const SEARCH='input[type=search],[role=searchbox],input[type=text],input:not([type])';
 const shown=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[hidden],[inert]')};
 function first(surface,{search=false}={}){
  if(!surface)return null;
  const all=[...surface.querySelectorAll(CONTROLS)].filter(e=>!e.disabled&&e.tabIndex>=0&&shown(e));
  if(search){const field=all.find(e=>e.matches(SEARCH));if(field)return field}
  return all.find(e=>!e.matches(CLOSE))||all[0]||null;
 }
 const openers=new WeakMap();
 const usable=e=>e instanceof HTMLElement&&e!==document.body&&e.isConnected;
 // opener: the control that opened the surface (default: the focused control, when it is outside the surface).
 // focus:false records the opener only (a surface that opens by itself, such as a finished download, takes no focus).
 // A surface opened by a shortcut while the web page holds the keyboard (the shell is not focused) has no opener: on
 // close nothing in the shell takes the focus back from the page.
 function opened(surface,{opener=null,search=false,focus=true}={}){
  if(!surface)return;
  const active=document.activeElement,from=!document.hasFocus()?null:usable(opener)?opener:usable(active)&&!surface.contains(active)?active:null;
  openers.delete(surface);if(from)openers.set(surface,from);
  if(!focus)return;
  const move=()=>{if(!surface.isConnected||!shown(surface)||surface.contains(document.activeElement))return;first(surface,{search})?.focus({preventScroll:true,focusVisible:false})};
  move();if(!surface.contains(document.activeElement))requestAnimationFrame(move);
 }
 function closed(surface,{opener=null}={}){
  const to=usable(opener)?opener:surface?openers.get(surface):null;if(surface)openers.delete(surface);
  const back=inside=>{const active=document.activeElement;
   const lost=!active||active===document.body||active===document.documentElement||!active.isConnected||inside&&!!surface?.contains(active);
   if(lost&&usable(to)&&to.getClientRects().length&&!to.closest('[hidden],[inert]'))to.focus({preventScroll:true,focusVisible:false})};
  back(true);
  // A press outside closes on pointerdown, and the press itself then moves focus to <body> (an empty spot): look again
  // once the press is over. A press on another control has given that control the focus by then, and it keeps it.
  setTimeout(()=>back(false),0);
 }
 return Object.freeze({first,opened,closed});
})();
