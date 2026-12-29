/* PDF editor mock: proposed i18n keys (Arabic + English). Mock only: NOT loaded by the app.
 * When the feature is built these move into ui/i18n.js, each key once, in both languages.
 * Rules kept: no Latin letters in the Arabic text (the file type is written «بي دي إف»), Arabic placeholders
 * ({العدد}, {الرقم}) like the existing strings, and existing keys are reused where they already say the same thing:
 * kxExtensions, kxFind, kxPrint, screenshotEditUndo, screenshotEditRedo, zoomBubbleOut, zoomBubbleIn,
 * shortcutTitle, shortcutConflict, shortcutReserved, kxStudioToolbar. */
(function (root) {
  'use strict';
  const S = {
    pdfEditorTitle: ['محرّر بي دي إف', 'PDF editor'],
    pdfEditorDescription: ['املأ النماذج واكتب وضع علامات ورتّب الصفحات، على جهازك', 'Fill forms, type, add marks and arrange pages, on your device'],
    pdfEditorIcon: ['إظهار أيقونة المحرّر في الشريط', 'Show the editor icon in the toolbar'],
    pdfEditorOpenLinks: ['فتح ملفات بي دي إف في المحرّر بدل العارض', 'Open PDF files in the editor instead of the viewer'],
    pdfEditorOfferOnViewer: ['إظهار زر «افتح في المحرّر» فوق عارض الملفات', 'Show “Open in editor” over the PDF viewer'],
    pdfEditorDownloadsAction: ['زر «تحرير» لملفات بي دي إف في التنزيلات', '“Edit” button for PDF files in downloads'],
    pdfEditorShortcutRow: ['اختصار فتح المحرّر', 'Shortcut to open the editor'],
    pdfEditorPrivacy: ['يُحرَّر الملف على جهازك ولا يُرفع إلى أي مكان.', 'The file is edited on your device and is never uploaded.'],
    shortcutKeptPrevious: ['بقي الاختصار السابق: {الاختصار}', 'The previous shortcut stays: {shortcut}'],
    pdfEditorOn: ['يعمل', 'On'],

    pdfToolSelect: ['تحديد', 'Select'],
    pdfToolHand: ['تحريك الصفحة', 'Pan'],
    pdfToolText: ['كتابة نص في أي مكان', 'Type text anywhere'],
    pdfToolCheck: ['علامة صح', 'Check mark'],
    pdfToolCross: ['علامة خطأ', 'Cross mark'],
    pdfToolDot: ['نقطة', 'Dot'],
    pdfToolHighlight: ['تظليل', 'Highlight'],
    pdfToolSign: ['رسم وتوقيع', 'Draw and sign'],
    pdfToolWhiteout: ['تغطية بالأبيض', 'Whiteout'],
    pdfSave: ['حفظ', 'Save'],
    pdfSaveMore: ['خيارات الحفظ', 'Save options'],
    pdfSaveAs: ['حفظ باسم…', 'Save as…'],
    pdfSaveFlat: ['حفظ نسخة مسطّحة', 'Save a flattened copy'],
    pdfDownloadCopy: ['تنزيل نسخة', 'Download a copy'],

    pdfPanelPages: ['الصفحات', 'Pages'],
    pdfPanelText: ['النص', 'Text'],
    pdfPanelFields: ['الحقول', 'Fields'],
    pdfPageRotate: ['تدوير', 'Rotate'],
    pdfPageDelete: ['حذف', 'Delete'],
    pdfPageDeleteTip: ['حذف الصفحات المحددة', 'Delete the selected pages'],
    pdfPageInsertBlank: ['إدراج صفحة فارغة', 'Insert a blank page'],
    pdfPageExtract: ['استخراج المحدد كملف جديد', 'Extract the selection as a new file'],
    pdfPagesSelected: ['المحدد: {العدد} من {الكل}', 'Selected: {n} of {total}'],
    pdfPagesHint: ['اسحب صفحة لتغيير ترتيبها', 'Drag a page to reorder it'],
    pdfTextCopy: ['نسخ النص', 'Copy text'],
    pdfTextExport: ['حفظ كملف نصي', 'Save as a text file'],
    pdfTextThisPage: ['هذه الصفحة', 'This page'],
    pdfTextAllPages: ['كل الصفحات', 'All pages'],
    pdfTextPageMark: ['صفحة {الرقم}', 'Page {n}'],
    pdfTextScanned: ['الصفحة 4 صورة ممسوحة بلا نص؛ قراءة الصور لاحقاً.', 'Page 4 is a scanned image with no text; reading images comes later.'],
    pdfFieldsDone: ['{المكتمل} من {العدد} مكتملة', '{done} of {n} complete'],
    pdfFieldEmpty: ['فارغ', 'Empty'],
    pdfFieldRequired: ['مطلوب', 'Required'],
    pdfFieldNextEmpty: ['الانتقال إلى أول حقل فارغ', 'Go to the first empty field'],
    pdfFieldsNoneFlat: ['حقول هذه الصفحة مرسومة لا قابلة للتعبئة: اكتب فوقها بأداة النص.', 'This page has drawn, not fillable, fields: type over them with the text tool.'],

    pdfFmtSize: ['حجم الخط', 'Font size'],
    pdfFmtColor: ['لون النص', 'Text colour'],
    pdfFmtBold: ['عريض', 'Bold'],
    pdfFmtAlignRight: ['محاذاة لليمين', 'Align right'],
    pdfFmtAlignCenter: ['توسيط', 'Centre'],
    pdfFmtAlignLeft: ['محاذاة لليسار', 'Align left'],
    pdfFmtDelete: ['حذف النص', 'Delete text'],
    pdfColorInk: ['حبر', 'Ink'],
    pdfColorAccent: ['لون السمة', 'Theme colour'],
    pdfColorRed: ['أحمر', 'Red'],
    pdfColorGreen: ['أخضر', 'Green'],

    pdfPageOf: ['الصفحة {الرقم} من {العدد}', 'Page {n} of {total}'],
    pdfUnsaved: ['تغييرات غير محفوظة', 'Unsaved changes'],
    pdfZoomLevel: ['مستوى التكبير', 'Zoom level'],

    pdfStartTitle: ['افتح ملف بي دي إف', 'Open a PDF file'],
    pdfStartHint: ['املأ النماذج، واكتب في أي مكان، وضع علامات، ورتّب الصفحات.', 'Fill forms, type anywhere, add marks and arrange pages.'],
    pdfStartFromDevice: ['اختر ملفاً من جهازك', 'Choose a file from your device'],
    pdfStartDrop: ['أو اسحب الملف وأفلته هنا', 'or drag the file and drop it here'],
    pdfStartRecent: ['ملفات بي دي إف في التنزيلات', 'PDF files in downloads'],
    pdfStartLink: ['أو افتح ملفاً من رابط', 'or open a file from a link'],
    pdfStartLinkPlaceholder: ['الصق رابط الملف', 'Paste the file link'],
    pdfStartOpen: ['افتح', 'Open'],
    pdfEdit: ['تحرير', 'Edit'],
    pdfOpenInEditor: ['افتح في المحرّر', 'Open in editor']
  };
  root.KPDF_STRINGS = S;
  if (typeof module === 'object' && module.exports) module.exports = S;
})(typeof window === 'object' ? window : globalThis);
