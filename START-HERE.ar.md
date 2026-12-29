# حزمة بناء كنان 0.9.171

المصدر 0.9.171 في الفرع `main` في KINAN-3. انظر [ملاحظات الإصدار](docs/RELEASE_NOTES-v0.9.171.ar.md). يعمل على Electron 45.5.0 من castlabs (فيه Widevine للفيديو المحمي).

1. استخدم Windows x64، وNode.js 24 مع npm، وVisual Studio Build Tools مع Desktop development with C++ وأدوات MSVC x86/x64 وWindows SDK، ومترجم .NET Framework وMicrosoft Defender.
2. فك ZIP بالكامل في مجلد مستقل قصير المسار. افتح المجلد الذي يحتوي package.json وBUILD.bat.
3. شغّل **BUILD.bat** وانتظر ظهور SUCCESS. يلزم اتصال الإنترنت لتنزيل المكونات ومكوّن الترجمة على الجهاز (نحو 54MB).
4. بعد نجاح البناء ستجد المثبّت والمحمول باسم الإصدار **0.9.171** في dist، والبصمات في dist/SHA256SUMS.txt، وجرد الاعتماديات في docs/sbom.cdx.json.

[التعليمات الكاملة والمتطلبات وحلول توقف البناء](docs/BUILD_LOCAL_WINDOWS_AR.md).

المصدر: `kinanbrowser/KINAN-3`. لا تحتاج Git عند استخدام ZIP. لا تشمل الحزمة بيانات المستخدم أو node_modules أو EXE مبنياً.

لا تغيّر رقم الإصدار أو الاعتماديات قبل بناء هذه الحزمة. ما زال اختبار نتفليكس بعد توقيع EVS، ونفق VPN الحقيقي، والشفافية وDPI، وJump List، وWindows 10 خطوات على جهاز ويندوز لم تُنفَّذ بعد.
