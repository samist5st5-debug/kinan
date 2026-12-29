/* «مظهر الموقع» in the shell: the one button in the address bar and its window. On top, site dark mode (darken this
   site, brightness, contrast, warmth, and the general mode) and the site's text size beside those sliders; under
   it one row, «تخصيص المظهر», that opens the site
   style editor (ui/site-styles.js) inside the same window. The dark decision lives in the main process
   (electron/site-dark.js); this file only shows what it reports and asks for a change.
   No innerHTML: the menu is built with elements and text nodes. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let last = null;
  let expanded = false;
  let shape = '';
  // The text size of the site under the window, read from the site styles state (the dark state push does not
  // carry it): the applied rule's own size, the general size it beats, and the size the slider shows.
  let textState = null;
  let textPending = 0;
  let textLoading = '';

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const tab = () => browser.tabs.find((x) => x.id === browser.activeId) || null;
  const hostOf = (url) => { try { return new URL(url).hostname } catch { return '' } };
  // The icon library returns markup; it is parsed into an element instead of being assigned to innerHTML.
  const icon = (name) => {
    const holder = document.createElement('span');
    holder.className = 'site-dark-icon';
    holder.setAttribute('aria-hidden', 'true');
    holder.append(document.createRange().createContextualFragment(KinanIcons.svg(name)));
    return holder;
  };
  const siteUrl = () => tab()?.url || '';
  const hostKeyOf = (url) => hostOf(url).toLowerCase().replace(/^www\./, '');
  const panel = () => $('siteDarkPopover');

  function close() {
    const p = panel();
    if (!p || p.hidden) return;
    p.hidden = true;
    expanded = false;
    p.replaceChildren();
    $('siteDarkButton')?.setAttribute('aria-expanded', 'false');
    overlay();
  }

  function setValue(row, value) {
    const out = row.querySelector('output');
    if (out) out.textContent = String(value);
  }

  // What changes the layout of the dark part; anything else only moves a value (syncValues).
  const shapeOf = (st) => JSON.stringify([!!st?.available, !!st?.detectedDark, !!st?.darken, st?.on ?? null, locale, !!browser.private]);

  // The window's frame is built once per opening; only the dark part is redrawn, so the editor under it keeps what
  // the person typed and nothing above it moves.
  function frame() {
    const p = panel();
    p.replaceChildren();
    const head = el('div', 'chrome-popover-heading');
    const title = el('strong');
    title.append(icon('site-styles'), document.createTextNode(t('siteStyles')));
    head.append(title);
    const shut = el('button');
    shut.type = 'button';
    shut.dataset.siteDarkClose = '';
    shut.dataset.kTip = t('close');
    shut.setAttribute('aria-label', t('close'));
    shut.append(icon('close'));
    head.append(shut);
    const body = el('div', 'site-info-body');
    const dark = el('div', 'site-dark-part');
    dark.id = 'siteDarkPart';
    const more = el('button', 'site-look-more');
    more.type = 'button';
    more.dataset.siteLookMore = '';
    more.setAttribute('aria-controls', 'siteLookEditor');
    more.setAttribute('aria-expanded', 'false');
    more.append(icon('customize'), el('span', '', t('siteStylesCustomize')), icon('chevron-down'));
    const editor = el('div', 'site-look-editor');
    editor.id = 'siteLookEditor';
    editor.hidden = true;
    body.append(dark, more, editor);
    p.append(head, body);
    p.dataset.locale = locale;
    shape = '';
  }

  // The window hangs under its button and never moves while it grows: its height is capped to the room below, and
  // the body scrolls inside it.
  function place() {
    const p = panel();
    if (!p || p.hidden) return;
    const button = $('siteDarkButton');
    const anchor = button && !button.hidden && button.getClientRects().length ? button : $('secure');
    const below = (anchor?.getBoundingClientRect().bottom || 83) + 7;
    p.style.maxHeight = Math.max(160, innerHeight - below - 8) + 'px';
    positionChromePopover(p, anchor, 340);
  }

  function draw() {
    const p = panel();
    // A language switch rewrites the frame too; the editor folds and keeps its words in the right language next time.
    if (p && !p.hidden && p.dataset.locale !== locale) { expanded = false; frame(); }
    const body = $('siteDarkPart');
    if (!p || p.hidden || !body) return;
    const st = last;
    shape = shapeOf(st);
    const focused = body.contains(document.activeElement) ? ['siteDarkToggle', 'siteDarkSlider', 'siteDarkMode', 'siteDarkAuto', 'siteTextSlider', 'siteTextAuto']
      .map((key) => document.activeElement.dataset[key] !== undefined && '[data-' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) + (document.activeElement.dataset[key] ? '="' + document.activeElement.dataset[key] + '"' : '') + ']').find(Boolean) : '';
    body.replaceChildren();
    const more = p.querySelector('[data-site-look-more]');
    more.hidden = !st || !st.available;

    if (!st || !st.available) {
      body.append(el('p', 'site-info-note', t('siteDarkNotSite')));
      return;
    }
    if (st.detectedDark) body.append(el('p', 'site-info-note', t('siteDarkAlready')));

    // The site's name with the KINAN switch beside it; what the switch does is its tip and its accessible name.
    const toggleRow = el('label', 'site-info-permission site-dark-toggle');
    toggleRow.dataset.kTip = t('siteDarkToggle');
    toggleRow.append(el('bdi', 'site-dark-host', hostOf(siteUrl())));
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.setAttribute('role', 'switch');
    check.setAttribute('aria-label', t('siteDarkToggle'));
    check.checked = st.on === true || (st.on === null && st.darken);
    check.dataset.siteDarkToggle = '';
    toggleRow.append(check);
    body.append(toggleRow);

    const sliders = [
      ['brightness', 'siteDarkBrightness', 50, 150, 'weather-sun'],
      ['contrast', 'siteDarkContrast', 50, 150, 'appearance'],
      ['sepia', 'siteDarkSepia', 0, 100, 'warmth'],
    ];
    for (const [key, label, min, max, glyph] of sliders) {
      const row = el('label', 'site-dark-row');
      row.dataset.siteDarkRow = key;
      row.dataset.kTip = t(label);
      // UX audit 2026-12-11 (item 8): each slider names itself in the row, in the row's own text (like «تخصيص المظهر» under it).
      row.append(icon(glyph), el('span', 'site-dark-label', t(label)));
      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(min);
      range.max = String(max);
      range.step = '1';
      range.value = String(st[key]);
      range.dataset.siteDarkSlider = key;
      range.setAttribute('aria-label', t(label));
      // Nothing to adjust while KINAN is not darkening the page.
      range.disabled = !st.darken;
      row.classList.toggle('is-off', !st.darken);
      row.append(range, el('output', 'site-dark-value', String(st[key])));
      body.append(row);
    }

    // The site's text size lives in the private window only when private.
    const text = textState && textState.tabId === browser.activeId && textState.host === hostKeyOf(siteUrl()) ? textState : null;
    if (text) {
      const row = el('label', 'site-dark-row');
      row.dataset.siteTextRow = '';
      row.dataset.kTip = t('siteTextSize');
      row.append(icon('text-tool'));
      const range = document.createElement('input');
      range.type = 'range';
      range.min = '80';
      range.max = '150';
      range.step = '5';
      range.value = String(text.effective);
      range.dataset.siteTextSlider = '';
      range.setAttribute('aria-label', t('siteTextSize'));
      row.append(range, el('output', 'site-dark-value', text.effective + '%'));
      body.append(row);
      // A site's own size beats the general size: say so, and offer the way back, as with the dark choice.
      if (text.appliedScale) {
        const own = el('div', 'site-dark-own');
        const back = el('button', 'k-ib');
        back.type = 'button';
        back.dataset.siteTextAuto = '';
        back.dataset.kTip = t('siteTextSizeFollow');
        back.setAttribute('aria-label', t('siteTextSizeFollow'));
        back.append(icon('reset'));
        own.append(el('p', 'site-info-note', t('siteTextSizeOwnChoice')), back);
        body.append(own);
      }
    }

    const modeRow = el('label', 'site-dark-row site-dark-mode');
    modeRow.dataset.kTip = t('siteDarkMode');
    modeRow.append(icon('globe'));
    const select = document.createElement('select');
    select.className = 'kx-select';
    select.dataset.siteDarkMode = '';
    select.setAttribute('aria-label', t('siteDarkMode'));
    for (const [value, label] of [['auto', 'siteDarkModeAuto'], ['always', 'siteDarkModeAlways'], ['never', 'siteDarkModeNever']]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = t(label);
      if (st.mode === value) option.selected = true;
      select.append(option);
    }
    modeRow.append(select);
    body.append(modeRow);

    // A site's own choice beats the general mode: say so, or the mode list looks dead on this site.
    if (st.on !== null && !browser.private) {
      const own = el('div', 'site-dark-own');
      const back = el('button', 'k-ib');
      back.type = 'button';
      back.dataset.siteDarkAuto = '';
      back.dataset.kTip = t('siteDarkFollow');
      back.setAttribute('aria-label', t('siteDarkFollow'));
      back.append(icon('reset'));
      own.append(el('p', 'site-info-note', t('siteDarkOwnChoice')), back);
      body.append(own);
    }

    if (browser.private) body.append(el('p', 'site-info-note', t('siteDarkPrivate')));
    if (focused) body.querySelector(focused)?.focus({ preventScroll: true });
  }

  // Redrawing while a slider has the keyboard would drop the focus mid-drag; only the numbers move then.
  function syncValues() {
    const p = panel();
    if (!p || !last) return;
    for (const row of p.querySelectorAll('[data-site-dark-row]')) {
      const key = row.dataset.siteDarkRow;
      const range = row.querySelector('input[type=range]');
      if (range && Number(range.value) !== last[key]) range.value = String(last[key]);
      setValue(row, last[key]);
    }
    const textRange = p.querySelector('[data-site-text-slider]');
    if (textRange && textState && Number(textRange.value) !== textState.effective) {
      textRange.value = String(textState.effective);
      const out = textRange.closest('[data-site-text-row]')?.querySelector('output');
      if (out) out.textContent = textState.effective + '%';
    }
    const toggle = p.querySelector('[data-site-dark-toggle]');
    if (toggle) toggle.checked = last.on === true || (last.on === null && !!last.darken);
    const mode = p.querySelector('[data-site-dark-mode]');
    if (mode && mode.value !== last.mode) mode.value = last.mode;
  }

  function refresh() {
    const current = tab();
    last = current && current.siteDark ? current.siteDark : null;
    const button = $('siteDarkButton');
    if (button) {
      const offered = !!(last && last.available);
      button.hidden = !offered;
      const dark = !!(last && last.darken);
      button.classList.toggle('is-active', dark);
      button.setAttribute('aria-pressed', String(dark));
      button.dataset.kTip = t('siteStyles');
      button.setAttribute('aria-label', t('siteStyles'));
    }
    const p = panel();
    if (!p || p.hidden) return;
    if (!last || !last.available) return close();
    // A new tab or a new site under the open window: the text size belongs to the site, so read it again.
    if (!textState || textState.tabId !== browser.activeId || textState.host !== hostKeyOf(siteUrl())) void loadText();
    if (shapeOf(last) === shape) syncValues();
    else { draw(); place(); }
  }

  async function save(changes) {
    const url = siteUrl();
    if (!url) return;
    try {
      const result = await api.siteDarkSet({ url, ...changes });
      if (result && result.ok === false) notice?.(result.error === 'private' ? 'siteDarkPrivate' : 'siteDarkFailed');
    } catch { /* the next state push shows the truth */ }
  }

  async function loadText() {
    const current = tab();
    if (!current || typeof api.siteStyleState !== 'function') { textState = null; return; }
    const id = current.id;
    const key = id + ' ' + hostKeyOf(current.url || '');
    if (textLoading === key) return;
    textLoading = key;
    let st = null;
    try { st = await api.siteStyleState(id); } catch { st = null; }
    if (textLoading === key) textLoading = '';
    if (!st || !st.available || tab()?.id !== id) return;
    // The rule that actually applies (the exact host, else the parent saved for its subdomains) is the one the
    // slider edits, exactly as the style editor opens the parent's rule on a child page.
    const applied = st.rule || st.inherited || null;
    const appliedScale = applied?.options?.textScale || 0;
    const general = st.textScaleDefault || 0;
    textState = { tabId: id, host: st.host, appliedHost: applied?.host || st.host, appliedScale, general, effective: appliedScale || general || 100 };
    const p = panel();
    if (p && !p.hidden) { draw(); place(); }
  }

  // Saving keeps the whole rule: the slider merges its size into the saved options and never wipes a selector,
  // custom CSS or the other options. Back to following the general size, a rule left with nothing is deleted.
  async function saveText(scale) {
    const current = tab();
    if (!current || !textState) return;
    const host = textState.appliedHost;
    try {
      const full = await api.siteStyleGet(host).catch(() => null);
      const options = { ...(full?.options || {}), textScale: scale };
      const empty = !full?.selector && !full?.css && !options.hide && !options.fontSize && !options.textScale &&
        !options.fontFamily && !options.color && !options.background && !options.maxWidth && !options.lineHeight;
      const result = empty
        ? { ok: await api.siteStyleDelete(host) }
        : await api.siteStyleSave({ url: siteUrl(), host, selector: full?.selector || '', css: full?.css || '', options, subdomains: !!full?.subdomains, enabled: true });
      if (result && result.ok === false) notice?.('siteTextSizeFailed');
    } catch { notice?.('siteTextSizeFailed'); }
  }

  async function expand(on, resume = false) {
    const p = panel();
    const editor = $('siteLookEditor');
    if (!p || !editor) return;
    if (on && !(await window.KinanSiteStyles?.mount(editor, resume))) return;
    if (p.hidden || !editor.isConnected) return;
    expanded = on;
    editor.hidden = !on;
    p.querySelector('[data-site-look-more]')?.setAttribute('aria-expanded', String(on));
    place();
  }

  // open(): the shortcut and the button (a second press closes). open({expand:true}) opens, or keeps open, with the
  // editor unfolded; resume keeps what was typed before picking an element.
  function open({ expand: wantEditor = false, resume = false } = {}) {
    const p = panel();
    if (!p) return;
    if (!p.hidden) return wantEditor ? void expand(true, resume) : close();
    closeDownloadsPopover();
    closeSiteInfo();
    closeReaderSettings?.();
    closeNotePanel?.();
    // Audit 2026-12-06: one of «مظهر الموقع» and the translate surfaces at a time (it used to open over them).
    if (typeof closeTranslatePopover === 'function') closeTranslatePopover();
    if (typeof hideTranslateHint === 'function') hideTranslateHint();
    last = tab()?.siteDark || null;
    p.hidden = false;
    $('siteDarkButton')?.setAttribute('aria-expanded', 'true');
    p.setAttribute('aria-label', t('siteStyles'));
    frame();
    draw();
    place();
    overlay();
    void loadText();
    if (wantEditor) void expand(true, resume);
  }

  const p = panel();
  if (p) {
    p.addEventListener('click', (event) => {
      if (event.target.closest('[data-site-dark-close]')) close();
      else if (event.target.closest('[data-site-look-more]')) void expand(!expanded);
      else if (event.target.closest('[data-site-dark-auto]')) void save({ on: null });
      else if (event.target.closest('[data-site-text-auto]')) void saveText(0).then(() => loadText());
    });
    // The page follows the slider while it is dragged, at most about eight times a second.
    let pending = 0;
    p.addEventListener('input', (event) => {
      const textRange = event.target.closest('[data-site-text-slider]');
      if (textRange) {
        const out = textRange.closest('[data-site-text-row]')?.querySelector('output');
        if (out) out.textContent = textRange.value + '%';
        if (textState) textState.effective = Number(textRange.value);
        // The page follows the slider while it is dragged, at most about eight times a second.
        if (!textPending) textPending = setTimeout(() => { textPending = 0; if (!p.hidden && textState) void saveText(textState.effective); }, 120);
        return;
      }
      const range = event.target.closest('[data-site-dark-slider]');
      if (!range) return;
      const row = range.closest('[data-site-dark-row]');
      setValue(row, range.value);
      if (last) last[range.dataset.siteDarkSlider] = Number(range.value);
      if (!pending) pending = setTimeout(() => { pending = 0; if (!p.hidden) void save({ on: true, ...currentSliders() }); }, 120);
    });
    p.addEventListener('change', (event) => {
      const textRange = event.target.closest('[data-site-text-slider]');
      if (textRange) {
        clearTimeout(textPending);
        textPending = 0;
        void saveText(Number(textRange.value)).then(() => loadText());
        return;
      }
      const toggle = event.target.closest('[data-site-dark-toggle]');
      if (toggle) { void save({ on: toggle.checked }); return; }
      const range = event.target.closest('[data-site-dark-slider]');
      if (range) {
        clearTimeout(pending);
        pending = 0;
        // Moving a slider asks for this site to be darkened: a number with no dark page behind it means nothing.
        void save({ on: true, ...currentSliders() });
        return;
      }
      const mode = event.target.closest('[data-site-dark-mode]');
      if (mode) {
        const asked = api.siteDarkMode ? api.siteDarkMode(mode.value) : null;
        asked?.then?.(() => {}).catch?.(() => {});
      }
    });
  }
  function currentSliders() {
    const values = {};
    for (const row of panel()?.querySelectorAll('[data-site-dark-row]') || []) {
      const key = row.dataset.siteDarkRow;
      const range = row.querySelector('input[type=range]');
      if (range) values[key] = Number(range.value);
    }
    return values;
  }
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && panel() && !panel().hidden) close();
  });
  $('siteDarkButton')?.addEventListener('click', () => open());
  addEventListener('resize', place);
  // «معلومات الموقع» carries the same switch as this window (owner 2026-12-12): one save for both.
  const setDark = (on) => save({ on: !!on });
  const state = () => tab()?.siteDark || null;
  window.KINAN_SITE_DARK = { refresh, open, close, place, setDark, state };
})();
