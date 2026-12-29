'use strict';
// Site apps IPC. Every channel is denied to private windows in channel-policy.js: installing writes a
// persistent profile entry and a desktop shortcut, opening uses the normal shared session, and listing
// would reveal the normal profile's installed sites inside a private window.
function registerSiteAppsIpc({handle, siteApps, currentSite}) {
  handle('site-apps-list', () => ({ ok: true, apps: siteApps.list() }));

  handle('site-apps-install-current', async profile => {
    const current = currentSite?.(profile);
    if (current?.error) return { ok: false, error: current.error };
    if (!current?.url) return { ok: false, error: 'no-site' };
    return siteApps.install(current);
  });

  handle('site-apps-install-url', async (_profile, input) => {
    if (!input || typeof input !== 'object') return { ok: false, error: 'invalid-url' };
    return siteApps.install({
      url: typeof input.url === 'string' ? input.url.slice(0, 2048) : '',
      name: typeof input.name === 'string' ? input.name.slice(0, 80) : '',
    });
  });

  handle('site-apps-open', (_profile, id) => siteApps.open(typeof id === 'string' ? id : ''));

  handle('site-apps-uninstall', async (profile, input) => {
    if (!input || typeof input !== 'object') return { ok: false, error: 'not-found' };
    return siteApps.uninstall(typeof input.id === 'string' ? input.id : '', {
      profile,
      deleteData: input.deleteData === true,
      ...(Object.hasOwn(input, 'retryToken') ? { retryToken: input.retryToken } : {}),
    });
  });
}

module.exports = { registerSiteAppsIpc };
