'use strict';
/* Create a static web-preview bundle from the REAL desktop UI.
   Does not package or upload Electron source, passwords, private GitHub files,
   Node dependencies, or native launch capabilities. */
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),source=path.join(root,'ui');
const output=path.join(root,'web-preview','dist');
fs.rmSync(output,{recursive:true,force:true});
fs.mkdirSync(path.join(output,'assets'),{recursive:true});
const shared=['kinan-motion.css','kinan-icons.js','motion-curve.js','kinan-motion.js','kinan-select.js','text-utils.js','focus-return.js','kinan-icons.css','kinan-switch.js','kinan-hint.js','menu-submenu.js','league-card.js','tab-management.css',
  'bookmarks-explorer.css','browser-management.css','experience-v2.css','first-run.css',
  'shortcuts.js','command-actions.js','address-input.js','command-parser.js','command-bar.css','snap-layouts.css','sticky-notes.css','canvas.css','canvas.js','find-bar.css','find-bar.js','settings-cards.css','site-styles.css','customize-studio.css','quick-peek.css','quick-peek.js','design-v2.css','design-tabs.css','design-settings.css','zen-sheet.css','tab-anatomy.css','dialogs-v3.css','popup-window.css','update-dialog.css','capture-toast.css','capture-toast.js','editor.css','editor-props.css','media-panel.css','pdf-editor/pdf-color.js','pdf-editor/pdf-shapes.js','editor-tools.js','image-dimensions.js','editor.js','media-panel.js','sticky-notes-core.js','suggest-core.js','tab-strip.js','tab-flow.js','tab-sites.js','home-preferences.js','widget-preferences.js','app-widgets.js','home-board.js','home-brave.css','home-appearance.js','theme-preferences.js','theme-packs.js','theme-system.css','theme-backdrop.css','kinan-experience.js','bookmarks-explorer.js','i18n.js','prayer.js','address-display.js','app.js','features/prayer-card.js','app-price-watch.js','app-site-apps.js','app-video-subtitles.js','app-toolbar.js','features/tab-tile.js','features/vtabs-peek.js','features/bookmark-bar.js','app-autofill.js','app-popup-blocked.js','app-league.js','app-league-drawer.js','app-league-customize.js','app-translate-hint.js','app-translate-popover.js','app-panels.js','features/site-info.js','features/reader-panel.js','features/note-panel.js','features/address-suggest.js','features/clipboard-panel.js','site-styles.js','app-managers.js','features/downloads-ui.js','features/history-ui.js','features/tab-search.js','features/tab-context-menu.js','features/addons-launcher.js','app-account-tabs.js','app-events.js','features/side-peek-ui.js','features/video-skip-popover.js','features/capture-popover.js','app-boot.js','app-commands.js','app-snap-layouts.js','app-sticky-notes.js','app-tab-preview.js','site-dark.css','site-dark.js','first-run.js','glass/glass-tokens.css','glass/glass-base.css','glass/glass-chrome.css','glass/glass-tabs.css','glass/glass-content.css','glass/glass-popovers.css','glass/glass-panels.css','glass/glass-home.css','glass/glass-settings.css'];
// Browser URL rules apply to quoted and unquoted attributes, preserving suffixes.
function attributes(page){
 const tags=page.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<(script|link)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi);
 return [...tags].flatMap(([,tag,attrs])=>{
   const name=tag.toLowerCase()==='script'?'src':'href';
   const parsed=[...attrs.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=`<>]+))/g)];
   return parsed.filter(m=>m[1].toLowerCase()===name).map(m=>({url:m[2]??m[3]??m[4],script:name==='src'}));
 });
}
function localPath(value,relativeTo=''){
 if(!value||value.startsWith('#')||/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value))return null;
 const raw=decodeURIComponent(value.split(/[?#]/,1)[0]);
 assert(!raw.includes('\\')&&!raw.startsWith('/'),'Preview requires a relative URL: '+value);
 const target=path.posix.normalize(path.posix.join(relativeTo,raw));
 assert(target!=='..'&&!target.startsWith('../'),'Preview path escapes the output folder: '+value);
 return target;
}
function confirmOutputFile(value,from=''){
 const target=localPath(value,path.posix.dirname(from));
 if(target)assert(fs.existsSync(path.join(output,target))&&fs.statSync(path.join(output,target)).isFile(),
   'Missing preview dependency at '+from+': '+value);
}
function rewriteStylesheet(css,file){
 const toAssets=path.posix.relative(path.posix.dirname(file),'assets')+'/';
 return css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/gi,(full,double,single,bare)=>{
   const value=double??single??bare;
   return value.startsWith('../assets/')?full.replace('../assets/',toAssets):full;
 });
}
for(const file of shared){
  const src=path.join(source,file);
  assert(fs.statSync(src).isFile(),'Missing shared KINAN UI asset '+file);
  fs.mkdirSync(path.dirname(path.join(output,file)),{recursive:true}); // pdf-editor/pdf-color.js (the screenshot editor's colour chooser)
  if(file.endsWith('.js'))fs.writeFileSync(path.join(output,file),fs.readFileSync(src,'utf8').replaceAll('../assets/','assets/'));
  else fs.writeFileSync(path.join(output,file),rewriteStylesheet(fs.readFileSync(src,'utf8'),file));
}
// Only these desktop asset families are used by the UI. Do not deploy the
// bundled blockers, update trust files or new top-level assets by default.
for(const asset of ['brand','fonts','hark','search','kinan-mark.svg'])
 fs.cpSync(path.join(root,'assets',asset),path.join(output,'assets',asset),{recursive:true,verbatimSymlinks:true});
// The one add-ons registry is shared with the main process, so the shell loads it from electron/
// (../electron/internal-addons.js); the preview serves it beside the other scripts. It holds the eight built-in add-ons'
// ids, i18n keys, icon names and file names only.
const ADDONS_TAG=/<script\s+src\s*=\s*(?:"\.\.\/electron\/internal-addons\.js"|'\.\.\/electron\/internal-addons\.js'|\.\.\/electron\/internal-addons\.js)\s*>\s*<\/script>/i;
fs.copyFileSync(path.join(root,'electron','internal-addons.js'),path.join(output,'internal-addons.js'));
const previewBridge=fs.readFileSync(path.join(root,'web-preview','preview-bridge.js'),'utf8');
fs.writeFileSync(path.join(output,'preview-bridge.js'),previewBridge.replace(/const v='[^']+';/,'const v='+JSON.stringify(require('../package.json').version)+';'));
fs.writeFileSync(path.join(output,'preview.css'),rewriteStylesheet(fs.readFileSync(path.join(root,'web-preview','preview.css'),'utf8'),'preview.css'));
let html=fs.readFileSync(path.join(source,'index.html'),'utf8');
// The bounded menu is a native-only Electron surface; the web preview keeps its original inline menus.
html=html.replace(/<script src="menu-surface-shell\.js"><\/script>/,'');
html=html.replaceAll('../assets/','assets/');
assert(ADDONS_TAG.test(html),'the add-ons registry is not loaded by ui/index.html');
html=html.replace(ADDONS_TAG,'<script src="internal-addons.js"></script>');
// The desktop shell never touches the network (the main process does); the web preview stands in for the main
// process and fetches prayer times itself, so only the preview's policy allows that one host.
assert(html.includes("connect-src 'self' file: data:;"),'KINAN shell CSP not found');
html=html.replace("connect-src 'self' file: data:;","connect-src 'self' file: data: https://api.aladhan.com;");
assert(html.includes('<script src="app.js"></script>'),'KINAN app bootstrap not found');
assert(html.includes('<script src="prayer.js"></script>'),'Prayer module not loaded');
assert(html.includes('</head>') && html.includes('</body>'),'Invalid KINAN HTML');
html=html.replace('</head>',
  '  <link rel="stylesheet" href="preview.css">\n</head>');
html=html.replace('  <script src="app.js"></script>',
  '  <script src="preview-bridge.js"></script>\n  <script src="app.js"></script>');
html=html.replace('  <div id="dialogRoot"></div>',
  '  <div id="previewContent" class="preview-stage" hidden></div>\n'+
  '  <div id="previewIndicator" class="preview-indicator" aria-live="polite"></div>\n'+
  '  <div id="dialogRoot"></div>');
html=html.replace('<title>متصفح كينان</title>',
  '<title>KINAN Browser — UI Preview</title>');
fs.writeFileSync(path.join(output,'index.html'),html,'utf8');
const count=fs.readdirSync(output).length;
assert(html.indexOf('src="preview-bridge.js"') < html.indexOf('src="app.js"'));
assert(!html.includes('../assets/'),'Found broken asset path in preview');
for(const {url,script} of attributes(html)){
 if(script)assert(localPath(url)!==null,'Unexpected external preview script: '+url);
 confirmOutputFile(url,'index.html');
}
for(const file of [...shared.filter(name=>name.endsWith('.css')),'preview.css']){
 const css=fs.readFileSync(path.join(output,file),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
 for(const m of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/gi))
   confirmOutputFile(m[1]??m[2]??m[3],file);
 for(const m of css.matchAll(/@import\s+(?:"([^"]*)"|'([^']*)')/gi))confirmOutputFile(m[1]??m[2],file);
}
console.log('KINAN web preview is ready:',output,'('+count+' root assets).');
console.log('Deploy ONLY web-preview/dist; do not serve the repository root.');
