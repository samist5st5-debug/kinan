'use strict';
// Chrome's rule for window.close() from a page (LocalDOMWindow::close): only a window a script opened, or a tab that
// has a single history entry, may be closed by its own script; anywhere else the call is ignored and the page stays.
// Electron turns that rule off for every page, so KINAN applies it itself (page-preload.js asks, main.js decides).
function mayScriptClose({openedByScript=false,historyLength=Infinity}={}){
 return openedByScript===true||(Number.isFinite(historyLength)&&historyLength<=1);
}
module.exports={mayScriptClose};
