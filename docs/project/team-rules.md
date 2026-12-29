## قواعد من جولة الفريق (2026-11-26)
- `npm run check` يشمل `syntax-qa.js` (كل js/mjs) و`min-text-size-qa.js` (لا نص تحت 11px؛ الشارة المستثناة تُضاف إلى `KEEP` بعد مراجعتها) و`filter-trust-qa.js` و`engine-audit-qa.js`.
- `.gitattributes` يعلن الثنائيات فقط؛ لا قاعدة `text`/`eol` (تعيد تطبيع ملفات CRLF).
- استثناء الشهادة: `securityGate.certificateError({session,url,error,fingerprint,isMainFrame})` من حدث Electron؛ مربوط بالجلسة والمضيف والبصمة ونوع الخطأ.
- قوائم الحجب: `sanitizeList` في `adblock-engine.js` يُسقط CSS الذي تأتي به القائمة وسكربتات الثقة من غير قوائم uBO. تُراجع كل 6 ساعات.
- قنوات النوافذ تجيب الإطار الأعلى فقط (`fromTopFrame` في `channel-policy.js`).
- زر إغلاق التبويب: منطقة نقر 24×24 بطبقة `::after` (آخر `zen-sheet.css`)، تتمدد خارج البلاطة في الشارات الركنية، ومكبّر الصوت فوقها.
- النسيج الواحد (ي4): `washColors` ترسم النقاط المختارة نفسها من الأعلى بمزج `ramp`/`blend` (شفافية كل وقفة تحفظ حبر الأيقونات ≥5.2:1) وتُكتب في `--wash-stops`؛ قاعدة `--wash` واحدة في `zen-sheet.css`، مستقلة عن مفتاح «تدرج الأزرار»، ولا تدرج في التباين العالي والنافذة الخاصة. الأشرطة والقائمة العمودية واللوح والإعدادات والمفضلة ترسم الطبقات نفسها `fixed`، وألواح الصفحتين شبه شفافة (`--ds-nav`/`--ds-fill`)؛ خلفية الرئيسية ومواقع الويب لا تتغير. قياس الحدود والنصوص بالبكسلات في `scripts/theme-matrix-fabric.js` (ضمن `check:theme:matrix`، و`KINAN_MATRIX_FABRIC` يقصر الألوان).
- المفضلة: قائمة المجلدات بوصفة تنقل الإعدادات (`placeFlow` و`design-settings.css`)، والأيقونات هي الافتراضية، والعرض المختار في `kinan-bookmark-view-v1`.
- زر تخصيص الرئيسية يفتح قائمة التخصيص (`openCustomize('list')`).
- `scripts/engine-audit.js` يفحص Electron/Chromium المشحون ضمن `check:deps`.

- فحص يقرأ البكسلات أو يرسل إدخالاً حقيقياً: يعطّل كشف التغطية (`CalculateNativeWinOcclusion`)، ويخرج من التكبير (`unmaximize`) قبل `setBounds`. و`shell-input` و`tabs-behaviour` يحرّكان مؤشر النظام.
- `check:translate:package` يشغّل `electron-builder --dir` (تطبيق غير محزّم في `%TEMP%` وتوقيع EVS بالحساب): لا يُشغَّل حين يُمنع البناء.
- التبويب الحالي المكبَّر لا يُقص: شارة إغلاقه في الشريط عند -2px، وحاوية القائمة العمودية أوسع 3px من كل جانب (`zen-sheet.css`).
