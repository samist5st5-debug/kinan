'use strict';
// Escape untrusted text or a quoted attribute value in generated markup.
function escapeHtml(value){
 return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
}
module.exports={escapeHtml};
