# KINAN Browser — صفحات التثبيت المعتمدة

- `nsis/` — أيقونتا المثبّت والمُزيل.
- `setup-ui.cpp` و`setup-text.h` — رسم الصفحات الأصلي (`kinan-setup-ui.dll`) للمثبّت (الشاشات 1–3) وللمُزيل (4 تأكيد، 5 تقدّم، 6 اكتمال).
- `design/preview.html` — معاينة تصميم (إعادة رسم HTML لثوابت `setup-ui.cpp`، ليست لقطة ويندوز) و`design/capture-preview.js` يصدّرها صوراً.
- `pages.nsh` صفحات المثبّت، و`unpages.nsh` صفحات المُزيل؛ الإزالة الصامتة `/S` (التحديثات) بلا أي صفحة.
- `fonts/` — خط Alexandria (OFL).
