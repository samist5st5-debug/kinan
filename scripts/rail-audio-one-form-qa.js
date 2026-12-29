'use strict';
// Rail audio, one control (owner report 2026-12-04, decision 2026-12-05): a sounding tab in the vertical rail showed its
// sound twice — a clickable corner badge on the favicon (.tab-pip, with a 6px halo hit area) AND the speaker drawn over the
// icon (.tab-audio) — two different mute buttons for one tab. Now the rail (at rest and expanded / peek) shows the strip's
// small sound dot at rest as STATUS ONLY (no hit area, pointer-events none, never blocks clicks on the icon, no
// data-tab-audio), and the speaker on hover is the one control: same 18px volume / volume-off glyph, same neutral hover
// fill, same click (mute / unmute), same tooltip (tabMute / tabUnmute in Arabic and English).
// Owner 2026-12-06 (plan A §4): in the collapsed ICON rail only the CURRENT tile has a speaker, an 18px disc on its bottom
// end corner (.tab-sound, mirroring the × on the top one), and a sounding background tile keeps the dot alone, so a click
// on it selects it. The expanded list keeps the speaker over the icon.
// Runtime counterparts (Electron, not in `npm run check`): scripts/rail-audio-runtime.js (`npm run check:rail-audio`) and
// scripts/rail-corner-controls-runtime.js (`npm run check:rail-corner-controls`).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const tb=require('./ui-source.js').partSource('app-toolbar.js'),anat=read('ui/tab-anatomy.css'),zen=read('ui/zen-sheet.css'),ev=require('./ui-source.js').partSource('app-events.js'),i18n=read('ui/i18n.js'),acct=read('ui/app-account-tabs.js');
const rules=css=>css.replace(/\/\*[\s\S]*?\*\//g,'').split('}').map(r=>r.trim()).filter(Boolean);

// 1. The dot is drawn in every layout for a sounding tab (strip, rail, expanded list) and is status only: aria-hidden,
//    no data-tab-audio (the click handler never sees it), and no button.
const pipAt=tb.indexOf('<span class="tab-pip');
assert(pipAt>0,'the sound dot is drawn');
const pipExpr=tb.slice(tb.lastIndexOf('(',pipAt-1)-40,pipAt);
assert(/\(sound\?'$/.test(pipExpr)&&!/vertical/.test(pipExpr),'rail: the sound dot (.tab-pip) is drawn in the vertical rail and its expanded list too (status at rest)');
const pipTag=tb.slice(pipAt,tb.indexOf('</span>',pipAt));
assert(/aria-hidden="true"/.test(pipTag)&&!/data-tab-audio|data-muted|<button|tabindex/.test(pipTag),'the sound dot is status only: no data-tab-audio, not a button, hidden from assistive tech');
// The vertical rule keeps it out of the pointer's way, under the speaker; an open rail tile (speaker drawn beside) hides it.
assert(anat.includes('body.kx-vertical-tabs #verticalTabs #tabs#tabs .tab .tab-pip{pointer-events:none!important;cursor:default;z-index:1}'),'rail dot: pointer-events none, under the speaker (z-index 2)');
assert(anat.includes('body #verticalTabs #tabs#tabs .tab.current.accounts-open.has-sound .tab-symbol>.tab-pip{display:none}'),'open rail tile: the dot steps aside for the drawn speaker');
assert(anat.includes('.tab-symbol:has(>.tab-audio:is(:hover,:focus-visible))>:is(.tab-mark,.tab-pip){opacity:0}'),'hovering the speaker hides the dot (one sound glyph at a time)');

// 2. No rule anywhere turns the badge into a second button in the rail (pointer-events, cursor, halo hit area).
for(const [name,css] of [['tab-anatomy.css',anat],['zen-sheet.css',zen]])
  for(const r of rules(css))if(/\.tab-pip/.test(r.split('{')[0]))
    assert(!/pointer-events:\s*auto|cursor:\s*pointer/.test(r)&&!/\.tab-pip::before/.test(r.split('{')[0]),`${name}: the sound badge is never a click target (${r.slice(0,90)}…)`);

// 3. The rail's speaker is the strip's speaker: the shared rules draw it (18px glyph, neutral 12% hover fill), and no
//    vertical rule gives the rail a different glyph size, colour or fill at rest (the open site tile keeps its 0.9.165 20px chip, like the strip).
assert(anat.includes('body .tabstrip #tabs#tabs .tab .tab-audio svg.ki{width:18px!important;height:18px!important}'),'one speaker glyph size (18px) for strip and rail');
assert(anat.includes('body .tabstrip #tabs#tabs .tab .tab-audio:is(:hover,:focus-visible){opacity:1;background:color-mix(in oklch,currentColor 12%,transparent)!important}'),'one hover fill for strip and rail');
for(const r of rules(anat+zen)){const sel=r.split('{')[0];if(/#verticalTabs/.test(sel)&&/\.tab-audio svg/.test(sel)&&!/accounts-open/.test(sel))assert.fail('rail-only speaker glyph override: '+sel)}
// The icon rail draws no LEAD speaker at all: its current tile mutes from the corner disc, a sounding background tile has
// the dot only (owner 2026-12-06), and its LEAD is not grown for a speaker any more. List rows keep the LEAD speaker.
assert(anat.includes('body.kx-vertical-icons #verticalTabs #tabs#tabs .tab .tab-audio,'),'icon rail: no LEAD speaker on any tile');
assert(!anat.includes('.has-sound .tab-symbol{width:26px;height:26px}'),'icon rail: a sounding background tile keeps its 22px lead (no speaker growth)');
assert(anat.includes('body.kx-vertical-icons #verticalTabs #tabs#tabs .tab.current:not(.accounts-open) .tab-sound{inset-block-end:-15px!important;color:var(--accent-text,var(--accent))}'),'icon rail current tile: the speaker is the bottom end corner disc');
assert(anat.includes('body .tabstrip #tabs#tabs .tab .tab-sound{display:none}'),'the corner speaker shows in the icon rail only');
// The badge's old "also the button" role is gone; the comment block says so.
assert(!/the badge is also the button/i.test(anat),'tab-anatomy.css no longer documents the badge as a button');
assert(!/data-tab-audio/.test(pipTag),'the click handler ([data-tab-audio]) cannot reach the dot');

// 4. One button markup: a real <button>, mute / unmute tooltip and label in Arabic and English, muted state = volume-off.
assert(tb.includes(`'<button class="tab-audio'+(tileMuted?' is-muted':'')+'" type="button" data-tab-audio="'+tab.id+'" data-muted="'+!!tileMuted+'" aria-pressed="'+!!tileMuted+'" aria-label="'+soundLabel+'" title="'+soundLabel+'">'+KinanIcons.svg(tileMuted?'volume-off':'volume')+'</button>'`),'the speaker button (strip and rail): tooltip, label, pressed state and muted glyph');
assert(tb.includes("soundLabel=esc(t(tileMuted?'tabUnmute':'tabMute'))"),'tooltip follows the state');
assert(/"tabMute":\s*"كتم صوت التبويب"/.test(i18n)&&/"tabUnmute":\s*"إلغاء كتم صوت التبويب"/.test(i18n)&&/"tabMute":\s*"Mute tab"/.test(i18n)&&/"tabUnmute":\s*"Unmute tab"/.test(i18n),'tooltip strings in Arabic and English');
// 5. Click = mute / unmute, through the one delegated handler.
assert(ev.includes("const audio=e.target.closest('[data-tab-audio]');if(audio){if(audio.classList.contains('tab-sound')&&window.KINAN_CLOSE_GUARD?.soundBlocks(e))return;return api.muteTab(+audio.dataset.tabAudio,audio.dataset.muted!=='true')}"),'clicking the speaker mutes / unmutes the tab (the rail corner speaker through the 400ms / double-click guard)');
// 6. Untouched: tab hover timings and the × target.
assert(acct.includes('const ACCT_OPEN_MS=220,ACCT_PEEK_MS=420,ACCT_FOLD_MS=320;'),'hover-expand timings unchanged');
assert(acct.includes('const ACCT_SETTLE_MS=120,ACCT_SETTLE_DUR=380;'),'hover-gap settle timings unchanged');
// The × target is still 26px on the tile's top end corner (G5); since owner 2026-12-06 its 18px disc is centred on the
// corner (half outside the tile) and the speaker mirrors it on the bottom corner.
assert(anat.includes('body.kx-vertical-icons #verticalTabs #tabs#tabs .tab.current:not(.accounts-open) :is(.tabclose,.tab-sound){display:grid!important;place-items:center;position:absolute!important;inset:auto!important;inset-inline-end:-14px!important;')&&anat.includes('width:26px!important;height:26px!important;min-width:0;margin:0!important;padding:0!important;z-index:4;'),'rail × and speaker: 26px corner targets (audit G5, owner 2026-12-06)');
assert(anat.includes('body.kx-vertical-icons #verticalTabs #tabs#tabs .tab.current:not(.accounts-open) .tabclose{inset-block-start:-15px!important}'),'rail ×: centred on the top end corner');
console.log('rail audio QA passed: status dot at rest (no hit area), speaker is the one control');
