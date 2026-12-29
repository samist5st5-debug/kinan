/* Home day and weather cards for KINAN Browser: markup and ticking only. Preferences live in widget-preferences.js and
   the forecast comes from electron/weather-service.js through the weather-data channel, for the place
   electron/device-location.js resolves from the device. Nothing here touches the network.
   0.9.151: one design for the clock and the date, a sun or a moon instead of the AM/PM letters, and illustrated sky
   scenes for the weather in natural colours that sit on any card mode. Units are the ones Arab countries use. */
(function(root){
  'use strict';
  const S=(body,extra='')=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"'+extra+'>'+body+'</svg>';
  const ICONS=Object.freeze({
    pin:S('<path d="M12 21s-6.5-5.4-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21z"/><circle cx="12" cy="10" r="2.3"/>')
  });
  const ARROW_UP=S('<path d="M12 19V5M6 11l6-6 6 6"/>',' class="wx-arrow"'),ARROW_DOWN=S('<path d="M12 5v14M6 13l6 6 6-6"/>',' class="wx-arrow"');
  const DROP='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c3.2 4.2 5.5 7.4 5.5 10.2a5.5 5.5 0 0 1-11 0c0-2.8 2.3-6 5.5-10.2z" fill="#4aa3f5"/></svg>';
  const DUST_HEAVY=150,DUST_MODERATE=50,RAIN_SHOWN=20,HOURS_SHOWN=6;
  function isDaytime(data,now=new Date()){
    const rise=Date.parse(data?.sunrise||''),set=Date.parse(data?.sunset||''),at=now.getTime();
    if(Number.isFinite(rise)&&Number.isFinite(set)&&set>rise)return at>=rise&&at<set;
    const hour=now.getHours();return hour>=6&&hour<18;
  }
  function iconKey(code,day,dust){
    const c=Number(code);
    if([95,96,99].includes(c))return 'thunder';
    if([71,73,75,77,85,86].includes(c))return 'snow';
    if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(c))return 'rain';
    if([45,48].includes(c))return 'fog';
    if(Number(dust)>=DUST_HEAVY)return 'dust';
    if(c===3)return 'cloud';
    if([1,2].includes(c))return day?'partDay':'partNight';
    return day?'sun':'moon';
  }
  const conditionKey=code=>{
    const c=Number(code);
    if(c===0)return 'wxClear';if([1,2].includes(c))return 'wxPartly';if(c===3)return 'wxCloudy';if([45,48].includes(c))return 'wxFog';
    if([51,53,55,56,57].includes(c))return 'wxDrizzle';if([61,63,65,66,67,80,81,82].includes(c))return 'wxRain';
    if([71,73,75,77,85,86].includes(c))return 'wxSnow';if([95,96,99].includes(c))return 'wxThunder';return 'wxClear';
  };
  const num=v=>v!==null&&v!==''&&v!==undefined&&Number.isFinite(Number(v));
  const dustKey=dust=>!num(dust)?'':dust>=DUST_HEAVY?'wxDustHigh':dust>=DUST_MODERATE?'wxDustMid':'wxDustLow';
  // Celsius and km/h: the units Arab countries use.
  const temp=c=>num(c)?Math.round(Number(c))+'°':'—';
  const wind=kmh=>num(kmh)?String(Math.round(Number(kmh))):'—';

  // Sky scenes, 64×64, drawn in layers: soft light, depth and a highlight. One set of gradients per page (ids are
  // shared, the definitions identical), so many scenes on one page cost nothing extra.
  const DEFS='<defs>'+
    '<radialGradient id="wxSunCore" cx=".38" cy=".34" r=".72"><stop offset="0" stop-color="#fffbe6"/><stop offset=".38" stop-color="#ffe07a"/><stop offset=".78" stop-color="#ffb52e"/><stop offset="1" stop-color="#ff9a1f"/></radialGradient>'+
    '<radialGradient id="wxSunHalo"><stop offset=".45" stop-color="#ffcf55" stop-opacity=".55"/><stop offset="1" stop-color="#ffcf55" stop-opacity="0"/></radialGradient>'+
    '<linearGradient id="wxRay" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd25a" stop-opacity="0"/><stop offset="1" stop-color="#ffc23a"/></linearGradient>'+
    '<radialGradient id="wxMoonBody" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fffdf3"/><stop offset=".6" stop-color="#ece6ff"/><stop offset="1" stop-color="#c9bff2"/></radialGradient>'+
    '<radialGradient id="wxMoonHalo"><stop offset=".55" stop-color="#d9d2ff" stop-opacity=".22"/><stop offset="1" stop-color="#d9d2ff" stop-opacity="0"/></radialGradient>'+
    '<linearGradient id="wxCloudL" x1=".2" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".65" stop-color="#eef2f8"/><stop offset="1" stop-color="#cfd8e6"/></linearGradient>'+
    '<linearGradient id="wxCloudB" x1=".2" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#e3e9f2"/><stop offset="1" stop-color="#aab6c8"/></linearGradient>'+
    '<linearGradient id="wxCloudD" x1=".2" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#9aa6bb"/><stop offset=".7" stop-color="#6d7a92"/><stop offset="1" stop-color="#55617a"/></linearGradient>'+
    '<linearGradient id="wxDrop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9ad3ff"/><stop offset="1" stop-color="#2f8cf0"/></linearGradient>'+
    '<linearGradient id="wxBolt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3a8"/><stop offset=".5" stop-color="#ffd23f"/><stop offset="1" stop-color="#ff9f1c"/></linearGradient>'+
    '<linearGradient id="wxDust" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e9b877" stop-opacity="0"/><stop offset=".3" stop-color="#d9994f"/><stop offset="1" stop-color="#c47f3a" stop-opacity=".2"/></linearGradient>'+
    '<filter id="wxSoft" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="2.2" stdDeviation="1.8" flood-color="#1b2540" flood-opacity=".22"/></filter>'+
    '<filter id="wxGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'+
    '</defs>';
  const CLOUD_P='M16.5 47.5h30a11 11 0 0 0 1.6-21.9A15 15 0 0 0 19.4 28.6a9.6 9.6 0 0 0-2.9 18.9z';
  const BACK_P='M31 37h21a8.4 8.4 0 0 0 1.1-16.7A11.6 11.6 0 0 0 32.6 21.4 7.8 7.8 0 0 0 31 37z';
  const rays=(cx,cy,r)=>'<g transform="translate('+cx+' '+cy+')">'+Array.from({length:8},(_,i)=>'<rect x="-1.3" y="'+(-r*1.95)+'" width="2.6" height="'+(r*.6)+'" rx="1.3" fill="url(#wxRay)" transform="rotate('+(i*45)+')"/>').join('')+'</g>';
  const sun=(cx,cy,r)=>'<circle cx="'+cx+'" cy="'+cy+'" r="'+(r*2.1)+'" fill="url(#wxSunHalo)"/>'+rays(cx,cy,r)+
    '<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="url(#wxSunCore)"/><circle cx="'+(cx-r*.32)+'" cy="'+(cy-r*.34)+'" r="'+(r*.32)+'" fill="#fff" opacity=".45"/>';
  const moon=(x,y,k)=>'<g transform="translate('+x+' '+y+') scale('+k+')"><circle r="21" fill="url(#wxMoonHalo)"/>'+
    '<path d="M3.5-14.2A14.6 14.6 0 1 0 14.4 6.1 11.6 11.6 0 1 1 3.5-14.2z" fill="url(#wxMoonBody)"/>'+
    '<g fill="#b6abe6" opacity=".55"><circle cx="-6.5" cy="-2" r="2.1"/><circle cx="-2" cy="7" r="1.5"/><circle cx="-8.5" cy="6.5" r="1"/></g></g>';
  const star=(x,y,r)=>'<path d="M'+x+' '+(y-r)+'Q'+x+' '+y+' '+(x+r)+' '+y+'Q'+x+' '+y+' '+x+' '+(y+r)+'Q'+x+' '+y+' '+(x-r)+' '+y+'Q'+x+' '+y+' '+x+' '+(y-r)+'z" fill="#fff"/>';
  const STARS=star(12,13,2.6)+star(53,9,2)+star(9,30,1.4)+'<circle cx="21" cy="6" r=".9" fill="#fff" opacity=".8"/><circle cx="56" cy="24" r=".8" fill="#fff" opacity=".7"/>';
  const cloud=(tone,dx=0,dy=0)=>'<g transform="translate('+dx+' '+dy+')" filter="url(#wxSoft)"><path d="'+CLOUD_P+'" fill="url(#'+(tone==='dark'?'wxCloudD':'wxCloudL')+')"/>'+
    '<path d="M21 31.5a10.5 10.5 0 0 1 15.5-5.6" stroke="#fff" stroke-width="1.6" stroke-linecap="round" fill="none" opacity="'+(tone==='dark'?'.28':'.85')+'"/></g>';
  const back=dark=>'<path d="'+BACK_P+'" fill="url(#'+(dark?'wxCloudD':'wxCloudB')+')" opacity=".95"/>';
  const drop=(x,y)=>'<path d="M'+x+' '+y+'c1.8 2.6 3 4.4 3 5.9a3 3 0 0 1-6 0c0-1.5 1.2-3.3 3-5.9z" fill="url(#wxDrop)" transform="rotate(14 '+x+' '+(y+4)+')"/>';
  const flake=(x,y,r)=>'<g transform="translate('+x+' '+y+')" stroke="#eaf5ff" stroke-width="1.5" stroke-linecap="round">'+[0,60,120].map(a=>'<path d="M0 '+(-r)+'V'+r+'" transform="rotate('+a+')"/>').join('')+'</g>';
  const SCENES=Object.freeze({
    sun:sun(32,32,12.5),
    moon:STARS+moon(33,33,1.2),
    partDay:sun(24,23,9.5)+cloud('light',4,3),
    partNight:STARS+moon(25,22,.78)+cloud('light',4,3),
    cloud:back(false)+cloud('light',-2,3),
    rain:back(true)+cloud('dark',-2,-5)+drop(22,47)+drop(31,50)+drop(40,47),
    thunder:back(true)+cloud('dark',-2,-7)+'<path d="M34.5 38.5l-8.5 12.2h6.3l-4.3 11 13.2-15.4h-6.6l5-7.8z" fill="url(#wxBolt)" filter="url(#wxGlow)"/>'+drop(19,46)+drop(45,46),
    snow:back(false)+cloud('light',-2,-5)+flake(22,51,3.2)+flake(32,56,3.2)+flake(42,51,3.2),
    fog:cloud('light',-2,-7)+'<g stroke-linecap="round" fill="none"><path d="M12 47h40" stroke="#dfe5ee" stroke-width="3"/><path d="M17 53.5h30" stroke="#c9d2df" stroke-width="3"/><path d="M23 60h18" stroke="#b5c0d0" stroke-width="3" opacity=".8"/></g>',
    dust:'<circle cx="31" cy="25" r="12.5" fill="#f3c584" opacity=".5"/><circle cx="31" cy="25" r="8.5" fill="#f7d39c" opacity=".7"/>'+
      '<g fill="none" stroke-linecap="round"><path d="M6 39c9-5 16 5 25 0s16 5 27 0" stroke="url(#wxDust)" stroke-width="3"/><path d="M10 47c8-4 14 4 22 0s13 4 20 1" stroke="url(#wxDust)" stroke-width="2.6"/><path d="M16 55c6-3 11 3 17 0s9 2 13 1" stroke="url(#wxDust)" stroke-width="2.2"/></g>'+
      '<g fill="#c98a45"><circle cx="50" cy="31" r="1.1"/><circle cx="12" cy="31" r=".9"/><circle cx="46" cy="58" r="1"/></g>'
  });
  const scene=(key,size)=>'<svg class="wx-scene" viewBox="0 0 64 64" width="'+size+'" height="'+size+'" aria-hidden="true">'+DEFS+(SCENES[key]||SCENES.sun)+'</svg>';
  // The colour of the soft light behind the card (a little of it, mixed into the card's own surface).
  const skyOf=key=>({sun:'day',partDay:'day',moon:'night',partNight:'night',cloud:'cloud',fog:'cloud',rain:'rain',snow:'rain',thunder:'storm',dust:'dust'})[key]||'day';

  // Day half: a sun from 06:00 to 17:59 and a moon otherwise, in place of the AM/PM letters. An hour and the same hour
  // twelve hours later always fall in different halves, so a 12-hour time never reads twice. The letters stay in the
  // tooltip and the accessible name.
  const HALF_SUN='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><defs><radialGradient id="hmSun" cx=".38" cy=".34" r=".75"><stop offset="0" stop-color="#fff6c9"/><stop offset=".5" stop-color="#ffd54f"/><stop offset="1" stop-color="#ffa21f"/></radialGradient></defs><g stroke="#ffbf3c" stroke-width="1.7" stroke-linecap="round"><path d="M12 2.6v2.1M12 19.3v2.1M2.6 12h2.1M19.3 12h2.1M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M5.4 18.6l1.5-1.5M17.1 6.9l1.5-1.5"/></g><circle cx="12" cy="12" r="4.6" fill="url(#hmSun)"/></svg>';
  const HALF_MOON='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="hmMoon" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffbea"/><stop offset="1" stop-color="#c8bdf5"/></linearGradient></defs><path d="M19.6 14.8A8.2 8.2 0 0 1 9.2 4.4a8.4 8.4 0 1 0 10.4 10.4z" fill="url(#hmMoon)"/><path d="M18.6 4.2l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z" fill="#fff"/></svg>';
  const halfOf=hour=>hour>=6&&hour<18?'sun':'moon';
  const halfIcon=hour=>'<span class="half-mark" data-half="'+halfOf(hour)+'">'+(halfOf(hour)==='sun'?HALF_SUN:HALF_MOON)+'</span>';
  // Hours and times are digits only (Latin numerals); the half is the sun or moon beside them when the clock is 12-hour.
  const partsOf=(at,o)=>{try{return new Intl.DateTimeFormat('en-US',o).formatToParts(at)}catch{return []}};
  const hourOnly=(at,h12)=>partsOf(at,{hour:'numeric',hourCycle:h12?'h12':'h23'}).find(x=>x.type==='hour')?.value||'';
  const hourMinute=(at,h12)=>{const p=partsOf(at,{hour:'numeric',minute:'2-digit',hourCycle:h12?'h12':'h23'}),v=k=>p.find(x=>x.type===k)?.value||'';return v('hour')+':'+v('minute')};
  const hourIsDay=(data,at,dayNow)=>dayNow?isDaytime(data,at):(at.getHours()>=6&&at.getHours()<18);

  // The sun's path today, from sunrise to sunset: the travelled part solid and the sun where it is now; after sunset the
  // path is complete and the dot rests on the horizon.
  function sunArc(data,ctx,h12){
    const {t,esc}=ctx,rise=Date.parse(data.sunrise||''),set=Date.parse(data.sunset||''),now=Date.now();
    if(!Number.isFinite(rise)||!Number.isFinite(set)||set<=rise)return '';
    const day=now>=rise&&now<set,f=day?(now-rise)/(set-rise):(now>=set?1:0);
    const x=90-78*Math.cos(Math.PI*f),y=58-46*Math.sin(Math.PI*f),arc='M12 58A78 46 0 0 1 168 58';
    const time=(at,key)=>'<span><small>'+esc(t(key))+'</small><b dir="ltr">'+esc(hourMinute(new Date(at),h12))+'</b>'+(h12?halfIcon(new Date(at).getHours()):'')+'</span>';
    return '<div class="wx-arc" data-day="'+day+'"><svg class="wx-arc-path" viewBox="0 0 180 66" aria-hidden="true">'+DEFS+'<path d="'+arc+'" class="wx-arc-track"/>'+
      '<clipPath id="wxArcClip"><rect x="0" y="0" width="'+x.toFixed(1)+'" height="66"/></clipPath><path d="'+arc+'" class="wx-arc-done" clip-path="url(#wxArcClip)"/>'+
      '<path d="M4 58h172" class="wx-arc-horizon"/>'+(day?'<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="9" fill="#ffc94a" opacity=".25"/><circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="5.5" fill="url(#wxSunCore)"/>':'<circle cx="'+x.toFixed(1)+'" cy="58" r="4" class="wx-arc-set"/>')+
      '</svg><div class="wx-arc-times">'+time(rise,'wxSunrise')+time(set,'wxSunset')+'</div></div>';
  }
  function weatherHtml(state,shape,ctx){
    const {t,esc}=ctx,data=state.data,h12=ctx.hour12!==false;
    if(state.status!=='ready'||!data?.ok){
      const failed=state.status==='unavailable';
      return '<div class="wx-card wx-empty" data-wx-state="'+esc(state.status)+'">'+scene('cloud',44)+'<div class="wx-empty-text"><strong>'+
        esc(failed?(state.locateFailed?t('wxDetectFailed'):t('weatherError')):t('weatherLoading'))+'</strong></div></div>';
    }
    const day=isDaytime(data),dust=data.airQuality?.dust,today=Array.isArray(data.daily)?data.daily[0]:null;
    const key=iconKey(data.code,day,dust),rain=Number(today?.rainChance),city=String(data.city||'');
    const condition=esc(t(key==='dust'?'wxDust':conditionKey(data.code)))+(day?'':' · '+esc(t('wxNight')));
    const hl=today?'<span class="wx-hl" dir="ltr"><span>'+ARROW_UP+esc(temp(today.tempMax))+'</span><span>'+ARROW_DOWN+esc(temp(today.tempMin))+'</span></span>':'';
    const place='<span class="wx-city" role="button" tabindex="0" data-k-tip="'+esc(ctx.t('kxPlaceChange'))+'" aria-label="'+esc(ctx.t('kxPlaceChange')+': '+city)+'">'+ICONS.pin+'<span>'+esc(city)+'</span></span>';
    const rainChip=num(rain)&&rain>=RAIN_SHOWN?'<span class="wx-rain">'+DROP+'<b dir="ltr">'+Math.round(rain)+'%</b></span>':'';
    const stale=data.stale?' wx-stale':'';
    const hourRow=(list,size)=>list.map((h,i)=>{
      const at=new Date(Date.parse(h.time)),k=iconKey(h.code,hourIsDay(data,at,day),null),pc=Number(h.rainChance);
      const label=i===0&&size>24?esc(t('wxNow')):'<span dir="ltr">'+esc(hourOnly(at,h12))+'</span>'+(h12?halfIcon(at.getHours()):'');
      return {html:'<li><small>'+label+'</small>'+scene(k,size)+'<b dir="ltr">'+esc(temp(h.temperature))+'</b>',pc};
    });
    if(shape!=='full'){
      // Compact: the place and today's range, the temperature with its scene, the condition, then the next four hours.
      const mini=hourRow((Array.isArray(data.hourly)?data.hourly:[]).slice(1,5),22).map(x=>x.html+'</li>').join('');
      return '<div class="wx-card wx-compact'+stale+'" data-sky="'+skyOf(key)+'">'+
        '<div class="wx-top">'+place+hl+'</div>'+
        '<div class="wx-main"><strong class="wx-temp" dir="ltr">'+esc(temp(data.temperature))+'</strong>'+scene(key,64)+'</div>'+
        '<div class="wx-cond"><b>'+condition+'</b><span>'+esc(t('weatherFeels'))+' <b dir="ltr">'+esc(temp(data.apparent))+'</b>'+(rainChip?' · '+rainChip:'')+'</span></div>'+
        (mini?'<ol class="wx-mini">'+mini+'</ol>':'')+'</div>';
    }
    // Expanded: the sun's path, five facts, the next six hours with their rain chance, and five days.
    const hours=hourRow((Array.isArray(data.hourly)?data.hourly:[]).slice(0,HOURS_SHOWN),28),wet=hours.some(h=>h.pc>=RAIN_SHOWN);
    const facts=[[t('weatherFeels'),temp(data.apparent)],[t('weatherHumidity'),Math.round(Number(data.humidity)||0)+'%'],[t('weatherWind'),wind(data.wind)+' '+t('wxKmh')],[t('wxUv'),String(Math.round(Number(data.uvIndex)||0))]];
    if(dustKey(dust))facts.push([t('wxDust'),t(dustKey(dust))]);
    const days=(Array.isArray(data.daily)?data.daily:[]).slice(0,5).map((d,i)=>{
      const name=i===0?t('wxToday'):new Intl.DateTimeFormat(ctx.locale==='ar'?'ar-SA-u-nu-latn':'en-US',{weekday:'short',timeZone:'UTC'}).format(new Date(d.date+'T12:00:00Z'));
      return '<li><small>'+esc(name)+'</small>'+scene(iconKey(d.code,true,null),26)+'<span dir="ltr"><b>'+esc(temp(d.tempMax))+'</b> <small>'+esc(temp(d.tempMin))+'</small></span></li>';
    }).join('');
    return '<div class="wx-card wx-full'+stale+'" data-sky="'+skyOf(key)+'"><div class="wx-top-full"><div class="wx-lead">'+
      '<div class="wx-head">'+scene(key,62)+'<div class="wx-now"><strong class="wx-temp" dir="ltr">'+esc(temp(data.temperature))+'</strong><span class="wx-cond-line">'+condition+'</span></div></div>'+
      '<div class="wx-meta">'+place+rainChip+hl+'</div></div>'+sunArc(data,ctx,h12)+'</div>'+
      '<div class="wx-facts">'+facts.map(([k,v])=>'<span><small>'+esc(k)+'</small><b dir="auto">'+esc(v)+'</b></span>').join('')+'</div>'+
      (hours.length?'<ol class="wx-hours">'+hours.map(h=>h.html+(wet?'<span class="wx-pc" dir="ltr">'+(h.pc>=RAIN_SHOWN?Math.round(h.pc)+'%':'')+'</span>':'')+'</li>').join('')+'</ol>':'')+
      (days?'<ol class="wx-days">'+days+'</ol>':'')+(data.stale?'<small class="wx-note">'+esc(t('wxStale'))+'</small>':'')+'</div>';
  }

  // Clock: one design. Hours and minutes large, the seconds smaller beside them, and the day half as a sun or a moon in
  // 12-hour time. The device's own time zone throughout.
  function timeParts(now,clock,locale){
    const parts=partsOf(now,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:clock.hour12?'h12':'h23'});
    const v=type=>parts.find(x=>x.type===type)?.value||'';
    let period='';
    if(clock.hour12)try{period=new Intl.DateTimeFormat(locale==='ar'?'ar-SA':'en-US',{hour:'numeric',hourCycle:'h12'}).formatToParts(now).find(x=>x.type==='dayPeriod')?.value||''}catch{}
    return {hm:v('hour')+':'+v('minute'),seconds:v('second'),period,half:halfOf(now.getHours())};
  }
  function clockHtml(clock,ctx){
    const {t,esc}=ctx;
    return '<div class="clock-wrap"><time class="digital-time" id="digitalTime" dir="ltr" aria-label="'+esc(t('clock'))+'">'+
      (clock.hour12?'<span id="digitalPeriod" class="digital-period"></span>':'')+
      '<span id="digitalHM"></span><span id="digitalSeconds" class="digital-seconds"></span></time></div>';
  }
  // The sun or moon is a fixed SVG of this file, parsed as SVG (no HTML parser on the clock tick).
  const svgNode=(doc,svg)=>doc.importNode(new DOMParser().parseFromString(svg,'image/svg+xml').documentElement,true);
  function tickClock(doc,clock,locale,now=new Date()){
    const time=doc.getElementById('digitalTime');if(!time)return;
    const p=timeParts(now,clock,locale);
    doc.getElementById('digitalHM').textContent=p.hm;
    const sec=doc.getElementById('digitalSeconds');if(sec)sec.textContent=':'+p.seconds;
    const period=doc.getElementById('digitalPeriod');
    if(period){if(period.dataset.half!==p.half){period.dataset.half=p.half;period.replaceChildren(svgNode(doc,p.half==='sun'?HALF_SUN:HALF_MOON))}period.title=p.period}
    time.setAttribute('aria-label',p.hm+(p.period?' '+p.period:''));
    time.dateTime=now.toISOString();
  }
  // Compact date: the Gregorian day on one line and the Hijri (Umm al-Qura) on the next, or the Hijri first when asked.
  function dateLines(locale,hijriFirst,now=new Date()){
    const g=new Intl.DateTimeFormat(locale==='ar'?'ar-SA-u-ca-gregory-nu-latn':'en-US-u-ca-gregory',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(now);
    let h='';try{h=new Intl.DateTimeFormat(locale==='ar'?'ar-SA-u-ca-islamic-umalqura-nu-latn':'en-US-u-ca-islamic-umalqura',{day:'numeric',month:'long',year:'numeric'}).format(now)}catch{}
    const lines=[{kind:'gregorian',text:g},{kind:'hijri',text:h}].filter(x=>x.text);
    return hijriFirst?lines.reverse():lines;
  }
  function compactDateHtml(ctx,hijriFirst,showGregorian,showHijri){
    const {esc,locale}=ctx;
    const lines=dateLines(locale,hijriFirst).filter(x=>x.kind==='gregorian'?showGregorian:showHijri);
    return '<div class="date-compact">'+lines.map((x,i)=>'<div class="date-line date-line-'+x.kind+(i===0?' date-line-lead':'')+'">'+esc(x.text)+'</div>').join('')+'</div>';
  }
  // Expanded date: a calendar tile (month and day, in the accent) beside the weekday and the dates.
  function calendarHtml(ctx,showGregorian,showHijri,hijriFirst,now=new Date()){
    const {esc,locale}=ctx,culture=locale==='ar'?'ar-SA-u-ca-gregory-nu-latn':'en-US-u-ca-gregory';
    const part=o=>new Intl.DateTimeFormat(culture,o).format(now);
    const lines=dateLines(locale,hijriFirst,now).filter(x=>x.kind==='gregorian'?showGregorian:showHijri);
    const tile=showGregorian?'<span class="cal-tile"><small>'+esc(part({month:'short'}))+'</small><strong>'+esc(part({day:'numeric'}))+'</strong></span>':'';
    const text=lines.map(x=>x.kind==='gregorian'?'<span>'+esc(part({day:'numeric',month:'long',year:'numeric'}))+'</span>':'<small>'+esc(x.text)+'</small>').join('');
    return '<div class="cal">'+tile+'<span class="cal-text"><b>'+esc(part({weekday:'long'}))+'</b>'+text+'</span></div>';
  }
  const api=Object.freeze({ICONS,SCENES,iconKey,isDaytime,conditionKey,dustKey,temp,wind,halfOf,halfIcon,weatherHtml,timeParts,clockHtml,tickClock,dateLines,compactDateHtml,calendarHtml});
  root.KINAN_HOME_WIDGETS=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
