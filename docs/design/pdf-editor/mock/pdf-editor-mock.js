/* PDF editor mock (design only, NOT loaded by the app). Injected into the real KINAN shell by shots.js so the browser
 * chrome, theme tokens, fonts and icons are the real ones. Draws:
 *   KPDF_MOCK.editor({panel:'fields'|'text'|'pages', drag:bool})  the PDF tab with a sample account-opening form
 *   KPDF_MOCK.start()                                             the empty tab (open from device, downloads, link)
 *   KPDF_MOCK.settingsCard()  KPDF_MOCK.customizeTile()  KPDF_MOCK.shortcutRow()
 * New icons follow ui/kinan-icons.js exactly: 24 grid, one line path in currentColor, one tone path in the accent,
 * [linePath, flip, filled, tonePath, toneIsStroke]. Existing icons come from KinanIcons.svg(). */
(function () {
  'use strict';
  const NEW_ICONS = {
    'pdf-editor': ['M13 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21H11M13 3v6h6M13 3l6 6v2.5M8.5 12.5h5M8.5 16H11M14 21v-2.3l5.2-5.2a1.6 1.6 0 0 1 2.3 2.3L16.3 21z', 0, 0, 'M13 3v6h6z', 0],
    'pointer': ['M6 4.5l12 5.2-5.1 1.8-1.8 5.1zM12.9 11.5l5.6 5.6', 0, 0, 'M7.6 7l7 3-3 1-1 3z', 0],
    'hand': ['M8.5 12.5V6a1.5 1.5 0 0 1 3 0v5.5M11.5 11V4.8a1.5 1.5 0 0 1 3 0V11M14.5 11V6.3a1.5 1.5 0 0 1 3 0V14a6.5 6.5 0 0 1-6.5 6.5h-.4a5.6 5.6 0 0 1-4.4-2.1L3.9 15.4a1.5 1.5 0 0 1 2.3-1.9l2.3 2.5', 0, 0, 'M9 15.5h8a5.5 5.5 0 0 1-5.5 4h-.3A4.6 4.6 0 0 1 7.6 18z', 0],
    'mark-dot': ['M8.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0', 0, 0, 'M8.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0', 0],
    'highlight': ['M14.5 4.5l5 5-7.8 7.8H6.7v-5zM6.7 17.3 4 20h5.2l1.3-1.3M11.8 7.2l5 5', 0, 0, 'M3.5 21.5h17', 1],
    'sign': ['M3.5 17c1.5-3 3-3.2 3.4-1 .4 2.3 1.6 2.4 3.4-.3M13.5 16.5l7-7a1.77 1.77 0 0 0-2.5-2.5l-7 7-.6 3.1zM3.5 20.5h17', 0, 0, 'M16.6 8.4l2.5 2.5', 1],
    'whiteout': ['M9.5 20.5h10M4.6 14.4l8.7-8.7a2 2 0 0 1 2.8 0l2.9 2.9a2 2 0 0 1 0 2.8l-8.2 8.2a3 3 0 0 1-4.2 0l-2-2a2.2 2.2 0 0 1 0-3.2zM8.6 10.4l5.8 5.8', 0, 0, 'M4.6 14.4l4-4 5.8 5.8-3.8 3.8a3 3 0 0 1-4.2 0l-2-2a2.2 2.2 0 0 1 0-3.2z', 0],
    'rotate-page': ['M8 8.5h6A1.5 1.5 0 0 1 15.5 10v9A1.5 1.5 0 0 1 14 20.5H8A1.5 1.5 0 0 1 6.5 19v-9A1.5 1.5 0 0 1 8 8.5zM12 3.5h1.5A5.5 5.5 0 0 1 19 9v2M17 9l2 2 2-2', 0, 0, 'M8 8.5h6A1.5 1.5 0 0 1 15.5 10v9A1.5 1.5 0 0 1 14 20.5H8A1.5 1.5 0 0 1 6.5 19v-9A1.5 1.5 0 0 1 8 8.5z', 0],
    'page-add': ['M13 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V9zM13 3v6h6M12 12.5v5M9.5 15h5', 0, 0, 'M13 3v6h6z', 0],
    'page-extract': ['M13 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21H12M13 3v6h6M13 3l6 6v4M15 18h6M18.5 15.5 21 18l-2.5 2.5', 1, 0, 'M13 3v6h6z', 0],
    'bold': ['M7.5 5h5.5a3.5 3.5 0 0 1 0 7H7.5zM7.5 12h6.5a3.5 3.5 0 0 1 0 7H7.5z', 0, 0, 'M7.5 12h6.5a3.5 3.5 0 0 1 0 7H7.5z', 0],
    'align-right': ['M4 6h16M10 10h10M4 14h16M10 18h10', 0, 0, '', 0],
    'align-center': ['M4 6h16M7 10h10M4 14h16M7 18h10', 0, 0, '', 0],
    'align-left': ['M4 6h16M4 10h10M4 14h16M4 18h10', 0, 0, '', 0]
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function icon(name, size) {
    const ic = NEW_ICONS[name];
    if (!ic) return KinanIcons.svg(name, { size: size || 20 });
    const s = size || 20;
    const tone = ic[3] ? (ic[4] ? '<path class="ki-tone ki-tone-line" d="' + ic[3] + '" fill="none"/>' : '<path class="ki-tone ki-tone-fill" d="' + ic[3] + '" stroke="none"/>') : '';
    return '<svg class="ki ki-' + name + (ic[1] ? ' ki-flip' : '') + '" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + tone + '<path class="ki-line" d="' + ic[0] + '"/></svg>';
  }
  const lang = () => (document.documentElement.lang === 'en' ? 1 : 0);
  const t = (key, vars) => {
    let s = (window.KPDF_STRINGS[key] || [key, key])[lang()];
    for (const [k, v] of Object.entries(vars || {})) s = s.split('{' + k + '}').join(v);
    return s;
  };
  // Existing app keys (ui/i18n.js) are read from the running shell.
  const app = key => (typeof window.__kpdfAppT === 'function' ? window.__kpdfAppT(key) : key); // the shell's own t(), handed over by shots.js
  const ib = (name, label, extra) => '<button type="button" class="k-ib' + (extra && extra.cls ? ' ' + extra.cls : '') + '"' + (extra && extra.pressed !== undefined ? ' aria-pressed="' + extra.pressed + '"' : '') + ' aria-label="' + esc(label) + '" data-k-tip="' + esc(label) + '">' + icon(name) + '</button>';
  const sep = '<span class="kpdf-sep" aria-hidden="true"></span>';

  function toolbar(opts) {
    const tool = opts.tool || 'text';
    const p = n => ({ pressed: tool === n ? 'true' : 'false' });
    return '<div class="kpdf-toolbar" role="toolbar" aria-label="' + esc(t('pdfEditorTitle')) + '">' +
      '<div class="kpdf-tools">' +
      ib('pointer', t('pdfToolSelect'), p('select')) + ib('hand', t('pdfToolHand'), p('hand')) + sep +
      ib('text-tool', t('pdfToolText'), p('text')) + ib('check', t('pdfToolCheck'), p('check')) + ib('close', t('pdfToolCross'), p('cross')) + ib('mark-dot', t('pdfToolDot'), p('dot')) + sep +
      ib('highlight', t('pdfToolHighlight'), p('highlight')) + ib('sign', t('pdfToolSign'), p('sign')) + ib('whiteout', t('pdfToolWhiteout'), p('whiteout')) + sep +
      ib('undo', app('screenshotEditUndo')) + ib('redo', app('screenshotEditRedo'), { cls: '', pressed: undefined }).replace('<button', '<button disabled') +
      '</div>' +
      '<div class="kpdf-zoom" role="group" aria-label="' + esc(t('pdfZoomLevel')) + '">' +
      '<button type="button" aria-label="' + esc(app('zoomBubbleOut')) + '">' + KinanIcons.svg('minus') + '</button><output>' + (opts.zoom || '90%') + '</output>' +
      '<button type="button" aria-label="' + esc(app('zoomBubbleIn')) + '">' + KinanIcons.svg('plus') + '</button></div>' +
      '<div class="kpdf-tools kpdf-tools-end">' + ib('search', app('kxFind')) + ib('print', app('kxPrint')) + ib('download', t('pdfDownloadCopy')) +
      '<span class="kpdf-save"><button type="button" class="kpdf-save-main">' + icon('save', 18) + '<span>' + esc(t('pdfSave')) + '</span></button>' +
      '<button type="button" class="kpdf-save-more" aria-haspopup="menu" aria-label="' + esc(t('pdfSaveMore')) + '">' + KinanIcons.svg('chevron-down', { size: 16 }) + '</button></span>' +
      '</div></div>';
  }

  /* ---------- The sample document (page 1). Its colours are the FILE's own pixels (pdf.js canvas), not theme tokens. */
  function page1(opts) {
    const f = (cls, label, value, state) => '<div class="doc-field ' + cls + '"><span class="doc-label">' + label + '</span><span class="doc-box">' +
      '<span class="kpdf-field' + (state ? ' is-' + state : '') + (value ? ' is-filled' : '') + '">' + (value ? '<span class="kpdf-value">' + value + '</span>' : '') + (state === 'focus' ? '<span class="kpdf-caret"></span>' : '') + '</span></span></div>';
    const cb = (label, on) => '<span class="doc-check"><span class="doc-square"><span class="kpdf-field kpdf-field-check' + (on ? ' is-filled' : '') + '">' + (on ? KinanIcons.svg('check', { size: 16 }) : '') + '</span></span>' + label + '</span>';
    return '<div class="doc" dir="rtl" lang="ar">' +
      '<header class="doc-head"><div class="doc-logo"><span></span></div><div><div class="doc-bank">مصرف الواحة</div><div class="doc-title">نموذج فتح حساب للأفراد</div></div><div class="doc-no">نموذج رقم ٠١-ف<br>الإصدار ٢٠٢٦</div></header>' +
      '<h3 class="doc-h">١. البيانات الشخصية</h3>' +
      '<div class="doc-grid">' +
      f('w2', 'الاسم الكامل', 'ريم عبدالله الحربي') + f('', 'رقم الهوية الوطنية', '١٠٩٨٧٦٥٤٣٢') +
      f('', 'تاريخ الميلاد', '١٤ / ٠٣ / ١٩٩٥') + f('', 'رقم الجوال', '٠٥٥ ١٢٣ ٤٥', opts.focus ? 'focus' : '') + f('', 'المدينة', '') +
      f('w2', 'العنوان الوطني', '') +
      '</div>' +
      '<h3 class="doc-h">٢. نوع الحساب</h3>' +
      '<div class="doc-row">' + cb('حساب جارٍ', false) + cb('حساب ادخار', true) + cb('حساب استثماري', false) + '</div>' +
      '<h3 class="doc-h">٣. مصدر الدخل</h3>' +
      '<div class="doc-line"><span class="doc-label">جهة العمل:</span><span class="doc-rule"></span>' +
      (opts.annot ? '<span class="kpdf-annot' + (opts.annotSelected ? ' is-selected' : '') + '">لا ينطبق، طالبة جامعية' + (opts.annotSelected ? '<i class="h h1"></i><i class="h h2"></i><i class="h h3"></i><i class="h h4"></i>' : '') + '</span>' : '') + '</div>' +
      '<div class="doc-line"><span class="doc-label">الدخل الشهري التقريبي:</span><span class="doc-rule"></span></div>' +
      '<h3 class="doc-h">٤. الإقرار</h3>' +
      '<p class="doc-p">أقر أنا الموقّع أدناه بأن جميع البيانات الواردة في هذا النموذج صحيحة وكاملة، ' + (opts.highlight ? '<mark class="kpdf-hl">وأتعهد بإبلاغ المصرف بأي تغيير يطرأ عليها خلال ثلاثين يوماً</mark>' : 'وأتعهد بإبلاغ المصرف بأي تغيير يطرأ عليها خلال ثلاثين يوماً') + '، وأوافق على الشروط والأحكام العامة للحسابات.</p>' +
      '<div class="doc-row doc-confirm"><span class="doc-check"><span class="doc-square doc-printed">' + (opts.mark ? '<span class="kpdf-mark">' + KinanIcons.svg('check', { size: 22 }) + '</span>' : '') + '</span>اطلعت على الشروط والأحكام ووافقت عليها</span></div>' +
      '<div class="doc-sign"><div><span class="doc-label">التوقيع:</span><span class="doc-rule doc-rule-sign">' + (opts.sign ? '<svg class="kpdf-ink" viewBox="0 0 160 44" aria-hidden="true"><path d="M8 30c10-18 18-22 22-12s-6 18 4 14 12-20 20-18-2 16 8 14 14-12 22-10 6 8 16 6 18-8 30-10 18 2 22 0"/></svg>' : '') + '</span></div>' +
      '<div><span class="doc-label">التاريخ:</span><span class="doc-rule"></span></div></div>' +
      '</div>';
  }
  function thumb(n, opts) {
    // A miniature of each page: block lines, never real text.
    const lines = n === 4 ? '<span class="th-scan"></span>' : '<span class="th-head"></span>' + '<span class="th-l"></span>'.repeat(n === 1 ? 6 : 9) + (n === 2 ? '<span class="th-box"></span>' : '');
    return '<li class="kpdf-thumb' + (opts.selected ? ' is-selected' : '') + (opts.current ? ' is-current' : '') + (opts.ghost ? ' is-ghost' : '') + '" aria-selected="' + !!opts.selected + '">' +
      '<span class="kpdf-thumb-paper' + (opts.rotated ? ' is-rot' : '') + '">' + lines + (opts.selected ? '<span class="kpdf-thumb-check">' + KinanIcons.svg('check', { size: 14 }) + '</span>' : '') + '</span>' +
      '<span class="kpdf-thumb-n">' + n + '</span></li>';
  }
  function panel(which, opts) {
    const seg = ['pages', 'text', 'fields'].map(id => '<button type="button" role="tab" aria-selected="' + (id === which) + '"' + (id === which ? ' class="selected"' : '') + '>' + esc(t(id === 'pages' ? 'pdfPanelPages' : id === 'text' ? 'pdfPanelText' : 'pdfPanelFields')) + '</button>').join('');
    let body = '';
    if (which === 'fields') {
      const row = (ic, name, val, extra) => '<li class="kpdf-frow' + (extra === 'current' ? ' is-current' : '') + '"><span class="kpdf-frow-icon">' + KinanIcons.svg(ic, { size: 18 }) + '</span><span class="kpdf-frow-text"><span class="kpdf-frow-name" dir="auto">' + name + '</span><span class="kpdf-frow-val' + (val ? '' : ' is-empty') + '">' + (val || esc(t('pdfFieldEmpty'))) + '</span></span>' + (extra === 'req' ? '<span class="kx-card-chip">' + esc(t('pdfFieldRequired')) + '</span>' : '') + '</li>';
      body = '<div class="kpdf-panel-head"><span class="kpdf-progress"><span style="--p:.57"></span></span><span class="kpdf-muted">' + esc(t('pdfFieldsDone', { 'المكتمل': '4', 'العدد': '7', done: '4', n: '7' })) + '</span></div>' +
        '<ul class="kpdf-flist">' + row('text-tool', 'الاسم الكامل', 'ريم عبدالله الحربي') + row('text-tool', 'رقم الهوية الوطنية', '١٠٩٨٧٦٥٤٣٢') + row('calendar', 'تاريخ الميلاد', '١٤ / ٠٣ / ١٩٩٥') +
        row('text-tool', 'رقم الجوال', '٠٥٥ ١٢٣ ٤٥', 'current') + row('text-tool', 'المدينة', '', 'req') + row('text-tool', 'العنوان الوطني', '', 'req') + row('checkbox-checked', 'نوع الحساب', 'حساب ادخار') + '</ul>' +
        '<div class="kpdf-panel-foot"><button type="button" class="kpdf-btn">' + KinanIcons.svg('arrow-down', { size: 18 }) + '<span>' + esc(t('pdfFieldNextEmpty')) + '</span></button></div>';
    } else if (which === 'text') {
      body = '<div class="kpdf-panel-head kpdf-panel-head-col"><div class="kx-choices kx-seg kpdf-seg-sm" role="radiogroup"><button type="button" class="selected">' + esc(t('pdfTextThisPage')) + '</button><button type="button">' + esc(t('pdfTextAllPages')) + '</button></div>' +
        '<div class="kpdf-row-btns"><button type="button" class="kpdf-btn">' + KinanIcons.svg('copy', { size: 18 }) + '<span>' + esc(t('pdfTextCopy')) + '</span></button><button type="button" class="kpdf-btn">' + KinanIcons.svg('download', { size: 18 }) + '<span>' + esc(t('pdfTextExport')) + '</span></button></div></div>' +
        '<div class="kpdf-text" dir="rtl" lang="ar"><p class="kpdf-muted kpdf-pmark">' + esc(t('pdfTextPageMark', { 'الرقم': '1', n: '1' })) + '</p>' +
        '<p>مصرف الواحة<br>نموذج فتح حساب للأفراد<br>نموذج رقم ٠١-ف — الإصدار ٢٠٢٦</p><p>١. البيانات الشخصية<br>الاسم الكامل: ريم عبدالله الحربي<br>رقم الهوية الوطنية: ١٠٩٨٧٦٥٤٣٢<br>تاريخ الميلاد: ١٤ / ٠٣ / ١٩٩٥<br>رقم الجوال: ٠٥٥ ١٢٣ ٤٥<br>المدينة:<br>العنوان الوطني:</p>' +
        '<p>٢. نوع الحساب<br>حساب جارٍ — <mark class="kpdf-sel">حساب ادخار</mark> — حساب استثماري</p><p>٣. مصدر الدخل<br>جهة العمل: لا ينطبق، طالبة جامعية</p>' +
        '</div><p class="kpdf-note">' + KinanIcons.svg('info', { size: 16 }) + '<span>' + esc(t('pdfTextScanned')) + '</span></p>';
    } else {
      const drag = opts.drag;
      body = '<div class="kpdf-panel-head kpdf-pages-actions"><span class="kpdf-sel-count">' + esc(t('pdfPagesSelected', { 'العدد': drag ? '2' : '1', 'الكل': '4', n: drag ? '2' : '1', total: '4' })) + '</span>' +
        '<span class="kpdf-pages-tools">' + ib('rotate-page', t('pdfPageRotate')) + ib('page-add', t('pdfPageInsertBlank')) + ib('page-extract', t('pdfPageExtract')) +
        '<button type="button" class="kpdf-del' + (drag ? ' is-hot' : '') + '" aria-label="' + esc(t('pdfPageDeleteTip')) + '">' + KinanIcons.svg('trash', { size: 18 }) + '<span>' + esc(t('pdfPageDelete')) + '</span></button></span></div>' +
        '<ol class="kpdf-thumbs">' + thumb(1, { current: true }) + thumb(2, { ghost: drag }) + thumb(3, { selected: drag }) + thumb(4, { selected: true }) +
        (drag ? '<li class="kpdf-drop" aria-hidden="true"></li>' : '') + '</ol>' +
        (drag ? '<div class="kpdf-dragging" aria-hidden="true">' + thumb(2, {}).replace('<li class="kpdf-thumb', '<div class="kpdf-thumb is-lifted').replace('</li>', '</div>') + '</div>' : '') +
        (drag ? '' : '<p class="kpdf-muted kpdf-hint">' + esc(t('pdfPagesHint')) + '</p>');
    }
    return '<aside class="kpdf-panel"><div class="kx-choices kx-seg kpdf-seg" role="tablist">' + seg + '</div><div class="kpdf-panel-body">' + body + '</div></aside>';
  }
  function formatBar() {
    const sw = (v, k, on) => '<button type="button" class="kpdf-swatch' + (on ? ' is-on' : '') + '" style="--sw:var(' + v + ')" aria-pressed="' + !!on + '" aria-label="' + esc(t(k)) + '" data-k-tip="' + esc(t(k)) + '"></button>';
    return '<div class="kpdf-fmt" role="toolbar" aria-label="' + esc(t('pdfToolText')) + '">' +
      '<button type="button" class="kpdf-size" aria-label="' + esc(t('pdfFmtSize')) + '"><span>14</span>' + KinanIcons.svg('chevron-down', { size: 14 }) + '</button>' + sep +
      sw('--doc-ink', 'pdfColorInk', true) + sw('--doc-accent', 'pdfColorAccent') + sw('--doc-red', 'pdfColorRed') + sw('--doc-green', 'pdfColorGreen') + sep +
      ib('bold', t('pdfFmtBold'), { pressed: 'false' }) + ib('align-right', t('pdfFmtAlignRight'), { pressed: 'true' }) + ib('align-center', t('pdfFmtAlignCenter'), { pressed: 'false' }) + ib('align-left', t('pdfFmtAlignLeft'), { pressed: 'false' }) + sep +
      '<button type="button" class="k-ib is-danger" aria-label="' + esc(t('pdfFmtDelete')) + '">' + KinanIcons.svg('trash') + '</button></div>';
  }
  function status(opts) {
    return '<footer class="kpdf-status"><span>' + esc(t('pdfPageOf', { 'الرقم': '1', 'العدد': '4', n: '1', total: '4' })) + '</span>' +
      '<span class="kpdf-status-end">' + (opts.unsaved ? '<span class="kpdf-unsaved"><span class="kpdf-dot" aria-hidden="true"></span>' + esc(t('pdfUnsaved')) + '</span>' : '') +
      '<span class="kpdf-private">' + KinanIcons.svg('lock', { size: 14 }) + esc(t('pdfEditorPrivacy')) + '</span></span></footer>';
  }
  function mount(html) {
    let v = document.getElementById('kpdfView');
    if (!v) { v = document.createElement('section'); v.id = 'kpdfView'; document.body.appendChild(v); }
    const top = Math.round(document.getElementById('browserChrome').getBoundingClientRect().bottom);
    v.style.setProperty('--kpdf-top', top + 'px');
    v.innerHTML = html; v.hidden = false;
    return v;
  }
  function tabAs(title) {
    const tab = document.querySelector('.tab.current');
    if (!tab) return;
    const mark = tab.querySelector('.tab-mark'); if (mark) mark.innerHTML = icon('pdf-editor');
    const name = tab.querySelector('.tabname'); if (name) { name.textContent = title; name.title = title; }
    tab.setAttribute('aria-label', title);
  }
  function address(v) { const a = document.getElementById('address'); if (a) { a.value = v; a.setAttribute('value', v); } }
  const FILE = 'نموذج-فتح-حساب.pdf';
  function editor(opts) {
    opts = Object.assign({ panel: 'fields', drag: false }, opts);
    const fields = opts.panel !== 'pages';
    const html = toolbar({ tool: opts.panel === 'pages' ? 'select' : 'text' }) +
      '<div class="kpdf-body">' + panel(opts.panel, opts) +
      '<main class="kpdf-main"><div class="kpdf-paper-wrap"><div class="kpdf-paper">' +
      page1({ focus: fields, annot: true, annotSelected: fields, mark: true, highlight: true, sign: true }) +
      (fields ? formatBar() : '') + '</div><div class="kpdf-paper kpdf-paper-next"></div></div></main></div>' + status({ unsaved: true });
    mount(html).className = 'kpdf-view' + (opts.panel === 'pages' ? ' is-pages' : '');
    tabAs(FILE);
    address('file:///C:/Users/User/Downloads/' + FILE);
  }
  function start() {
    const recent = [['استمارة-تسجيل-الجامعة.pdf', 'اليوم 10:42', '312 كيلوبايت'], ['استبيان-رضا-العملاء.pdf', 'أمس', '184 كيلوبايت'], ['عقد-الإيجار.pdf', '3 ديسمبر', '1.2 ميجابايت']];
    const enRecent = [['university-registration.pdf', 'Today 10:42', '312 KB'], ['customer-survey.pdf', 'Yesterday', '184 KB'], ['lease-2027.pdf', '3 Dec', '1.2 MB']];
    const rows = (lang() ? enRecent : recent).map(r => '<li class="kpdf-recent-row"><span class="kpdf-recent-icon">' + KinanIcons.svg('file', { size: 20 }) + '</span><span class="kpdf-recent-text"><span class="kpdf-recent-name" dir="auto">' + r[0] + '</span><span class="kpdf-muted">' + r[1] + ' · ' + r[2] + '</span></span><button type="button" class="kpdf-btn">' + icon('pdf-editor', 18) + '<span>' + esc(t('pdfEdit')) + '</span></button></li>').join('');
    const html = '<main class="kpdf-start"><div class="kpdf-start-card">' +
      '<div class="kpdf-drop-zone"><span class="kpdf-start-icon">' + icon('pdf-editor', 34) + '</span><h1>' + esc(t('pdfStartTitle')) + '</h1><p class="kpdf-muted">' + esc(t('pdfStartHint')) + '</p>' +
      '<button type="button" class="kpdf-primary">' + KinanIcons.svg('folder', { size: 18 }) + '<span>' + esc(t('pdfStartFromDevice')) + '</span></button><p class="kpdf-muted kpdf-drop-hint">' + KinanIcons.svg('upload', { size: 16 }) + esc(t('pdfStartDrop')) + '</p></div>' +
      '<h2>' + KinanIcons.svg('download', { size: 18 }) + esc(t('pdfStartRecent')) + '</h2><ul class="kpdf-recent">' + rows + '</ul>' +
      '<h2>' + KinanIcons.svg('link', { size: 18 }) + esc(t('pdfStartLink')) + '</h2><form class="kpdf-link" onsubmit="return false"><input dir="ltr" placeholder="' + esc(t('pdfStartLinkPlaceholder')) + '" aria-label="' + esc(t('pdfStartLinkPlaceholder')) + '"><button type="button" class="kpdf-btn">' + esc(t('pdfStartOpen')) + '</button></form>' +
      '<p class="kpdf-private kpdf-start-private">' + KinanIcons.svg('lock', { size: 14 }) + esc(t('pdfEditorPrivacy')) + '</p></div></main>';
    mount(html).className = 'kpdf-view is-start';
    tabAs(t('pdfEditorTitle'));
    address('kinan://pdf');
  }
  function hide() { const v = document.getElementById('kpdfView'); if (v) v.hidden = true; }

  /* ---------- Settings → الإضافات: one card styled like the existing add-on cards (settings-cards.css). */
  function settingsCard() {
    hide();
    const content = document.getElementById('kxSettingsContent');
    if (!content) return 'no settings';
    const tog = (key, on) => '<label class="kx-toggle"><span>' + esc(t(key)) + '</span><input type="checkbox" role="switch"' + (on ? ' checked' : '') + '></label>';
    const card = document.createElement('section');
    card.className = 'kx-group kx-card kpdf-settings-card';
    card.setAttribute('data-kx-addon', 'pdfEditor');
    card.innerHTML = '<h3><button type="button" class="kx-group-toggle" aria-expanded="true"><span class="kx-head-icon" data-tile="rose" aria-hidden="true">' + icon('pdf-editor') + '</span>' +
      '<span class="kx-head-text"><span class="kx-head-title">' + esc(t('pdfEditorTitle')) + '</span><small class="kx-head-sub">' + esc(t('pdfEditorDescription')) + '</small></span>' +
      '<span class="kx-card-chip on">' + esc(t('pdfEditorOn')) + '</span></button>' +
      '<span class="kx-card-switch"><span><label class="kx-toggle"><span class="kx-visually-hidden">' + esc(t('pdfEditorTitle')) + '</span><input type="checkbox" role="switch" checked></label></span></span>' +
      '<span class="kx-group-chevron" aria-hidden="true">' + KinanIcons.svg('chevron-down') + '</span></h3>' +
      '<div class="kx-internal-addon">' + tog('pdfEditorIcon', true) + tog('pdfEditorOfferOnViewer', true) + tog('pdfEditorDownloadsAction', true) + tog('pdfEditorOpenLinks', false) +
      '<button type="button" class="kx-adv-row kpdf-shortcut-link"><span>' + esc(t('pdfEditorShortcutRow')) + '</span><kbd dir="ltr">Ctrl+Shift+F</kbd>' + KinanIcons.svg('chevron-right', { size: 20 }).replace('class="ki ki-chevron-right"', 'class="ki ki-chevron-right ki-flip"') + '</button>' +
      '<p class="kpdf-settings-note">' + KinanIcons.svg('lock', { size: 16 }) + '<span>' + esc(t('pdfEditorPrivacy')) + '</span></p></div>';
    content.insertBefore(card, content.firstChild);
    document.querySelector('.kx-settings-main')?.scrollTo?.(0, 0);
    return 'ok';
  }
  /* ---------- Customize → شريط الأدوات: the new icon tile in the add-ons card zone, like the other tiles. */
  function customizeTile() {
    const tiles = [...document.querySelectorAll('#customizeModal .kx-icon-tile')];
    const pw = tiles.find(x => x.dataset.kxIcon === 'priceWatch') || tiles.at(-1);
    if (!pw) return 'no tiles';
    const tile = pw.cloneNode(false);
    tile.dataset.kxIcon = 'pdfEditor'; tile.dataset.name = t('pdfEditorTitle'); tile.setAttribute('aria-label', t('pdfEditorTitle'));
    tile.innerHTML = icon('pdf-editor'); tile.classList.add('kpdf-tile-new');
    pw.after(tile);
    const r = tile.getBoundingClientRect(), tip = document.createElement('div');
    tip.className = 'kpdf-tile-tip'; tip.textContent = t('pdfEditorTitle');
    tip.style.top = Math.round(r.bottom + 8) + 'px'; tip.style.left = Math.round(r.left + r.width / 2) + 'px';
    document.body.appendChild(tip);
    tile.focus({ focusVisible: true });
    return 'ok';
  }
  /* ---------- Settings → اختصارات لوحة المفاتيح: the new command row, recording state and the conflict message. */
  function shortcutRow() {
    const inputs = [...document.querySelectorAll('#kxSettingsContent input')];
    const anchor = inputs.find(i => i.value === 'Ctrl+Shift+S');
    const row = anchor && anchor.closest('.shortcut-row, .kx-shortcut-row, li, div');
    if (!row) return 'no row';
    const mk = (label, key, cls) => { const r = row.cloneNode(true); r.classList.add('kpdf-short', cls); const lab = r.querySelector('label, span, strong'); if (lab) lab.textContent = label; const inp = r.querySelector('input'); inp.value = key; inp.setAttribute('value', key); return r; };
    // The new command row, and what happens when the person presses a key another command holds: the key is refused
    // (shortcuts.js change() → shortcutConflict), the field shows what was pressed in the danger colour, and the
    // previous key stays.
    const nw = mk(t('pdfEditorTitle'), 'Ctrl+Shift+A', 'is-new');
    row.after(nw);
    const st = document.createElement('p'); st.className = 'kpdf-short-status'; st.setAttribute('role', 'status');
    st.innerHTML = KinanIcons.svg('alert', { size: 16 }) + '<span>' + esc(app('shortcutConflict')) + ' «' + esc(app('tabSearchTitle')) + '». ' + esc(t('shortcutKeptPrevious', { 'الاختصار': '', shortcut: '' })) + '<kbd dir="ltr">Ctrl+Shift+F</kbd></span>';
    nw.after(st);
    const inp = nw.querySelector('input'); inp.classList.add('kpdf-recording');
    let box = nw.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    (box || document.scrollingElement).scrollTop += nw.getBoundingClientRect().top - 470;
    return 'ok';
  }
  window.KPDF_MOCK = { editor, start, hide, settingsCard, customizeTile, shortcutRow, icon, NEW_ICONS };
})();
