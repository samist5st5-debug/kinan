 function openSettings(which='profile'){
  const raw=which;
  which=SECTION_ALIAS[which]||which;
  // A saved link to the notes opens the notes page.
  if(raw==='priceWatch')groupState.set('extensions:priceWatch',true);
  // The gear on the editor's start page opens its card (Sami's design 2026-12-12).
  if(raw==='pdfEditor')groupState.set('extensions:pdfEditor',true);
  section=nav.some(x=>x[0]===which)?which:'profile';extAdvanced=null;hideMenu();revealSettingsNav=true;
  const found=getBrowser().tabs.find(x=>x.url==='kinan://settings');
  Promise.resolve(found?api.activate(found.id):api.newTab('kinan://settings'))
   .then(()=>{drawSettings();if(raw==='pdfEditor')document.querySelector('#settingsView [data-kx-addon="pdfEditor"]')?.scrollIntoView({block:'start'})}).catch(()=>{});
 }
