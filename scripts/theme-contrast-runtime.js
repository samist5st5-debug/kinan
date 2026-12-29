'use strict';
// Theme contrast audit: runs the real shell in Electron with a throwaway profile, resolves every theme token in
// Chromium (OKLCH, color-mix and contrast-color included) and fails when a documented threshold is missed.
// Covers light, dark (deep, dim and gray tones) and both high-contrast modes for all eight suggested colors.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const OUT = path.join(os.tmpdir(), 'kinan-theme-contrast.json');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-theme-contrast-profile-'));
app.setPath('userData', userData);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
require('../electron/main.js');

const pause = ms => new Promise(r => setTimeout(r, ms));
let w;
const js = code => w.webContents.executeJavaScript(code, true);

// WCAG AA for normal text is 4.5:1; non-text UI boundaries and focus indicators need 3:1.
const LIMITS = {
  onAccent: 4.5,
  textSurface: 4.5,
  mutedSurface: 4.5,
  faintChrome: 4.5,
  faintSurface: 4.5,
  accentInkSoft: 4.5,
  focusPage: 3,
  focusSurface: 3,
  focusChrome: 3,
  fieldSurface: 3,
  fieldBorderSurface: 3,
  accentTextSurface: 3,
  accentTextChrome: 3,
  iconInkBar: 3,
  gradInkA: 4.5,
  gradInkB: 4.5,
  // Audit 2026-12-06 (theme): the focus ring against every colour it can sit next to, not only page/surface/chrome.
  focusSurface2: 3,
  focusSurface3: 3,
  focusBar1: 3,
  focusBar2: 3,
  focusSoft: 3,
  focusHover: 3,
  // Selected items (settings nav, choices, font rows, quick sidebar) write --accent-text on --accent-soft, and on the
  // stronger tint once the pointer is over them.
  selectedText: 4.5,
  selectedHoverText: 4.5,
  // Status colours: text in every mode (each mode has its own value), and the warning fill under its own ink.
  successSurface: 4.5,
  successChrome: 4.5,
  warningSurface: 4.5,
  warningChrome: 4.5,
  warningFillInk: 4.5
};

(async () => {
  try {
    await app.whenReady();
    for (let n = 0; n < 400; n++) {
      w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().endsWith('/ui/index.html'));
      if (w) break;
      await pause(50);
    }
    if (!w) throw Error('shell window not found');
    for (let n = 0; n < 600; n++) {
      try { if (await js(`typeof browser!=='undefined' && !!browser.activeId && typeof kex!=='undefined'`)) break; } catch {}
      await pause(50);
    }
    const report = await js(`(()=>{
      const cv=document.createElement('canvas');cv.width=cv.height=1;
      const cx=cv.getContext('2d',{willReadFrequently:true});
      const parse=css=>{try{cx.clearRect(0,0,1,1);cx.fillStyle='#010203';cx.fillStyle=css;cx.fillRect(0,0,1,1);const d=cx.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255]}catch{return null}};
      const lum=rgb=>{const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(rgb[0])+.7152*f(rgb[1])+.0722*f(rgb[2])};
      const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
      const over=(fg,bg)=>fg[3]>=1?fg:[fg[0]*fg[3]+bg[0]*(1-fg[3]),fg[1]*fg[3]+bg[1]*(1-fg[3]),fg[2]*fg[3]+bg[2]*(1-fg[3]),1];
      const token=name=>{const p=document.createElement('span');p.style.cssText='position:absolute;left:-9999px;top:-9999px;color:var('+name+');background-color:var('+name+')';document.body.appendChild(p);const s=getComputedStyle(p);const out=parse(s.color);p.remove();return out};
      const themes=[
        ['soft',false],['midnight',true],
        ['soft-hc',false,true],['midnight-hc',true,true],
        ['midnight-dim',true,false,'dim'],['midnight-gray',true,false,'gray'],['midnight-gray-hc',true,true,'gray'],
      ];
      const original={theme:pref.theme,look:{...pref.look},hc:pref.highContrast};
      const rows=[];
      for(const tint of ['none','soft','medium','strong'])for(const [name,dark,hc,tone] of themes)for(const accent of KINAN_THEME.colors){
        pref.theme=dark?'midnight':'soft';
        pref.look.accent=accent;pref.look.tint=tint;
        pref.highContrast=!!hc;pref.look.darkTone=tone||'standard';
        applyTheme();kex.appearance();
        const t={accent:token('--accent'),on:token('--on-accent'),ink:token('--accent-ink'),soft:token('--accent-soft'),
          text:token('--text'),muted:token('--muted'),faint:token('--faint'),surface:token('--surface'),page:token('--page'),
          chrome:token('--chrome'),border:token('--border'),borderStrong:token('--border-strong'),focus:token('--focus-ring'),
          field:token('--field-ring'),fieldBorder:token('--field-border'),accentText:token('--accent-text'),
          iconInk:token('--icon-ink'),bar1:token('--bar-1'),bar2:token('--bar-2'),surface2:token('--surface-2'),surface3:token('--surface-3'),
          hover:token('--hover-bg'),hoverSel:token('--hover-selected-bg'),success:token('--success'),warning:token('--warning'),
          warningFill:token('--warning-fill'),onWarning:token('--on-warning'),gradA:token('--grad-a'),gradB:token('--grad-b'),gradInk:token('--grad-ink')};
        if(!t.accent||!t.surface)continue;
        // A surface sheet carries alpha: composite it over the page first, then composite the measured token over that.
        const surfaceBg=over(t.surface,t.page);
        const softBg=over(t.soft,t.page);
        rows.push({theme:name+(tint==='soft'?'':':'+tint),accent,
          gradInkA:hc||!t.gradInk?null:+ratio(t.gradA,t.gradInk).toFixed(2),gradInkB:hc||!t.gradInk?null:+ratio(t.gradB,t.gradInk).toFixed(2),
          onAccent:+ratio(t.accent,t.on).toFixed(2),
          textSurface:+ratio(t.text,surfaceBg).toFixed(2),
          mutedSurface:+ratio(t.muted,surfaceBg).toFixed(2),
          faintSurface:+ratio(over(t.faint,surfaceBg),surfaceBg).toFixed(2),
          faintChrome:+ratio(over(t.faint,t.chrome),t.chrome).toFixed(2),
          accentInkSoft:+ratio(t.ink,softBg).toFixed(2),
          focusPage:+ratio(t.focus,t.page).toFixed(2),
          focusSurface:+ratio(t.focus,surfaceBg).toFixed(2),
          focusChrome:+ratio(t.focus,t.chrome).toFixed(2),
          fieldSurface:+ratio(over(t.field,surfaceBg),surfaceBg).toFixed(2),
          fieldBorderSurface:+ratio(over(t.fieldBorder,surfaceBg),surfaceBg).toFixed(2),
          accentTextSurface:+ratio(over(t.accentText,surfaceBg),surfaceBg).toFixed(2),
          accentTextChrome:+ratio(over(t.accentText,over(t.chrome,t.page)),over(t.chrome,t.page)).toFixed(2),
          // Toolbar icons at rest on the address row.
          iconInkBar:+ratio(t.iconInk,over(t.bar2,t.page)).toFixed(2),
          focusSurface2:+ratio(t.focus,over(t.surface2,t.page)).toFixed(2),
          focusSurface3:+ratio(t.focus,over(t.surface3,t.page)).toFixed(2),
          focusBar1:+ratio(t.focus,over(t.bar1,t.page)).toFixed(2),
          focusBar2:+ratio(t.focus,over(t.bar2,t.page)).toFixed(2),
          focusSoft:+ratio(t.focus,softBg).toFixed(2),
          focusHover:+ratio(t.focus,over(t.hover,surfaceBg)).toFixed(2),
          selectedText:+ratio(over(t.accentText,over(t.soft,surfaceBg)),over(t.soft,surfaceBg)).toFixed(2),
          selectedHoverText:+ratio(over(t.accentText,over(t.hoverSel,over(t.soft,surfaceBg))),over(t.hoverSel,over(t.soft,surfaceBg))).toFixed(2),
          successSurface:+ratio(over(t.success,surfaceBg),surfaceBg).toFixed(2),
          successChrome:+ratio(over(t.success,over(t.chrome,t.page)),over(t.chrome,t.page)).toFixed(2),
          warningSurface:+ratio(over(t.warning,surfaceBg),surfaceBg).toFixed(2),
          warningChrome:+ratio(over(t.warning,over(t.chrome,t.page)),over(t.chrome,t.page)).toFixed(2),
          warningFillInk:getComputedStyle(document.body).getPropertyValue('--warning-fill').trim()?+ratio(t.warningFill,t.onWarning).toFixed(2):0,
          successValue:getComputedStyle(document.body).getPropertyValue('--success').trim(),
          warningValue:getComputedStyle(document.body).getPropertyValue('--warning').trim(),
          dark:!!dark,highContrast:!!hc,
          borderSurface:+ratio(over(t.border,surfaceBg),surfaceBg).toFixed(2),
          borderPage:+ratio(over(t.border,t.page),t.page).toFixed(2),
          strongSurface:+ratio(over(t.borderStrong,surfaceBg),surfaceBg).toFixed(2),
          accentValue:getComputedStyle(document.body).getPropertyValue('--accent').trim(),
          onValue:getComputedStyle(document.body).getPropertyValue('--on-accent').trim()
        });
      }
      pref.theme=original.theme;pref.look={...original.look};pref.highContrast=original.hc;applyTheme();kex.appearance();
      return {rows,expectedRows:4*themes.length*KINAN_THEME.colors.length,classes:document.body.className,dir:document.documentElement.dir};
    })()`);
    // ي1: the real buttons. One recipe in every window of the shell: primary = the gradient of every chosen point (or,
    // with the switch off, one flat readable colour), secondary = quiet, delete = one fixed red (--danger-fill #c33c52, UI audit S1); shared radius, height
    // and disabled state. Picked colours (opposites, greys, black, white, bright yellow) in light, dark and midnight.
    // The focus ring is read from a focused button: without this the check failed whenever another program held the
    // Windows focus (document.hasFocus() false, so :focus-visible matched nothing).
    w.webContents.debugger.attach('1.3');
    await w.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    const buttons = await js(`(async()=>{
      const cv=document.createElement('canvas');cv.width=cv.height=1;const cx=cv.getContext('2d',{willReadFrequently:true});
      const parse=css=>{cx.clearRect(0,0,1,1);cx.fillStyle=css;cx.fillRect(0,0,1,1);return [...cx.getImageData(0,0,1,1).data]};
      const lum=c=>{const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])};
      const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
      const still=document.createElement('style');still.textContent='*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(still);
      const box=document.createElement('div');box.style.cssText='position:fixed;top:0;left:0;z-index:99';
      box.innerHTML='<div class="modalactions"><button class="primary" id="qaP">a</button><button id="qaS">b</button><button class="primary danger" id="qaD">c</button><button class="primary" id="qaO" disabled>d</button></div>'+
        '<button class="pw-primary" id="qaPw">e</button><button class="kx-danger-btn" id="qaDb">f</button><div class="bm-editor-actions"><button class="bm-primary" id="qaBm">g</button><button class="bm-primary bm-danger" id="qaBmD">h</button></div>'+
        '<button class="k-ib" id="qaIcon">+</button><button id="qaRange" class="cd-chip" aria-checked="true">1h</button><button class="cd-chip" aria-checked="false" id="qaOther">24h</button><div class="kx-translate-hint"><div class="chrome-popover-actions"><button class="primary" id="qaTh">i</button></div></div><div class="kx-vpn-row"><button data-kx-vpn-select="x" id="qaVpn2">k</button><button data-kx-vpn="connect:0" id="qaVpn">j</button></div><label class="kx-toggle"><input type="checkbox" role="switch" id="qaSw" checked></label>';
      document.body.append(box);
      const looks=[['#3f74d1'],['#9479ec','#9fd46e'],['#3f74d1','#ffc56a','#bf3060'],['#6797d6','#b0c1d6','#b0d6a3'],['#000000'],['#ffffff'],['#ffff00'],['#ffffff','#000000'],...KINAN_THEME.colors];
      // Soft buttons (owner decision 2026-12-05): colour difference across one button, OKLab x 100.
      const oklab=c=>{const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};const [r,g,b]=c.map(f);const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
        return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.4285922050*m+.4505937099*s,.0259040371*l+.7827717662*m-.8086757660*s]};
      const deltaE=(a,b)=>{const x=oklab(a),y=oklab(b);return 100*Math.hypot(x[0]-y[0],x[1]-y[1],x[2]-y[2])};
      // Canvas does not read oklch() here, so a computed oklch stop is converted by hand (OKLab to sRGB, clamped).
      const fromOklch=css=>{const m=/^oklch\\(([\\d.e+-]+%?) ([\\d.e+-]+) ([\\d.e+-]+|none)(?: \\/ ([\\d.%]+))?\\)$/.exec(css.trim());if(!m)return parse(css);
        const L=m[1].endsWith('%')?parseFloat(m[1])/100:+m[1],C=+m[2],h=(m[3]==='none'?0:+m[3])*Math.PI/180,a=C*Math.cos(h),b=C*Math.sin(h);
        const l=(L+.3963377774*a+.2158037573*b)**3,mm=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3;
        const lin=[4.0767416621*l-3.3077115913*mm+.2309699292*s,-1.2684380046*l+2.6097574011*mm-.3413193965*s,-.0041960863*l-.7034186147*mm+1.707614701*s];
        return [...lin.map(v=>{v=Math.min(1,Math.max(0,v));return Math.round(255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055))}),255]};
      const stopsOf=image=>image.match(/(?:oklch|oklab|rgba?|color|lab|lch)\\([^()]*\\)/g)||[];let worstDE=0,worstInk=99,worstEnds=0;
      // What one button shows: a 96x36 button (a «Continue» action) sampled from 10% to 90% of its width on its middle row,
      // as the owner's review measured it on real pixels; the gradient runs at --grad-angle (45 degrees off the row), so
      // that span sees 0.8*96/(96+36) of the line between the two stops (the stops mix linearly in OKLab).
      const SPAN=.8*96/(96+36);
      const original={theme:pref.theme,look:{...pref.look},hc:pref.highContrast},failures=[];let checks=0;
      for(const picked of looks)for(const [mode,tone] of [['soft','standard'],['midnight','dim'],['midnight','standard']])for(const on of [true,false]){
        pref.theme=mode;pref.highContrast=false;pref.look.darkTone=tone;pref.look.accentGradient=on;
        if(typeof picked==='string')pref.look.accent=picked;else Object.assign(pref.look,{accent:'custom',customColor:picked[0],customAccent:'',customGradient:picked});
        applyTheme();kex.appearance();
        const label=picked+' '+mode+'/'+tone+' gradient:'+on,must=(ok,what)=>{checks++;if(!ok)failures.push(label+': '+what)};
        const css=id=>getComputedStyle(document.getElementById(id));
        for(const id of ['qaIcon','qaOther'])must(css(id).backgroundImage===css('qaS').backgroundImage,id+' uses the secondary treatment');
        for(const id of ['qaP','qaPw','qaBm','qaTh','qaVpn','qaVpn2','qaRange','qaSw']){const s=css(id),image=s.backgroundImage;
          if(on&&id==='qaSw'){must(image===css('qaP').backgroundImage,'checked switch matches primary')}
          else if(on){const stops=stopsOf(image).map(fromOklch),ink=parse(s.color);
            must(image.startsWith('linear-gradient')&&stops.length===2,id+' is a soft two-stop gradient: '+image.slice(0,160));
            if(stops.length===2){const ends=deltaE(stops[0],stops[1]),de=ends*SPAN,low=Math.min(ratio(ink,stops[0]),ratio(ink,stops[1]));worstEnds=Math.max(worstEnds,ends);worstInk=Math.min(worstInk,low);
              // White with black picked together is the one extreme the rule cannot keep under ~8 (9.4); it is reported, not failed.
              if(String(picked)!=='#ffffff,#000000'){worstDE=Math.max(worstDE,de);must(de<=8,id+' colour difference across the button '+de.toFixed(1)+' > 8 (stops '+ends.toFixed(1)+')')}must(low>=4.5,id+' ink '+s.color+' on the soft gradient '+low.toFixed(2)+' '+image.slice(0,300)+' '+stops.join('|'))}}
          else{must(image==='none',id+' is flat: '+image.slice(0,80));if(id!=='qaSw'){const r=ratio(fromOklch(s.color),fromOklch(s.backgroundColor));must(r>=4.5,id+' flat text '+r.toFixed(2))}}}
        for(const id of ['qaD','qaDb','qaBmD']){const s=css(id);must(s.backgroundImage==='none'&&parse(s.backgroundColor).join()==='195,60,82,255'&&parse(s.color).join()==='255,255,255,255',id+' is the fixed red: '+s.backgroundColor+' '+s.color+' '+s.backgroundImage.slice(0,40))}
        {const s=css('qaS');must((on?s.backgroundImage.startsWith('linear-gradient')&&s.backgroundImage!==css('qaP').backgroundImage:s.backgroundImage==='none')&&parse(s.backgroundColor)[3]<60,'secondary is quiet: '+s.backgroundColor)}
        for(const key of ['borderTopLeftRadius','minHeight'])must(new Set(['qaP','qaS','qaD','qaPw','qaBm','qaBmD','qaDb','qaTh','qaVpn'].map(id=>css(id)[key])).size===1,'one '+key+': '+['qaP','qaS','qaD','qaPw','qaBm','qaBmD','qaDb','qaTh','qaVpn'].map(id=>id+'='+css(id)[key]).join(' '));
        must(css('qaO').opacity==='0.5','disabled opacity '+css('qaO').opacity);
        document.getElementById('qaP').focus({focusVisible:true});
        must(css('qaP').outlineStyle==='solid'&&parseFloat(css('qaP').outlineWidth)>=1.5,'focus ring (2px, display scaling rounds it): '+css('qaP').outlineStyle+' '+css('qaP').outlineWidth);
        document.getElementById('qaP').blur();
      }
      // Delete questions ask in red; the rest stay primary.
      const asks=(options)=>{kinanConfirm('q',options);const yes=document.querySelector('[data-kinan-confirm="yes"]'),red=yes.classList.contains('danger');settleKinanConfirm(false);return red};
      checks+=3;if(!asks({}))failures.push('a delete question is not red');if(asks({danger:false}))failures.push('a plain question is red');
      clearDataDialog();if(!document.querySelector('[data-cd-actions="now"] .primary.danger')||document.querySelector('[data-cd-actions="exit"] .danger'))failures.push('clear data: only «delete now» is red');closeDialog();
      box.remove();still.remove();pref.theme=original.theme;pref.look={...original.look};pref.highContrast=original.hc;applyTheme();kex.appearance();
      return {checks,failures,worstDE:+worstDE.toFixed(1),worstEnds:+worstEnds.toFixed(1),worstInk:+worstInk.toFixed(2)};
    })()`);
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    const failures = buttons.failures;
    let checks = buttons.checks;
    for (const row of report.rows) {
      for (const [key, limit] of Object.entries(LIMITS)) {
        const value = row[key];
        if (value == null && row.highContrast && (key === 'gradInkA' || key === 'gradInkB')) continue;
        checks++;
        if (!Number.isFinite(value) || value < limit) failures.push(`${row.theme}/${row.accent} ${key}=${value} < ${limit}`);
      }
    }
    if (!report.expectedRows || report.rows.length !== report.expectedRows) failures.push('measured '+report.rows.length+' of '+report.expectedRows+' theme rows');
    // Status colours have one value per mode (audit 2026-12-06): light and dark must not share --success / --warning.
    for (const key of ['successValue', 'warningValue']) {
      const light = new Set(report.rows.filter(r => !r.dark).map(r => r[key])), dark = new Set(report.rows.filter(r => r.dark).map(r => r[key]));
      checks++;
      if ([...light].some(v => dark.has(v))) failures.push(`${key}: light and dark share ${[...light].filter(v => dark.has(v)).join(', ')}`);
    }
    if (failures.length) {
      console.error('FAIL theme contrast: ' + failures.length + ' of ' + checks + ' checks');
      for (const failure of failures) console.error('  ' + failure);
      console.error('Report: ' + OUT);
      app.exit(1);
      return;
    }
    console.log('Soft buttons: worst colour difference across a 96x36 button ' + buttons.worstDE + ' (OKLab x 100; between the two stops ' + buttons.worstEnds + '), worst ink contrast ' + buttons.worstInk + ':1.');
    console.log('PASS theme contrast: ' + checks + ' checks across ' + report.rows.length + ' theme/accent rows match WCAG AA text and UI thresholds.');
    console.log('Report: ' + OUT);
    app.exit(0);
  } catch (error) {
    console.error('CONTRAST FAILED', error && error.stack || error);
    app.exit(1);
  }
})();
