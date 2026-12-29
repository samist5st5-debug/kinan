# بناء كنان 0.9.171 على Windows

هذه تعليمات المصدر الحالي على `main` في `kinanbrowser/KINAN-3`؛ رقم التطبيق داخل package.json هو **0.9.171**.

## المتطلبات الفعلية

- Windows 10/11 بنواة x64؛ قبول التشغيل النهائي للنسخة الحالية ما زال يحتاج Windows فعلياً.
- **Node.js 24 مع npm**. لا تثبّت Electron عالمياً؛ يُثبّت الإصدار المحدد في lockfile محلياً.
- **Visual Studio Build Tools** مع workload **Desktop development with C++**، وأدوات MSVC x86/x64 وWindows SDK. `scripts/build-installer-ui.js` يبحث بواسطة vswhere عن `vcvars32.bat` لبناء مكتبة واجهة NSIS ذات 32 بت، حتى عندما يكون المتصفح x64.
- مترجم **.NET Framework C#** عند `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`، لبناء مساعد محاذاة النوافذ ووسيط VPN. السكربت يفحص توفره؛ لا يفترض أن تثبيت .NET SDK وحده يوفر هذا المسار.
- **Microsoft Defender** وأداة `MpCmdRun.exe` لفحص الناتج عبر السكربت الحالي.
- اتصال إنترنت لتنزيل الاعتماديات وElectron/NSIS ومكونات VPN المثبتة بالبصمات. مساحة SSD كافية للمصدر وnode_modules والكاش وملفات البناء؛ وفّر عدة جيجابايت.

## البناء من الحزمة

1. فك ZIP كاملاً إلى مسار قصير مثل `C:\KINAN\KINAN-Browser-v0.9.171`. لا تشغّل الملفات من داخل ZIP.
2. افتح `package.json` وتأكد أن version هي `0.9.171`. ثم شغّل **`BUILD.bat`** بالنقر المزدوج. إنه يستدعي `BUILD_EXE.cmd` الموجود بجانبه.
3. يمر السكربت بخمس خطوات: فحص Node/npm، `npm.cmd ci --no-audit --no-fund`، الفحص الشامل، بناء المثبّت والمحمول، ثم فحص Defender والبصمات.
4. الخطوة الأولى تفحص كل الأدوات قبل البناء الطويل: Node.js 22 أو أحدث، وGit، ومترجم C#، وأدوات C++ من Visual Studio، وPython مع castlabs-evs وصلاحية دخول EVS. الأداة الناقصة يعرض تثبيتها عبر winget بعد سؤالك، ودخول EVS المنتهي يُجدَّد في النافذة نفسها، وتُزال علامة «من الإنترنت» عن ملفات ZIP. لا تغلق النافذة حتى تظهر SUCCESS. يفتح السكربت مجلد `dist` بعد نجاح التحقق.

تحتاج Git مثبتاً ولو بنيت من ZIP، لأن npm ينزّل Electron الخاص بكنان (castlabs) من GitHub. لا تحتاج حساب GitHub أو مفتاح SSH: السكربت يجعل Git يجلبه عبر HTTPS في نافذته فقط دون تغيير إعداداتك. الحزمة لا تتضمن node_modules أو ملفات المستخدم أو EXE مبنياً سلفاً.

## البناء من المستودع

استخدم حساب GitHub المخوّل للمستودع إذا تطلب المصادقة:

```bat
git clone --branch main --single-branch https://github.com/kinanbrowser/KINAN-3.git
cd KINAN-3
BUILD.bat
```

إذا كنت تستعمل نسخة عمل فيها تعديلات محلية، احتفظ بها أولاً واستخدم مجلداً مستقلاً للحزمة؛ لا تستبدل ملفاتك عشوائياً.

## ما الذي يُنفّذ؟

`npm.cmd run dist` يشغّل `predist` بالتسلسل: التحقق من ملفات الإعدادات المولّدة وسجل الإضافات، تنظيف `dist`، توليد الأيقونة، بناء مساعد محاذاة النوافذ، تجهيز مكونات VPN والترجمة والتلخيص، وبناء مكتبة واجهة المثبّت. ثم يعمل electron-builder بالأهداف `--win nsis portable --publish never`، وبعده `postdist` (تنظيف، SBOM، وتدقيق اعتماديات وقت التشغيل).

الناتج المتوقع بعد التنظيف:

| الملف | الاستخدام |
|---|---|
| `dist\KINAN-Browser-Setup-v0.9.171-x64.exe` | المثبّت |
| `dist\KINAN-Browser-Portable-v0.9.171-x64.exe` | النسخة المحمولة |
| `dist\sbom.cdx.json` | قائمة مكونات وقت التشغيل (CycloneDX) |
| `dist\SHA256SUMS.txt` | بصمتا الملفين بعد نجاح تحقق BUILD_EXE.cmd |

`win-unpacked` وملفات البناء المؤقتة تُزال بواسطة postdist؛ لا تنتظر ملف EXE ثالثاً بالاسم العام. السكربت يفرغ `dist` قبل البناء؛ انقل أي مخرجات تريد الاحتفاظ بها إلى مكان آخر قبل إعادة البناء.

الأمر المختصر المعتمد هو BUILD.bat لأنه يشمل فحص الناتجين. للمطور، الخطوات المكافئة هي:

```powershell
npm.cmd ci --no-audit --no-fund
npm.cmd run check
npm.cmd run check:deps
npm.cmd run dist
node scripts/verify-windows-build.js
```

نفّذها بالتسلسل وتوقف عند فشل أي خطوة. استخدم `npm.cmd` في PowerShell دون تغيير سياسة التنفيذ. سكربت VPN يستعمل أمر Windows PowerShell ثابتاً للتحقق من توقيع مكون WireGuard، دون تغيير سياسة التنفيذ. لا تُحدّث الاعتماديات أو lockfile أثناء بناء هذه النسخة، ولا ترفع رقمها مرة أخرى قبل هذا البناء.

يتحقق البناء من fuses في `dist/win-unpacked` قبل تنظيفه: RunAsNode و`NODE_OPTIONS` و`--inspect` معطلة، وتشفير الكوكيز وASAR Integrity و`OnlyLoadAppFromAsar` مفعلة، و`app.asar` يضم `assets/update-public-key.pem`. لنشر تحديث موقّع استخدم `node scripts/update-manifest.js` ثم ارفع `latest.json` و`latest.json.sig` والمثبّت؛ التفاصيل في [UPDATES-AND-DIAGNOSTICS.ar.md](UPDATES-AND-DIAGNOSTICS.ar.md).

## التجربة والتحقق على Windows

- `PREVIEW.cmd` للتشغيل دون تغليف، بعد توفر الاعتماديات.
- `VERIFY_UI.cmd` لفحوص الواجهة الموجودة بملفات تعريف مؤقتة.
- فحوص 0.9.58 الإضافية:
  - `node scripts/update-manifest-qa.js` و`node scripts/update-service-qa.js` و`node scripts/diagnostics-qa.js`.
  - `node_modules\.bin\electron.cmd scripts\accessibility-runtime.js` و`node_modules\.bin\electron.cmd scripts\soak-runtime.js` (يُضبط التحمّل بـ`KINAN_SOAK_SECONDS` و`KINAN_SOAK_TABS`).
  - الوضع الآمن: `"KINAN Browser.exe" --kinan-safe-mode`، ويجب ألا يكتب الملف الشخصي وأن تظهر اللافتة وتتعطل أزرار التحديث.
- جُرّب في 0.9.58 تثبيت المثبّت الحقيقي على مسار معزول، والترقية من 0.9.56، وتشغيل الوضع الآمن عبر CDP، ثم الإزالة. لا يعادل ذلك اختبار خادم تحديث HTTPS حي.
- الاختبارات الإضافية للعائم، بعد `npm.cmd ci`:

```bat
node_modules\.bin\electron.cmd scripts\floating-browser-runtime.js
node_modules\.bin\electron.cmd scripts\floating-navigation-runtime.js
node_modules\.bin\electron.cmd scripts\floating-tools-runtime.js
node_modules\.bin\electron.cmd scripts\floating-launch-runtime.js
node_modules\.bin\electron.cmd scripts\floating-reliability-runtime.js
```

اختبار التنقل ينقر أزرار الشريط فعلياً، ويستخدم صفحات محلية لاختبار المحركات الستة والرئيسية والرجوع والتقدم والتحديث والطي وF11/Esc وملء شاشة HTML وفشل التحميل وإعادة المحاولة والتنزيل. على Windows يتحقق أيضاً من isFullScreen الفعلي؛ هندسة ملء الشاشة الأصلية لم تثبت في بيئة Linux headless. جرّب يدوياً موقعاً حقيقياً لكل محرك مختار، وزر الرئيسية، وملء الشاشة على شاشتك.

`npm.cmd run check:floating` يشغل اختبار الموثوقية مباشرة؛ VERIFY_UI.cmd يشمل اختبارات العائم الخمسة. اختبار الموثوقية يستخدم مواقع محلية: صورة معلقة، تحويل iframe وتعطل renderer، scriptlets واستثناءات المانع، Ctrl+L وEscape، opener وPOST، سجل/تنزيلات عائمة وقنواتها، وتنزيل جارٍ مع إغلاق الرئيسي وإعادة فتحه. اختبار نقل تركيز سطح المكتب/النقر خارج النافذة يُتخطّى في headless فقط، مع اختبار سياسة blur مباشرة؛ على Windows يبقى النقل الحقيقي مطلوباً.

اختبار الأدوات يحاكي نقل VPN ولا يختبر نفقاً حقيقياً. اختبر يدوياً Jump List من أيقونة كنان، الرئيسي والعائم معاً، × مقابل الطي، التنزيلات بعد إغلاق الرئيسي، المفضلة، الشفافية فوق خلفيات متعددة، وDPI/الشاشات. راجع [WINDOWS-ACCEPTANCE.ar.md](WINDOWS-ACCEPTANCE.ar.md).

## إذا توقف البناء

| الرسالة أو الخطوة | الإجراء |
|---|---|
| node.exe أو npm.cmd غير موجود | ثبّت Node.js 24 ثم افتح نافذة أوامر جديدة |
| C++ Build Tools / vcvars32.bat | ثبّت workload وأدوات x86/x64 وWindows SDK المذكورة أعلاه |
| Windows .NET Framework C# compiler unavailable | تحقق من مكون .NET Framework ومسار csc.exe المحدد |
| فشل تنزيل أو checksum لمكون VPN | تحقق من الاتصال وأعد البناء؛ لا تتجاوز فحص البصمة أو التوقيع |
| فشل QA | توقف واحتفظ بنص الخطأ، لا تتجاوز الفحص |
| Permission denied (publickey) أثناء npm ci | شغّل BUILD.bat الحالي، فهو يجلب Electron عبر HTTPS؛ لا تحتاج مفتاح SSH |
| EVS login failed / castlabs_evs.account reauth | سجّل الدخول بحساب castlabs EVS في النافذة؛ ليس لديك حساب: `py -3 -m castlabs_evs.account signup` |
| Defender غير متاح أو UNVERIFIED | قد توجد EXE في dist لكن تحقق السكربت لم ينجح؛ عالج سبب الفشل وأعد التحقق |

لا يتطلب هذا المسار GitHub Actions، ولا ينشر EXE تلقائياً. نُفّذت اختبارات 0.9.58 المذكورة أعلاه (البناء، التثبيت، الترقية من 0.9.56، الوضع الآمن، والإزالة) على Windows 26200؛ ما زال خادم التحديث الحي ونفق VPN الحقيقي والشفافية وDPI/Jump List وWindows 10 بحاجة إلى تحقق مستقل. الملفات غير موقّعة رقمياً، لذا تحذير SmartScreen متوقع.
