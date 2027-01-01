# EditSat — محرر قنوات الريسيفر

تطبيق عربي احترافي لإدارة وتحرير وتعريب قنوات وأقمار الريسيفر (ويب + تطبيق أندرويد APK).

## تحميل تطبيق الأندرويد (APK) مباشرة
بعد تشغيل **GitHub Actions → Build Android Debug APK**:
- **من داخل المستودع مباشرة:** افتح مجلد [`APK_DOWNLOAD`](./APK_DOWNLOAD) وحمّل `app-debug.apk`.
- **رابط مباشر من Releases:** من قسم **Releases** في الصفحة الرئيسية للمستودع، اختر الإصدار `latest` وحمّل `app-debug.apk`.

## إعداد رابط الخادم قبل بناء الـ APK
لعمل تسجيل دخول المالك والمزامنة والتحديثات داخل نسخة الأندرويد:
1. انشر التطبيق (السيرفر `server.ts`) للحصول على رابط `https://` عام ثابت.
2. افتح إعدادات مستودع GitHub:
   `Settings → Secrets and variables → Actions → Variables`
3. أضف متغيراً باسم **`VITE_API_BASE_URL`** وضع فيه رابط الخادم العام (بدون `/` في النهاية).
4. تأكد من تفعيل صلاحية الكتابة للـ Actions:
   `Settings → Actions → General → Workflow permissions → Read and write permissions`
5. شغّل **Actions → Build Android Debug APK → Run workflow**.
