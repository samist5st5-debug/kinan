'use strict';
// Chromium may retain successive entries at the exact same URL after scripted
// redirects/pushState. One browser-button gesture should reach a different page.
// Land at the far edge of a duplicate group, keeping Forward/Back truthful. Extracted unchanged
// from targetIndex (audit B-ش4); the navigation decision itself is not changed.
function farEdgeIndex(entries,target,direction){
 while(target+direction>=0&&target+direction<entries.length&&entries[target+direction]?.url===entries[target]?.url)target+=direction;
 return target;
}
function targetIndex(history,direction){
 if(!history||![-1,1].includes(direction))return -1;
 try{const entries=history.getAllEntries(),current=history.getActiveIndex();let target=current+direction;if(target<0||target>=entries.length)return -1;const url=entries[current]?.url;
 while(target+direction>=0&&target+direction<entries.length&&entries[target]?.url===url)target+=direction;
 if(entries[target]?.url===url)return -1;
 return farEdgeIndex(entries,target,direction);
 }catch{return -1}
}
function traverse(wc,direction){if(!wc||wc.isDestroyed())return false;const h=wc.navigationHistory,index=targetIndex(h,direction);if(index<0)return false;h.goToIndex(index);return true}
module.exports={targetIndex,traverse};
