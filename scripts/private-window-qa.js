'use strict';
// Private windows are always dark: settings, the address bar, Hark's logo and the selected settings item
// follow the dark surfaces (the light page colour made the settings titles unreadable). Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const css=read('ui/experience-v2.css'),html=read('ui/index.html');
assert(html.includes('href="experience-v2.css"'),'the rules live in a stylesheet the shell loads');
assert(css.includes('body.private-mode #settingsView{background:var(--page)}'),'settings background is dark');
// The address bar and the settings items are mixed from the theme tokens, which private windows set to dark.
assert(css.includes('background:color-mix(in srgb,var(--text) 6%,var(--chrome-2));border-radius:10px'),'address bar follows the dark tokens');
assert(/\.kx-settings-nav button\{[^}]*color:var\(--text\)/.test(css),'settings items follow the dark text token');
assert(css.includes('.kx-settings-nav button.selected{color:var(--text);background:var(--accent-soft)}'),'the selected item stays readable');
assert(css.includes(',body.private-mode .hark-logo-on-dark{'));
console.log('OK private windows: dark settings, address bar and readable selected item.');
// The VPN button works in private windows: the VPN covers every session (private ones too), and the
// toggle no longer refuses a private window. Choosing a provider stays in the normal window's settings.
const main=read('electron/main.js')+require('./ipc-modules-source.js'),toggle=main.slice(main.indexOf("handle('encrypted-toggle'"),main.indexOf("handle('encrypted-toggle'")+300);
const {POLICY}=require('../electron/channel-policy.js');
assert.equal(POLICY['encrypted-toggle'].private,'custom','the shared VPN toggle retains its private-window-specific contract');
assert(toggle.includes("withProviderLock(async p=>")&&!toggle.includes('p.private'),'the private-window toggle shares the provider lock without a private-window guard');
assert(main.includes('...profiles.values()].map(p=>p.networkSession)'),'the in-browser VPN applies to private sessions too');
assert(main.includes('Promise.all([getBrowserVpn()?.applySession(loadingContents.session),pagesReady()]).then('),'new private pages await their VPN route before navigation (and, at start-up, the page gate)');
console.log('OK private windows: the VPN button turns it on and off.');
