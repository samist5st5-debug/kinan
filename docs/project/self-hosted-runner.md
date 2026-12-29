# مشغّل GitHub الذاتي على جهاز المالك (`kinan-pc`)

الوثيقة الحيّة لإعداد المشغّل وتشغيل سير العمل؛ حدّثها هنا عند أي تغيير. حالة تشغيله في `AGENTS.md`.

## لماذا
GitHub يرفض كل مهمة على أجهزته بسبب الفوترة ("recent account payments have failed or your spending limit needs to be increased"، صفر خطوات). المشغّلات الذاتية لا تُحسب في الفوترة فلا تُحجب، فمهام ويندوز تعمل على جهاز المالك.

## ما في سير العمل
- `.github/workflows/source-validation.yml` (`validate` و`defender-source-audit`) و`windows-build.yml` (`build`) و`release.yml` (`release`): `runs-on: [self-hosted, Windows, X64, kinan-pc]` بدل `windows-latest`.
- كل سير العمل يدوي فقط (`workflow_dispatch`)، بالخطوات نفسها والإجراءات المثبّتة نفسها، وNode 24 عبر `setup-node`. `electron-smoke` و`update-project-md` باقيان على `ubuntu-latest` (لينكس، محجوبان بالفوترة حتى تُحل).
- `scripts/local-gate-qa.js` (ضمن `qa.js`) يفحص مشغّل كل مهمة وأن لا مهمة تنتظر `windows-latest`. لا تُرجع مهمة إلى `windows-latest` ولا تضف مُشغِّلاً تلقائياً بلا موافقة المالك.

## إعداد المالك (مرة واحدة على جهاز ويندوز)
1. يُفضّل مستخدم ويندوز عادي مستقل (بلا صلاحيات مدير) للمشغّل: المهمة تعمل بصلاحيات هذا المستخدم.
2. التثبيت: Git for Windows (يوفّر `bash`)، وPowerShell 7 (`pwsh`)، وGitHub CLI (`gh`، يستخدمه الإصدار). Node وPython تنزّلهما المهام بنفسها.
3. GitHub ← kinanbrowser/KINAN-3 ← Settings ← Actions ← Runners ← New self-hosted runner ← Windows, x64. نفّذ الأوامر المعروضة في `C:\actions-runner`؛ وعند `config.cmd` أضف `--labels kinan-pc` (أو اكتب `kinan-pc` عند سؤال الوسوم الإضافية).
4. شغّله بـ `run.cmd` والمستخدم مسجّل الدخول إلى سطح المكتب (فحوص الواجهة تفتح نوافذ حقيقية؛ خدمة ويندوز بلا سطح مكتب). إغلاق النافذة يوقفه.
5. للإصدار فقط: Settings ← Environments ← `production` يحفظ `KINAN_UPDATE_SIGNING_KEY` و`KINAN_RELEASE_TOKEN` و`EVS_ACCOUNT_NAME` و`EVS_PASSWD`. تبقى في GitHub ولا تصل الجهاز إلا أثناء مهمة الإصدار، وأول خطوة توقف الإصدار إن نقص أحدها.

## التشغيل
- الفحوص: Actions ← Source & Local Build Validation أو Windows Build ← Run workflow (أو `workflow_dispatch` عبر الواجهة البرمجية).
- الإصدار (للمالكة وحدها، لا يشغّله وكيل): وسم `vX.Y.Z` مطابق لـ `package.json`، ثم Actions ← Release ← Run workflow بهذا الوسم. ينشر المثبّت والنسخة المحمولة و`latest.json` و`latest.json.sig` و`SHA256SUMS.txt` إلى `kinanbrowser/kinan-updates`.
- إن كان الجهاز مطفأً أو المشغّل مغلقاً تنتظر المهام في الطابور ويُفشلها GitHub بعد 24 ساعة.
- البديل بلا مشغّل: `LOCAL_GATE.cmd` على ويندوز.
