// The tab strip's tiles, shared by the main window's horizontal strip and its vertical list (ui/app-toolbar.js renderBrowser)
// and by the floating browser's tab row (electron/floating/floating-tabs.js), so both draw the same markup with the same
// CSS (the floating window copies the strip's rules: scripts/build-floating-tabs-css.js). Moved here verbatim from
// ui/app-toolbar.js (2026-12-16); loaded right after it (ui/index.html) and in the floating bar (floating-bar.html).
// The page needs esc, t, displayTab and shortcutText (the shell's own; the floating bar defines its versions) and KinanIcons.
// KINAN's own pages carry their own icon in the tab strip and the tab search (a settings tab is never a website's globe).
const KINAN_PAGE_ICONS=Object.freeze({'kinan://home':'home','kinan://settings':'settings','kinan://bookmarks':'bookmarks','kinan://pdf':'pdf-editor'});
function kinanPageIcon(url){return KINAN_PAGE_ICONS[String(url||'').split(/[?#]/)[0]]||''}
// Account colours as tab-edge paint (the same values as [data-acc-color] in experience-v2.css).
const TAB_ACC_HEX={main:'var(--muted)',teal:'#1D9E75',purple:'#7F77DD',coral:'#D85A30',blue:'#378ADD',amber:'#BA7517',pink:'#D4537E',green:'#639922',red:'#E24B4A'};
function tabAccountSegments(colors){const n=colors.length,step=360/n,gap=n>1?3:0;
  return 'conic-gradient(from -90deg,'+colors.map((c,i)=>'transparent '+(i*step)+'deg '+(i*step+gap)+'deg,'+c+' '+(i*step+gap)+'deg '+((i+1)*step-gap)+'deg,transparent '+((i+1)*step-gap)+'deg '+((i+1)*step)+'deg').join(',')+')'}
function tabAccountBar(colors){const n=colors.length,step=100/n;
  return 'linear-gradient(to bottom,'+colors.map((c,i)=>(i?'transparent '+(i*step)+'% calc('+(i*step)+'% + 2px),':'')+c+' calc('+(i*step)+'% + '+(i?2:0)+'px) '+((i+1)*step)+'%').join(',')+')'}
// Tab-group folder tile (owner's choice, 2026-12-04): a folded group in the vertical icon rail shows the real favicons of
// its tabs like a phone folder: 1 tab one icon, 2-4 a 2x2 grid, 5-9 a 3x3 grid, more than 9 the first 8 and a "+N" cell.
// A tab without a favicon shows its site's first letter (a KINAN page its own icon, anything else a globe).
// The other layouts hide the grid (zen-sheet.css). Checked by scripts/rail-tiles-qa.js.
function groupFolderFaces(members){
  const list=Array.isArray(members)?members:[],n=list.length,grid=n<=1?1:n<=4?2:3,shown=n>9?list.slice(0,8):list;
  // Each face names its tab (data-preview-tab): resting the pointer on it shows the hover card of that tab (app-tab-preview.js),
  // since a folded group draws none of its tabs (owner, Windows 0.9.166: no previews for tabs in a folder).
  const face=item=>{
    const own=kinanPageIcon(item?.url),tab=Number.isFinite(+item?.id)?' data-preview-tab="'+(+item.id)+'"':'';
    if(own)return '<span class="group-face"'+tab+'>'+KinanIcons.svg(own)+'</span>';
    if(iconData(item?.favicon))return '<span class="group-face"'+tab+'><img src="'+esc(item.favicon)+'" alt="" draggable="false" referrerpolicy="no-referrer"></span>';
    let host='';try{const u=new URL(String(item?.url||''));if(/^https?:$/.test(u.protocol))host=u.hostname.replace(/^www\./,'')}catch{}
    const letter=host&&!/^[\d.:[\]]+$/.test(host)?Array.from(host)[0].toUpperCase():''; // an IP address gets the globe
    return letter?'<span class="group-face group-face-letter"'+tab+'>'+esc(letter)+'</span>':'<span class="group-face"'+tab+'>'+KinanIcons.svg('globe')+'</span>';
  };
  return '<span class="group-faces" data-grid="'+grid+'" aria-hidden="true">'+shown.map(face).join('')+(n>9?'<span class="group-face group-face-more" dir="ltr">+'+(n-8)+'</span>':'')+'</span>';
}
// The folder tile's tip: the group's name and how many tabs it holds (Arabic counts: one, two, 3-10, 11 and more).
function groupTileTip(name,count){
  const n=Math.max(0,Number(count)||0),key=n===1?'tabGroupTileOne':n===2?'tabGroupTileTwo':n>=3&&n<=10?'tabGroupTileFew':'tabGroupTileMany';
  return t(key).replace(/\{(?:name|الاسم)\}/g,()=>String(name)).replace(/\{(?:n|العدد)\}/g,()=>String(n));
}
// Tab and site icons come from main as PNG data: URLs only (electron/main.js shellIcon).
function iconData(src){return typeof src==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(src)}
// One tile (or a group heading and its tile) for a tab: the strip's current state comes in as `strip` (browser: the
// window's tabs, groups, accounts, split and activeId; folded: KINAN_TAB_SITES.fold's members by tab id; vertical: the
// list layout; groupsSeen: the groups already headed in this paint; selectedTabs: the multi-selection).
function tabTileMaker(strip){
  const {browser,folded,vertical,groupsSeen,selectedTabs}=strip;
  const tileOf=tab=>{
    const title=esc(displayTab(tab)),active=tab.id===browser.activeId;
    const markOf=item=>item.loadFailed?'<span class="tab-failed-symbol" aria-hidden="true">!</span>':
      kinanPageIcon(item.url)?KinanIcons.svg(kinanPageIcon(item.url)):iconData(item.favicon)?
      '<img class="tab-favicon" src="'+esc(item.favicon)+'" alt="" loading="eager" decoding="sync" draggable="false" referrerpolicy="no-referrer">':(KinanIcons.svg("globe"));
    const mark=markOf(tab);
    const group=browser.groups?.find(g=>g.id===tab.groupId);
    let groupHeader='';
    if(group && !groupsSeen.has(group.id)){
      groupsSeen.add(group.id);
      const count=browser.tabs.filter(item=>item.groupId===group.id).length;
      const name=esc(group.name||t('tabDefaultGroup'));
      const color=['teal','violet','blue','amber','grey','red','yellow','green','pink','purple','cyan','orange'].includes(group.color)?group.color:'blue';
      groupHeader='<div class="tab-group-heading tab-group-'+color+'" data-group-id="'+esc(group.id)+'">'+
        '<button type="button" class="tab-group-toggle" data-group-toggle="'+esc(group.id)+'" aria-expanded="'+!group.collapsed+'" aria-label="'+name+' — '+esc(t(group.collapsed?'tabGroupExpand':'tabGroupCollapse'))+'" data-k-tip="'+esc(groupTileTip(group.name||t('tabDefaultGroup'),count))+'">'+
        '<span class="group-folder" aria-hidden="true">'+KinanIcons.svg('folder')+'</span>'+groupFolderFaces(browser.tabs.filter(item=>item.groupId===group.id))+'<span class="group-chevron" aria-hidden="true">'+(group.collapsed?(KinanIcons.svg("chevron-right")):(KinanIcons.svg("chevron-down")))+'</span><span class="group-name">'+name+'</span><small>'+count+'</small></button>'+
        '<button type="button" class="tab-group-edit" data-group-edit="'+esc(group.id)+'" title="'+esc(t('tabGroupEdit'))+'" aria-label="'+esc(t('tabGroupEdit'))+("\">"+KinanIcons.svg("more")+"</button></div>");
    }
    // A collapsed group must not make its CURRENT page disappear from the
    // tab strip: keep only the active tab visible, all other group tabs folded.
    if(group?.collapsed&&!active)return groupHeader;
    const groupDot=group?'<span class="tab-group-dot tab-group-'+esc(group.color||'teal')+'"></span>':'';
    const split=!!tab.splitPair,siteMembers=folded.members.get(tab.id)||[tab],site=siteMembers.length>1;
    // A site tile speaks for every account in it: it shows sound while one of them plays, and muted only once all are.
    const soundMembers=site&&!split?siteMembers:[tab],tileSounding=soundMembers.some(item=>!!(item.audible||item.muted)),tileMuted=soundMembers.every(item=>!!item.muted);
    // A site group shows the site's own name and icon, fixed for the group, whatever page each account is on.
    const siteMeta=site&&!split?(siteMembers.find(m=>m.siteName)||tab):null,siteTitle=siteMeta?esc(siteMeta.siteName||displayTab(tab)):title;
    const accountOf=item=>item.accountId?(browser.accounts||[]).find(a=>a.id===item.accountId):null;
    const account=site?null:accountOf(tab);
    // A split's mini tabs stand in the order of the panes on screen (the right pane on the right).
    const minis=split&&!!browser.split.rtl!==(document.documentElement.dir==='rtl')?[...siteMembers].reverse():siteMembers;
    const classes='tab '+(site?'site-group ':'')+(split?'split-group ':'')+(account?'has-account ':'')+(active?'current ':'')+(tab.pinned?'pinned ':'')+(group?'grouped ':'')+(selectedTabs.has(tab.id)?'multi-selected ':'')+(tab.loading?'is-loading ':'')+(tab.sleeping?'is-sleeping ':'')+(tab.loadFailed?'has-load-error ':'')+(tileSounding?'has-sound ':'');
    // The track and sweep share one rounded outline, normalized to a 100-unit lap.
    const progress=tab.loading?'<span class="tab-loading-ring" aria-hidden="true"><svg focusable="false">'+
      '<rect pathLength="100"/><rect pathLength="100" class="ring-sweep"/><rect pathLength="100" class="ring-head"/></svg></span>':'';
    // Keep the small status mark clear of sound, split and account controls.
    const asleep=tab.sleeping&&!site&&!tileSounding&&!tab.loadFailed&&!tab.loading;
    const sleepMark=asleep?'<span class="tab-sleep-mark" aria-hidden="true">'+KinanIcons.svg('moon')+'</span>':'';
    const label=(split?minis.map(item=>esc(displayTab(item))).join(' | '):account?title+' — '+esc(account.name):(site?siteTitle:title))+(asleep?' · '+esc(t('cvAsleep')):'');
    const faviconOf=item=>iconData(item.favicon)?'<img class="site-favicon" src="'+esc(item.favicon)+'" alt="" loading="eager" decoding="sync" draggable="false" referrerpolicy="no-referrer">':KinanIcons.svg('globe');
    // One cell per account: the mini tab, its detach button (list rows) and its own ×. Hidden until the tab opens (app-account-tabs.js).
    const iconRail=!vertical||document.body.classList.contains('kx-vertical-icons')||!!tab.pinned;
    // A split's mini tab is a page: its own icon and title, and «detach» ends the split.
    const cellOf=item=>{const owner=accountOf(item),name=esc(split?displayTab(item):owner?owner.name:t('accountsMain')),on=item.id===browser.activeId,color=esc(owner?owner.color:'main');
      const act=(kind,label,icon,attr='data-'+kind+'-member')=>'<button type="button" class="site-acc-'+kind+'" '+attr+'="'+item.id+'" aria-label="'+esc(t(label))+' — '+name+'">'+KinanIcons.svg(icon)+'</button>';
      return '<span class="site-acc-cell"><button type="button" class="site-acc'+(on?' on':'')+'" data-activate-member="'+item.id+'" data-acc-color="'+color+'" data-name="'+name+'"'+(iconRail?' data-k-tip="'+name+'"':'')+' aria-label="'+name+'" aria-pressed="'+on+'"><span class="site-acc-icon">'+(split?markOf(item):faviconOf({favicon:siteMeta.siteFavicon}))+'</span><span class="site-acc-name" aria-hidden="true"><bdi>'+name+'</bdi></span></button>'+
        (split?act('detach','kxSplitSeparate','link-off','data-end-split')+act('close','closeTab','close'):act('detach','accountDetach','link-off')+act('close','accountCloseOne','close'))+'</span>'};
    // After the mini tabs: «add an account», or «end split» where the rows have no detach button (the strip and the icon rail).
    const tail=split?(iconRail?'<button type="button" class="site-acc-add" data-end-split="'+tab.id+'" data-k-tip="'+esc(t('kxSplitSeparate'))+'" aria-label="'+esc(t('kxSplitSeparate'))+'">'+KinanIcons.svg('link-off')+'</button>':''):
      siteMembers.length<window.KINAN_TAB_SITES.MAX?'<button type="button" class="site-acc-add" data-add-account="'+tab.id+'" title="'+esc(t('siteAccountAdd'))+'" aria-label="'+esc(t('siteAccountAdd'))+'">'+KinanIcons.svg('user-plus')+'</button>':'';
    const cluster=site?'<span class="site-accs" role="group" aria-label="'+esc(t(split?'kxSplitView':'siteGroupLabel'))+'">'+minis.map(cellOf).join('')+tail+'</span>':'';
    // × on a site tile closes only the account it shows (closing every account is in the tab's menu).
    const siteAttr=site?' data-sites="'+siteMembers.length+'" data-site="'+(split?'split':esc(tab.siteGroup))+'"':'';
    // Tab anatomy (ui/tab-anatomy.css): one LEAD slot holds the icon and, for a tab with sound, the speaker that mutes it
    // (shown on hover or keyboard focus: on the current tab, on list rows and, in the two vertical layouts, on any tab that
    // is sounding; the class below is what lets the rail keep that speaker when the tab is not current). The horizontal strip
    // and the vertical rail / its expanded list mark sound with a small pip on the icon's corner: status only, never a click
    // target (pointer-events none, no hit area), so a sounding tab has one sound control, the speaker (owner, 2026-12-05).
    // A split shows both pages' icons in pane order. The × is the END slot; background icon tiles have none (middle-click,
    // Ctrl+W or the tab menu close them), so the whole tile opens the tab.
    const sound=tileSounding,soundLabel=esc(t(tileMuted?'tabUnmute':'tabMute'));
    const leadMark=split?'<span class="tab-mark tab-pair">'+minis.map(markOf).join('<i aria-hidden="true"></i>')+'</span>':'<span class="tab-mark">'+(site?faviconOf({favicon:siteMeta.siteFavicon}):mark)+'</span>';
    const lead='<span class="tab-symbol'+(site?' site-symbol':'')+'">'+leadMark+sleepMark+
      (sound?'<span class="tab-pip'+(tileMuted?' is-muted':'')+'" aria-hidden="true">'+KinanIcons.svg(tileMuted?'volume-off':'volume')+'</span>':'')+(sound?
      '<button class="tab-audio'+(tileMuted?' is-muted':'')+'" type="button" data-tab-audio="'+tab.id+'" data-muted="'+!!tileMuted+'" aria-pressed="'+!!tileMuted+'" aria-label="'+soundLabel+'" title="'+soundLabel+'">'+KinanIcons.svg(tileMuted?'volume-off':'volume')+'</button>':'')+'</span>';
    // The account colour is the tile's own edge: one colour for a tab in an account, one arc per account for a site with several (a bar on the start edge in list rows).
    const siteAccounts=site&&!split?siteMembers.map(m=>TAB_ACC_HEX[accountOf(m)?.color]||'var(--muted)'):null;
    const edgeStyle=siteAccounts?' style="--segs:'+tabAccountSegments(siteAccounts)+';--segs-v:'+tabAccountBar(siteAccounts)+'"':'';
    // The icon rail's CURRENT tile mutes from its own corner (owner 2026-12-06, plan A §4): an 18px disc centred on the
    // tile's bottom END corner, mirroring the × on the top one, so neither covers the site icon. Drawn for the current
    // sounding tab only and shown by tab-anatomy.css in the icon rail alone (every other layout keeps the LEAD speaker);
    // it is armed 400ms after the tile becomes current and ignores a double-click (app-events.js, KINAN_CLOSE_GUARD).
    const muteKey=shortcutText('mute'),corner=sound&&active?'<button class="tab-sound'+(tileMuted?' is-muted':'')+'" type="button" tabindex="-1" data-tab-audio="'+tab.id+'" data-muted="'+!!tileMuted+'" aria-pressed="'+!!tileMuted+'" aria-label="'+soundLabel+'" data-k-tip="'+esc(t(tileMuted?'tabUnmute':'tabMute')+(muteKey?' ('+muteKey+')':''))+'">'+KinanIcons.svg(tileMuted?'volume-off':'volume')+'</button>':'';
    // The × names itself with its shortcut in KINAN's tip, like every other icon button (UI audit B8).
    const closeTip=t(site&&!split?'accountCloseOne':'closeTab')+(shortcutText('closeTab')?' ('+shortcutText('closeTab')+')':'');
    return groupHeader+'<div class="'+classes+'"'+(tab.loading?' aria-busy="true"':'')+(account?' data-acc-color="'+esc(account.color)+'"':'')+siteAttr+edgeStyle+(vertical&&!site?' data-k-tip="'+label+'"':'')+' data-activate="'+tab.id+'" role="tab" draggable="true" tabindex="'+(active?'0':'-1')+'" aria-selected="'+active+'" aria-label="'+label+'">'+
      (account||siteAccounts?'<span class="tab-account-bar'+(siteAccounts?' is-segmented':'')+'" aria-hidden="true"></span>':'')+groupDot+lead+(site?cluster:'')+'<span class="tabname" dir="auto" title="'+label+'">'+(site?siteTitle:title)+'</span>'+
      '<button class="tabclose" type="button" data-close="'+tab.id+'" data-k-tip="'+esc(closeTip)+'" aria-label="'+esc(t(site&&!split?'accountCloseOne':'closeTab'))+'">'+KinanIcons.svg("close")+'</button>'+corner+progress+'</div>';
    };
  return tileOf;
}
if(typeof window!=='undefined')window.KINAN_TAB_TILE=Object.freeze({tabTileMaker});
