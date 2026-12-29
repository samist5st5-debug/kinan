'use strict';
// Settings card for installed site apps (electron/site-apps.js). The card itself is drawn by
// kinan-experience.js with the shared settings helpers; this module only fills its body, using DOM
// nodes throughout so a site name or address can never become markup.
(function () {
  const api = window.kinan;
  let generation = 0;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const icon = name => {
    const wrap = el('span', 'kx-action-icon');
    wrap.setAttribute('aria-hidden', 'true');
    wrap.append(KinanIcons.el(name));
    return wrap;
  };

  const actionButton = (labelKey, iconName, onClick) => {
    const button = el('button', 'kx-action');
    button.type = 'button';
    button.append(icon(iconName), el('span', '', t(labelKey)));
    button.addEventListener('click', onClick);
    return button;
  };

  // A row's actions are the shared expanding row actions (KinanMotion.action), like the clipboard and downloads rows.
  const iconButton = (labelKey, iconName, onClick, danger = false) =>
    KinanMotion.actionEl({ label: t(labelKey), name: iconName, danger }, onClick);

  function errorKey(result) {
    return {
      'invalid-url': 'siteAppsInvalidUrl',
      'no-site': 'siteAppsNoCurrentSite',
      limit: 'siteAppsLimit',
      'shortcut-failed': 'siteAppsShortcutFailed',
      'save-failed': 'siteAppsSaveFailed',
      'safe-mode': 'siteAppsSafeMode',
      private: 'siteAppsPrivateNote',
      'not-found': 'siteAppsNotFound',
      'account-tab': 'siteAppsAccountTab',
    }[result?.error] || 'kxOperationFailed';
  }

  function withName(key, name) {
    return t(key).replace('{name}', name).replace('{الاسم}', name);
  }

  async function installCurrent() {
    const result = await api.siteAppsInstallCurrent().catch(() => null);
    if (!result?.ok) {
      notice(errorKey(result));
      return result;
    }
    if (result.existing) await api.siteAppsOpen(result.app.id).catch(() => null);
    notice(result.existing ? 'siteAppsAlreadyInstalled' : 'siteAppsInstalled');
    return result;
  }

  function removalMessage(result) {
    const status = result.error === 'data-clear-failed' ? 'siteAppsClearFailed'
      : result.error === 'checkpoint-failed' ? 'siteAppsCheckpointFailed'
      : result.dataCleared ? 'siteAppsDataCleared' : 'siteAppsUninstalled';
    const parts = [t(status)];
    if (result.shortcutKept) parts.push(t('siteAppsShortcutKept'));
    else if (result.shortcutRemoved === false) parts.push(t('siteAppsShortcutRemoveFailed'));
    return parts.join(' ');
  }

  async function showRemoval(id, result) {
    while (result.retryToken) {
      const retry = await kinanConfirm(removalMessage(result), {
        detail: result.origin,
        confirmLabel: result.dataCleared ? 'siteAppsRetryCheckpoint' : 'siteAppsRetryClear',
        cancelLabel: 'close',
      });
      if (retry !== true) return;
      result = await api.siteAppsUninstall({ id, deleteData: true, retryToken: result.retryToken })
        .catch(() => null);
      if (!result?.uninstalled) {
        notice('siteAppsRetryUnavailable');
        return;
      }
    }
    notice(removalMessage(result));
  }

  function appRow(app, refresh) {
    const row = el('div', 'kx-site-app-row');
    row.setAttribute('role', 'listitem');

    const mark = el('span', 'kx-site-app-icon');
    mark.setAttribute('aria-hidden', 'true');
    if (/^data:image\/png;base64,/.test(app.icon || '')) {
      const image = el('img');
      image.src = app.icon;
      image.alt = '';
      mark.append(image);
    } else {
      mark.append(KinanIcons.el('app'));
    }

    const info = el('span', 'kx-site-app-info');
    const name = el('strong', '', app.name);
    const host = el('small', '', app.host);
    host.dir = 'ltr';
    const status = el('small', 'kx-site-app-status',
      t(app.open ? 'siteAppsOpenNow' : app.shortcut ? 'siteAppsShortcutReady' : 'siteAppsNoShortcut'));
    info.append(name, host, status);

    const actions = el('span', 'kx-site-app-actions km-actions');
    actions.append(
      iconButton('siteAppsOpen', 'open-external', async () => {
        const result = await api.siteAppsOpen(app.id).catch(() => null);
        if (!result?.ok) notice(errorKey(result));
        await refresh();
      }),
      iconButton('siteAppsUninstall', 'trash', async () => {
        const answer = await kinanConfirm(withName('siteAppsUninstallAsk', app.name), {
          detail: t('siteAppsUninstallDetail'),
          confirmLabel: 'siteAppsUninstallKeepData',
          extraLabel: 'siteAppsUninstallDeleteData',
          dangerOnExtra: true,
        });
        if (!answer) return;
        const result = await api.siteAppsUninstall({
          id: app.id,
          deleteData: answer?.action === 'extra',
        }).catch(() => null);
        if (!result?.uninstalled) {
          notice(errorKey(result));
          return;
        }
        await refresh(true);
        await showRemoval(app.id, result);
      }, true),
    );

    row.append(mark, info, actions);
    return row;
  }

  async function mountSettings() {
    const body = document.getElementById('kxSiteAppsBody');
    if (!body) return;
    const current = ++generation;

    if (browser.private) {
      body.replaceChildren(el('p', 'kx-note', t('siteAppsPrivateNote')));
      return;
    }

    body.replaceChildren(el('p', 'kx-note', t('siteAppsLoading')));
    const result = await api.siteAppsList().catch(() => null);
    if (current !== generation || !body.isConnected) return;
    if (!result?.ok) {
      body.replaceChildren(el('p', 'kx-note', t(errorKey(result))));
      return;
    }

    const refresh = async focusFirst => {
      await mountSettings();
      if (focusFirst) {
        const next = document.getElementById('kxSiteAppsBody');
        KinanFocus.first(next)?.focus({ preventScroll: true });
      }
    };

    const note = el('p', 'kx-note', t('siteAppsNote'));
    const actions = el('div', 'kx-inline-actions');
    const installCurrentButton = actionButton('siteAppsInstallCurrent', 'app', async () => {
      installCurrentButton.disabled = true;
      await installCurrent();
      await refresh();
    });
    installCurrentButton.id = 'kxSiteAppsInstallCurrent';

    const addForm = el('form', 'kx-site-apps-add');
    addForm.hidden = true;
    const urlLabel = el('label', 'kx-select');
    urlLabel.append(el('span', '', t('siteAppsAddress')));
    const urlInput = el('input');
    urlInput.type = 'url';
    urlInput.dir = 'ltr';
    urlInput.autocomplete = 'off';
    urlInput.spellcheck = false;
    urlInput.required = true;
    urlInput.placeholder = 'example.com'; // an address, the same in both languages (no Latin word in the Arabic catalog)
    urlInput.setAttribute('aria-label', t('siteAppsAddress'));
    urlLabel.append(urlInput);

    const nameLabel = el('label', 'kx-select');
    nameLabel.append(el('span', '', t('siteAppsName')));
    const nameInput = el('input');
    nameInput.type = 'text';
    nameInput.maxLength = 80;
    nameInput.autocomplete = 'off';
    nameInput.placeholder = t('siteAppsNamePlaceholder');
    nameInput.setAttribute('aria-label', t('siteAppsName'));
    nameLabel.append(nameInput);

    const submit = actionButton('siteAppsInstall', 'plus', () => {});
    submit.type = 'submit';
    addForm.append(urlLabel, nameLabel, submit);
    addForm.addEventListener('submit', async event => {
      event.preventDefault();
      let url = urlInput.value.trim();
      if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
        url = (/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(url) ? 'http://' : 'https://') + url;
      }
      submit.disabled = true;
      const installed = await api.siteAppsInstallUrl({ url, name: nameInput.value.trim() }).catch(() => null);
      if (!installed?.ok) {
        notice(errorKey(installed));
        submit.disabled = false;
        urlInput.focus();
        return;
      }
      if (installed.existing) await api.siteAppsOpen(installed.app.id).catch(() => null);
      notice(installed.existing ? 'siteAppsAlreadyInstalled' : 'siteAppsInstalled');
      await refresh();
    });

    const addButton = actionButton('siteAppsAddByAddress', 'plus', () => {
      addForm.hidden = !addForm.hidden;
      if (!addForm.hidden) urlInput.focus();
    });
    actions.append(installCurrentButton, addButton);

    const list = el('div', 'kx-site-apps-list');
    list.setAttribute('role', 'list');
    list.setAttribute('aria-live', 'polite');
    if (result.apps.length) {
      for (const app of result.apps) list.append(appRow(app, refresh));
    } else {
      list.append(el('p', 'kx-note', t('siteAppsEmpty')));
    }

    body.replaceChildren(note, actions, addForm, list);
  }

  // The address bar's button (owner 2026-12-11): main.js says per tab whether the page's origin can be installed
  // («install») or already is («open» with the app id); nothing is offered where an app cannot be made.
  function siteName(url) {
    try {
      const parsed = new URL(url);
      return /^https?:$/.test(parsed.protocol) ? parsed.hostname.replace(/^www\./, '') : '';
    } catch { return ''; }
  }

  function paintButton(tab) {
    const button = document.getElementById('siteAppButton');
    if (!button) return;
    const offer = !browser.private && tab?.siteApp ? tab.siteApp : null;
    button.hidden = !offer;
    if (!offer) return;
    const open = offer.state === 'open';
    const name = open ? 'app-open' : 'app-install';
    if (button.dataset.icon !== name) {
      button.dataset.icon = name;
      button.replaceChildren(KinanIcons.el(name));
    }
    const label = open ? t('siteAppOpenTip') : t('siteAppInstallTip').replace('{site}', siteName(tab.url) || '');
    button.dataset.siteApp = open ? 'open' : 'install';
    button.dataset.siteAppId = open ? String(offer.id || '') : '';
    if (button.dataset.kTip !== label) button.dataset.kTip = label;
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
  }

  document.getElementById('siteAppButton')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    if (button.dataset.busy) return;
    button.dataset.busy = '1';
    try {
      if (button.dataset.siteApp === 'open') {
        const result = await api.siteAppsOpen(button.dataset.siteAppId || '').catch(() => null);
        if (!result?.ok) notice(errorKey(result));
      } else {
        await installCurrent();
      }
    } finally {
      delete button.dataset.busy;
    }
  });

  window.KINAN_SITE_APPS = Object.freeze({ mountSettings, installCurrent, paintButton });
})();
