# KINAN Browser (كنان) — ملف تعريف المشروع

وصف المنتج وقراراته الثابتة وفهرس ملفات التفاصيل فقط. **القواعد والنسخة والحالة وسجل العمل في `AGENTS.md` وحده.** التفاصيل في `docs/project/` وتُقرأ عند الحاجة فقط.

## التقنية
- **Electron 45 من castlabs** (`github:castlabs/electron-releases#v45.5.0+wvcus`، فيه Widevine للفيديو المحمي) — Node.js + Chromium 156، والبناء بـ **electron-builder** (NSIS + portable) لويندوز.
- مساعد أصلي بلغة **C#**: `windows/vpn-broker.cs`.
- لا إطار واجهة (لا React)؛ الواجهة HTML/CSS/JS عادي، بلا تحميل CSS/JS من الإنترنت.

## الهيكل (يُحدَّث آلياً — لا تعدّل ما بين العلامتين)
<!-- AUTO:START -->
- الإصدار الحالي: **0.9.171** — Electron 45.5.0
- حجم `electron/main.js`: 2043 سطراً

| المجلد | المحتوى | عدد الملفات |
|---|---|---|
| `.github/` | سير عمل GitHub Actions | 4 |
| `assets/` | الأيقونات والصور | 71 |
| `docs/` | التوثيق وملاحظات الإصدارات القديمة | 73 |
| `electron/` | العملية الرئيسية: `main.js` ووحدات الخدمات | 318 |
| `scripts/` | اختبارات QA وسكربتات البناء (`qa.js` هو الفحص الشامل) | 791 |
| `ui/` | واجهة المتصفح (HTML/CSS/JS) | 167 |
| `vendor/` | مكتبات خارجية | 226 |
| `web-preview/` | معاينة الواجهة في المتصفح | 2 |
| `windows/` | المثبّت (`installer.nsh`) والمساعدات بـ C# | 27 |
<!-- AUTO:END -->

## اللوح المكاني
- الملفات: `ui/canvas.js` و`ui/canvas.css` (الواجهة)، `electron/canvas-ipc.js` (القنوات)، `electron/canvas-store.js` (المتحقق والحفظ)، `electron/canvas-media.js` (صور القصاصات خارج الملف الشخصي في `canvas-media.json`)، والفحص `scripts/spatial-canvas-qa.js` (والحي `spatial-canvas-runtime.js` عبر `npm run check:canvas`).
- يدعم: فتح/إغلاق تبويبات اللوح وحفظه كجلسة، سحب تبويب إلى اللوح، بحث وطيران وترتيب وطيّ الإطارات، ملاحة مكانية بالمفاتيح وإعلانات قارئ الشاشة، تاريخ بلا نسخ للصور، صور كسولة، `rev` لكشف تعارض النوافذ.
- قناة جديدة تحتاج دائماً: `methods` في `preload.js` + سطر في `channel-policy.js` + `scripts/contracts/private-channels.json`.

## الأوامر
- تشغيل: `npm start`. الفحص الشامل: `npm run check`. فحوص Electron الحية: `npm run check:<الاسم>`؛ التفاصيل في `docs/project/commands.md`.

## الفهرس: اقرأ ملف موضوعك فقط، وبـ grep
| الملف | متى |
|---|---|
| `docs/project/commands.md` | تشغيل الفحوص والبناء |
| `docs/project/audit-fixes-handoff.md` | إعادة فحص دفعات التدقيق وتسليم البنود المتبقية |
| `docs/project/bt4-inventory.md` | B-T4 helper inventory and equivalence tests |
| `docs/project/main-process.md` | electron/: القنوات، المخزن، السياسات، دورة حياة الخدمات، التحديث، الالتقاط، الترجمة |
| `docs/project/ui.md` | ui/: السكربتات، الإعدادات والقوائم، الاتجاه، الأوامر، الملاحظات، مراقب الأسعار، الرئيسية |
| `docs/project/themes.md` | الألوان والمظهر والتخصيص وبطاقات الرئيسية |
| `docs/project/performance-and-tabs.md` | الأداء، شريط التبويبات الأفقي والعمودي، حفظ الفيديو، الحفظ على القرص |
| `docs/project/browser-features.md` | PDF، الروابط الخارجية، الأمان، الأخطاء، التنزيلات، الفيديو، النظرة السريعة، اللوح |
| `docs/project/site-styles.md` | مظهر الموقع: المنتقي، الخيارات، فحص CSS، التطبيق، التخزين، والتصدير |
| `docs/project/pdf-editor.md` | محرر كنان (محرر PDF والصور): الحفظ والمسودة، الحوارات، الصور، المسح الضوئي، الفحوص |
| `docs/project/floating-browser.md` | المتصفح العائم |
| `docs/project/clubs-card.md` | بطاقة أنديتي |
| `docs/project/repository.md` | المستودع، المثبّت، البناء، مفاتيح التحديث، الوثائق |
| `docs/project/self-hosted-runner.md` | مشغّل GitHub الذاتي على جهاز المالك: الإعداد والتشغيل والحالة |
| `docs/project/team-rules.md` | قواعد من جولة الفريق: الفحوص، الأمان، المظهر |

- التنزيل السريع: الخطأ العابر يبقي المؤقت، وبيان التقدم لا يُنشر قبل مزامنة المؤقت، والتحقق من مثبت الملف والحجم واجب قبل الاستكمال ونشر الملف النهائي (`electron/fast-download/`).
- التنزيل السريع الذي يفشل قبل أول بايت (لأي سبب عدا امتلاء القرص) يرجع إلى تنزيل Chromium نفسه في الصف نفسه، والصف الذي لم يصله شيء يقول «تعذّر بدء التنزيل» (فحص `scripts/download-fast-fallback-qa.js`).
- سرعة التنزيل وأمانه : لا فحص Defender إضافي قبل «اكتمل» ما دامت الحماية الفورية تعمل، ويُشغّل بالخلفية فقط إن كانت مطفأة أو مجهولة؛ علامة «من الإنترنت» (`Zone.Identifier`) على ويندوز. تقسيم ذكي يأخذ فيه الاتصال الفارغ نهاية أبطأ جزء، و8 اتصالات للموقع تنزل إلى 4 حين تطلب الصفحة من الموقع نفسه. الاستكمال بعد انقطاع النت (حتى 30 دقيقة)، والإيقاف، والإغلاق أو الانهيار (`If-Range` بوسم `ETag` قوي وإلا `Last-Modified`)، والبدء من الصفر بنظافة إن تغيّر الملف، والرابط المنتهي يبقي المنزَّل مع «إعادة المحاولة». التفاصيل في `docs/project/browser-features.md`.

## الميزات وملفاتها
الأسماء بلا `.js`، و`*` كل ملف يبدأ بما قبلها، و`/` في آخر الاسم مجلد كامل. عمود `electron/` داخل `electron/`، و`ui/` داخل `ui/`، والفحص ملفه في `scripts/`. الحالة في `AGENTS.md` وحده.
- `ui/kinan-experience.js` **مولَّد** من أجزاء `ui/settings/` (`settings/NN-*`): عدّل الجزء ثم `npm run build:settings`.
- `ui/features/` أجزاء نُقلت حرفياً من `app-*` و`app.js`، وتُحمَّل بعد ملفها الأصلي.
- سجل الإضافات الثمان (لكل إضافة ملفاتها ومفتاحها): `electron/internal-addons.js`.

| الميزة | `electron/` | `ui/` | الفحص |
|---|---|---|---|
| التبويبات والنوافذ ونومها | `tabs-controller window-controller window-tabs-ipc tab-* layout-manager view-layout` | `tab-* app-tab-preview design-tabs.css features/tab-search features/tab-context-menu` | `tab-qa` |
| الشريط العمودي ونظرته | `window-backing` | `app-toolbar features/vtabs-peek zen-sheet.css` | `vtabs-peek-smooth-runtime` |
| شريط العنوان والاقتراحات ومعلومات الموقع | `navigation link-routing` | `address-* suggest-core features/address-suggest features/site-info` | `address-bar-runtime` |
| الحسابات | `accounts* account-tabs-ipc vault/login-session-store` | `app-account-tabs` | `accounts-qa` |
| الإعدادات | `settings-ipc ui-preferences app-preferences-ipc` | `settings/*core* settings-cards.css design-settings.css kinan-switch` | `settings-runtime` |
| القائمة الرئيسية | — | `settings/24-main-menu` | `submenu-qa` |
| مانع الإعلانات | `adblock/` | `settings/19-adblock` | `adblock-service-qa` |
| الشبكة الخاصة | `vpn/` | `settings/18-vpn` | `vpn-ipc-qa` |
| الأسماء المشفّرة وتشخيص الشبكة | `dns-* network-diagnostics` | `settings/16-dns settings/11-dns-diagnostics` | `dns-privacy-qa` |
| الخزنة والتعبئة | `vault/` | `app-autofill settings/14-vault settings/21-vault-form` | `vault-qa` |
| الكعكات وبيانات التصفح | `cookie* browsing-data*` | `settings/15-cookies-accounts app-autofill` | `clear-data-qa` |
| السجل | `browsing-history history-*` | `features/history-ui` | `history-retention-qa` |
| التنزيلات | `download-* downloads-controller fast-download/ media-download` | `features/downloads-ui` | `download-qa` |
| ترجمة الصفحات | `page-translate translation/` | `app-translate-* settings/13-translation` | `translation-qa` |
| ترجمة الفيديو | `subtitles/` | `app-video-subtitles settings/02-addons` | `video-subtitles-qa` |
| تخطي مقاطع الفيديو | `video-skip* sponsorblock-service` | `features/video-skip-popover settings/20-addons-video` | `video-skip-qa` |
| مراقب الأسعار والكوبونات | `price-watch* price-compare/ coupon*` | `app-price-watch settings/02-addons` | `price-watch-qa` |
| الملاحظات والجلسات المحفوظة | `sticky-notes-ipc site-notes sessions-notes-ipc saved-sessions` | `sticky-notes* app-sticky-notes features/note-panel` | `sticky-notes-qa` |
| اللقطة والتسجيل | `capture/` | `capture-toast features/capture-popover` | `capture-runtime` |
| محرر كنان وإزالة الخلفية | `pdf/ editor-files legacy-bg-model-cleanup` | `pdf-editor/ editor* editor-props.css settings/02-addons` | `pdf-editor-runtime` |
| مشغّل الإضافات | `internal-addons` | `features/addons-launcher` | `addons-registry-qa` |
| الطباعة | `print-preview* pdf/pdf-viewer-print printers-win` | `settings/*core*` | `print-qa` |
| المتصفح العائم | `floating/` | `settings/09-sidebar` | `floating-browser-qa` |
| اللوح المكاني | `canvas-*` | `canvas*` | `spatial-canvas-qa` |
| الرئيسية وبطاقاتها | `home-* weather-service device-location zone-places league-*` | `app-widgets home-* widget-preferences prayer features/prayer-card league-card app-league* settings/08-home-cards` | `home-widgets-qa` |
| الخلفيات | `wallpaper-*` | `settings/06-wallpaper settings/25-wallpaper-folder home-appearance` | `wallpaper-folder-qa` |
| السمات والمظهر | `theme-ipc shell-look` | `theme-* settings/23-studio settings/04-studio-looks settings/*colours* settings/07-fonts design-v2.css experience-v2.css customize-studio.css` | `theme-pack-qa` |
| الوضع الداكن للمواقع | `site-dark*` | `site-dark*` | `site-dark-qa` |
| مظهر الموقع | `site-style*` | `site-styles*` | `site-styles-qa` |
| وضع القراءة والملخص | `reader-mode page-tools-ipc local-summarize summary-*` | `features/reader-panel` | `reader-mode-qa` |
| النظرة السريعة | `quick-peek` | `quick-peek*` | `quick-peek-qa` |
| الشريط الجانبي | `side-peek-view` | `side-peek* features/side-peek-ui settings/09-sidebar` | `sidebar-runtime` |
| هارك | `hark-*` | `hark-card*` | `hark-qa` |
| تطبيقات المواقع | `site-apps*` | `app-site-apps` | `site-apps-qa` |
| تخطيطات النوافذ | `snap-layouts*` | `app-snap-layouts snap-layouts.css` | `snap-layouts-qa` |
| لوحة الوسائط | `media-panel*` | `media-panel*` | `media-panel-qa` |
| الحافظة | `clipboard-ipc` | `features/clipboard-panel` | `clipboard-qa` |
| شريط الأوامر والاختصارات | `command-bar-ipc` | `command-* shortcuts app-commands` | `command-parser-qa` |
| المفضلة | `bookmark-*` | `bookmarks-explorer* features/bookmark-bar` | `bookmark-manager-qa` |
| الاستيراد والنسخ الاحتياطي | `browser-import chrome-import* backup*` | `settings/28-core-misc bookmarks-explorer` | `browser-import-qa` |
| البحث في الصفحة | `window-tabs-ipc` | `find-bar*` | `shortcuts-map-qa` |
| التلميحات | `hint-view` | `kinan-hint hint-view*` | `hints-runtime` |
| مشاركة الشاشة | `screen-share` | — | `calls-runtime` |
| الأمان والنوافذ المنبثقة | `security-pages network-error-page popup-policy page-gate site-permission-prompt` | `app-popup-blocked` | `security-pages-qa` |
| سلوك الصفحات والتحميل المسبق | `page-behavior link-prefetch` | `settings/*core*` | `page-behavior-qa` |
| التحديث | `update-* upgrade-snapshot` | `app-boot settings/17-core-system update-dialog.css` | `update-service-qa` |
| التشغيل الأول | `default-browser` | `first-run*` | `first-run-qa` |
| الأيقونات | `app-icons site-icons` | `kinan-icons*` | `icons-qa` |
| النصوص واللغتان | — | `i18n text-utils` | `i18n-duplicates-qa` |

## قرارات ثابتة
- الاسم: «كنان | KINAN» و"Browser" تحته؛ الشعار الأسود «المصقول».
- الدخول بالملف الشخصي (عمل / شخصي / ضيف) بدون كلمات مرور.
- للاستخدام الشخصي، بدون توقيع كود، والكود خاص.
- التحديث عبر تغذية HTTPS موقّعة بمفتاح Ed25519 منفصل (ليس توقيع كود)؛ لا يُقبل بيان بلا توقيع صالح، وSHA-256 يتحقق من المثبّت. الوضع الآمن لا يكتب في الملف الشخصي.
- المثبّت: تصميم 1.1 المعتمد في واجهة GDI+ الأصلية بلا HTML — هيدر 150px بخط تقدم، صفحة تحضير، تقدم حقيقي بحلقة 126px، اكتمال بخاتم 96px؛ النصوص في `setup-text.h` والفحص `scripts/installer-page-runtime-qa.js`.
- الكود المنقول بين الملفات يبقى حرفياً؛ ملفات CRLF تبقى CRLF بلا BOM.
- الحافظة في Electron 45 (castlabs) بلا `writeImage`: الصورة تُكتب من العملية الرئيسية بـ `clipboard.write([new ClipboardItem({'image/png': Blob})])`؛ لا تنسخ من الواجهة.
- اللقطة: `captureAfter` (نسخ/حفظ/كلاهما، افتراضياً `both`)، وصيغ PNG/JPG/WebP/PDF، والحافظة دائماً PNG بلا فقدان؛ النافذة الخاصة تنسخ ولا تكتب على القرص. `nativeImage` هنا بلا `toWebP` فالترميز في `electron/capture/webp-encode.js`. المنطقة كأداة قص ويندوز (الإفلات يلتقط، وتُقص من الإطار المجمد)، وسطح واحد بعد اللقطة (`ui/capture-toast.js`)، وفحوصها لا تلمس الحافظة الحقيقية (`scripts/capture-quiet-env.js`). التفاصيل في `docs/project/browser-features.md`؛ أي طبقة جديدة فوق الصفحة تُسجَّل في `hasOpenOverlay` وإلا رُسمت خلفها.
- الوضع الداكن للمواقع: Dark Reader مضمَّنة في `vendor/darkreader/` (MIT، 4.9.135)؛ لا تُغمَّق صفحة داكنة أصلاً، والقرار في `electron/site-dark-plan.js` بلا Electron.
- مظهر الموقع: قاعدة لكل مضيف في الملف الشخصي العادي فقط، CSS مفحوص قبل `insertCSS` بالأصل الافتراضي (Electron لا يزيل ورقة أصل المستخدم)، ولا شيء منها في النوافذ الخاصة أو صفحات KINAN.
- الطباعة: «طباعة» وCtrl+P وقائمة الصفحة و`window.print` تمر كلها بـ`electron/print-preview.js` (`printToPDF` ثم عارض PDF في نافذة كنان)؛ لا `webContents.print` بلا معاينة، فوندوز يقول «لا يدعم هذا التطبيق معاينة الطباعة». طباعة الصفحة نفسها (`window.print` من زر الموقع) يحوّلها `electron/page-preload.js` إلى قناة `kinan:page-print-request` في `electron/main.js` إلى المعاينة نفسها، فلا تُفتح نافذة وندوز الثانية؛ وللصفحة الواحدة معاينة واحدة (تُستبدل لا تُكوَّم). صفحة بلا تبويب في كنان (نظرة سريعة، بطاقة) تُبلَّغ `kinan:print-native` فتبقى على حوار وندوز. جُرِّبت إضافة شريط «طابعة/نسخ» داخل المعاينة ثم أُعيد (المالك يفضّل عارض PDF الأصلي)، فلا تُعاد بلا طلب. زر الطباعة داخل عارض PDF في كروميوم لا يمر بـ`window.print`؛ يلتقطه `electron/pdf/pdf-viewer-print.js` في تبويبات كنان فقط إلى المعاينة نفسها (والـPDF المضمّن من نسخة مؤقتة)، ومربع ويندوز في الإعدادات يبقيه أصلياً.
- حاجب النوافذ: من iframe من أصل آخر يُسمح بنقرة عنصر حقيقي (`click.kind==='control'`) أن تفتح موقعاً ثالثاً (بوابة دفع/3DS)؛ نقرة الغلاف (`clickable`/`plain`) تبقى مرفوضة.
- `electron/main.js` يُنفَّذ من أوله لآخره: أي خدمة تُبنى في أوله ولا تقرأ `store`/`nativeText`/`profileReady` إلا بعد تعريفها (السطر ~297 وما بعده)؛ قراءتها قبل التعريف تُسقط main في النسخة المبنية بلا نافذة (`Cannot access … before initialization`)، ولا يكشفه `npm run check` لأنه لا يشغّل main — شغّل التطبيق أو الملف المحمول المبني قبل تسليم أي EXE.
- إطار الصفحة: الموقع ملاصق لحواف النافذة (لا فجوة أسفل ولا على الجانب الخارجي)، زواياه العليا فقط مستديرة (`setBorderRadius` واحد للزوايا الأربع، فيمتد الموقع تحت حافة النافذة السفلى بقدر نصف القطر لتبقى زاويتاه السفليتان مربعتين)، والقشرة ترسم لون الأشرطة حوله (`.kx-page-frame` من `kinan:page-frame`) فلا يظهر بياض النافذة؛ الألواح الجانبية بلا تظليل.
- تحديد أزرار الأيقونات وأزرار النافذة (ومنها شريط المتصفح العائم ولوحاته) مربع مستدير الزوايا `calc(9px*var(--r-k,1))`، لا دائرة؛ وتلميحات الأشرطة العلوية تفتح تحت زرها (`ui/kinan-hint.js`). مجموعة التبويبات في الشريط الأفقي بلاطة بحجم التبويب تحمل أيقونات تبويباتها (`groupFolderFaces`).
- «الشريط الجانبي» في كل الصفحات: «دائماً» يحجز 48px بجانب أي صفحة، «عند المرور» لا يحجز ويُكشف من حافة الصفحة (`kinan:sidebar-edge`).

- محرر كنان، محرر PDF والصور (`ui/pdf-editor/`): الكتابة كلها على الجهاز (pdf-lib وfontkit وbidi-js من `vendor/pdf/`، الخط من خطوط الجهاز). «حفظ» و«حفظ باسم» و«تنزيل نسخة» تُبقي الملف قابلاً للتعديل: كل عنصر يُرسم في XObject خاص (`/KI_<id>` داخل `/KinanItems` BDC) فيراه أي قارئ، وقائمة العناصر JSON في مفتاح خاص في الكتالوج (`/KinanEditor`، `/Type /KinanEditorData`). عند الفتح في كنان `restore()` في `pdf-compose.js` يتحقق من تطابق المعرّفات ثم يزيل الرسم ويعيد العناصر قابلة للتحريك؛ أي عدم تطابق (عُدِّل الملف في برنامج آخر) يفتح الملف كما هو والعناصر ثابتة في الصفحة بلا فقد. «نسخة مسطّحة» لا تحفظ البيانات. الفحوص: `node scripts/pdf-editor-text-qa.js` (داخل `npm run check`)، و`npm run check:pdf-editor` و`npm run check:pdf-editor-features` (Electron حقيقي، `KPDF_LANG=en` للإنجليزية).
