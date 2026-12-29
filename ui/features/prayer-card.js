'use strict';
// Home's prayer-times card: loading the timings and drawing them (moved verbatim from ui/app.js; same global scope, loads right after it).
let prayerData=null,prayerStatus='loading',prayerBusy=false,prayerFetchDay=null,lastPrayerAttempt=0;
async function loadJeddahPrayers(force=false){
  if(prayerBusy)return;
  const day=PRAYER.keyFor(new Date(),prayerData?.timezone);
  if(!force&&prayerFetchDay===day&&prayerStatus==='ready')return;
  if(!force&&prayerStatus==='unavailable'&&Date.now()-lastPrayerAttempt<5*60*1000)return;
  lastPrayerAttempt=Date.now();
  prayerBusy=true;prayerStatus=prayerData?.date===day?'ready':'loading';
  try{
    const result=await api.prayerTimings();
    if(result?.ok && result.date===PRAYER.keyFor(new Date(),result.timezone) && result.today){
      prayerData=result;prayerStatus='ready';prayerFetchDay=result.date;
    }else{prayerData=null;prayerStatus='unavailable';prayerFetchDay=null}
  }catch{prayerData=null;prayerStatus='unavailable';prayerFetchDay=null}
  finally{prayerBusy=false;updatePrayerUI()}
}
function updatePrayerUI(){
  if(!homeActive()||pref.home.sections.prayer===false)return;
  const display=$('prayerLive');if(!display)return;
  const state=prayerData&&prayerData.date===PRAYER.keyFor(new Date(),prayerData.timezone)?prayerData:null;
  if(!state||prayerStatus!=='ready'){
    const statusKey='status:'+locale+':'+prayerStatus;
    if(display.dataset.prayerPhase===statusKey)return;
    display.dataset.prayerPhase=statusKey;
    display.innerHTML='<div class="prayer-loading">'+esc(t(prayerStatus==='unavailable'?'prayerUnavailable':'prayerLoading'))+'</div>'+
      (prayerStatus==='unavailable'?'<button type="button" class="prayer-refresh" data-refresh-prayers>'+esc(t('prayerRefresh'))+'</button>':'');
    return;
  }
  const now=Date.now();
  const phase=PRAYER.phase(state.yesterday,state.today,state.tomorrow,now);
  if(!phase){display.textContent=t('prayerUnavailable');return}
  const upcoming=phase.mode==='active'?phase.next:phase.prayer;
  const until=phase.nextAt;
  const phaseSignature=[locale,state.date,upcoming,until].join('|');
  if(display.dataset.prayerPhase===phaseSignature)return;
  display.dataset.prayerPhase=phaseSignature;
  // The city (the weather card's, Jeddah as fallback); Umm al-Qura is named only when it is the method used.
  display.title=(state.city?state.city+' · ':'')+(state.method===4?t('prayerMethod')+' · ':'')+t('prayerSource');
  // Only the prayer and its time: no "next prayer" label and no countdown.
  display.innerHTML='<div class="prayer-current-row"><div class="prayer-current-name"><strong>'+esc(t('prayer'+upcoming))+'</strong></div><span class="prayer-time-main">'+esc(PRAYER.hhmm(until,locale,state.timezone))+'</span></div>';

}
