'use strict';
// The command and menu use the same tab search popup as the toolbar button.
function tabSearchDialog(){
  if(activeModal)closeDialog();
  if(!$('tabOverflowMenu').hidden){$('tabSearchInput')?.focus();return}
  return openTabOverflow();
}
