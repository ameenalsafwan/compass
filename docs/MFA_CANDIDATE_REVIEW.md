# تقييم مرشحي المصادقة متعددة العوامل (MFA)

- تاريخ الفحص: 2026-12-21.
- الحالة: فرز أولي للمكتبات العامة، وليس تدقيقاً أمنياً نهائياً أو قرار اعتماد.
- المتطلبات المرجعية: Payload 3.97.x، Next.js 16، React 19، PostgreSQL adapter، وتطبيق MFA على جميع حسابات الموظفين والواجهات المحمية.
- سجل التنفيذ: Issue #24.

## 1. معايير القبول غير القابلة للتجاوز

لا تُضاف أي حزمة MFA قبل إثبات جميع النقاط التالية على إصدارها المنشور والمصدر الفعلي:

1. توافق مثبت مع Payload 3.97.x وNext.js 16 وReact 19 ومحول PostgreSQL المستخدم في COMPASS.
2. تشفير أسرار TOTP بمخطط موثق ومراجع، مع مفتاح مستقل عن `PAYLOAD_SECRET`، وإجراء تدوير/استعادة قابل للتنفيذ.
3. عدم إدخال الأسرار أو رموز الاسترداد أو رموز التحقق في JWT أو ملفات تعريف الارتباط أو السجلات.
4. تخزين رموز الاسترداد مجزأة، واستهلاك ذري أحادي الاستخدام تحت الطلبات المتزامنة.
5. منع إعادة استخدام رمز TOTP ذرياً، مع اختبار سباق حقيقي على PostgreSQL.
6. فرض MFA على كل الأدوار الإدارية عبر لوحة Payload وREST وGraphQL وLocal API وعمليات الجلسات/التحديث، مع تحديد الاستثناءات مثل مفاتيح API والمهام الخلفية.
7. الحفاظ على صلاحيات الأدوار وقفل تسجيل الدخول الحالي وسجل التدقيق وعدم إدخال مسار مصادقة مخصص غير ضروري.
8. اختبارات دورة حياة كاملة: التسجيل، التحقق، الرمز الخاطئ، إعادة الاستخدام، التزامن، قفل المحاولات، الاسترداد، التعطيل وإعادة الضبط، انتهاء الجلسات وإبطالها.
9. مراجعة الترخيص والصيانة وسجل الثغرات والترحيل والتوافق مع المخطط الحالي قبل اعتماد الحزمة.

## 2. المرشحون الذين تمت مراجعتهم

| الحزمة | بيانات الإصدار العامة | نقاط إيجابية معلنة | أسباب عدم الاعتماد حالياً |
|---|---|---|---|
| `payload-totp` | 3.0.7، MIT، نشر 2026-10-30، نحو 34 ألف تنزيل أسبوعي، Peer Payload يبدأ من 3.88 | يذكر تغليف صلاحيات REST/GraphQL/Local API، وقفل محاولات رموز TOTP | مراجعة المصدر المسجلة في Issue #24 وجدت تخزين `totpSecret` كنص دون تشفير موثق. كما أن سجل الإصدارات يتضمن إصلاحات أمنية حديثة؛ لا يكفي ارتفاع التنزيلات لتجاوز شرط التشفير |
| `@purposeinplay/payload-totp` | 0.5.1، MIT، منشور على npm، لا dependents مدرجة | المصدر المنشور يثبت AES-256-GCM بمفتاح منفصل، وbcrypt لرموز الاسترداد، ومخزن rate-limit دائم، ومنع replay واستهلاك backup-code ذرياً على PostgreSQL عبر Drizzle؛ ويوجد hook يعيد حقول `saveToJWT: false` بعد توقيع JWT | **مرفوض مؤقتاً بعد تدقيق المصدر المنشور 0.5.1:** `beforeOperation` يُحقن في `config.collections` فقط، ولا يُحقن في globals. يسمح hook بالعملية إذا كان `req.user.totp.enabled` مفقوداً/false، ولا يقرأ حالة المستخدم الحالية من DB؛ لذلك قد تتجاوز جلسات JWT القديمة الصادرة قبل التسجيل MFA حتى انتهاء صلاحيتها، لأن verify يدوّر الجلسة الحالية فقط ولا يبطل الجلسات الأخرى. `forceSetup` يوجه واجهة الإدارة عبر status/guard ولا يفرض API على غير المسجلين. لا يوجد export منشور باسم `totpAccess` ولا wrapper لنقاط custom endpoints؛ `overrideAccess: true` وAPI keys خارج الحماية. حقل `totp.enabled` لا يضع field-level `access.update: false`. README/المصدر المنشور لا يثبتان فرضاً شاملاً على REST/GraphQL/Local API/globals. كما أن `encryptionKey` و`backupCodeCount` و`pendingCookieMaxAge` و`loadingComponent` في الأنواع غير مطبقة، وissuer الافتراضي `Casino CMS`، و`x-pathname` يجب تمريره إلى guard. لا اعتماد قبل إصدار يعالج هذه الفجوات واختبار COMPASS على PostgreSQL وPayload 3.97.x |
| `@extantape/payload-plugin-mfa` | 0.3.0، MIT، آخر نشر 2026-11-29، نحو 397 تنزيل أسبوعي، لا توجد dependents مدرجة، Peer Payload يبدأ من 3.90 | README يعلن AES-256-GCM، ورموزاً مجزأة أحادية الاستخدام، وحدود محاولات، وTOTP، ورموز بريدية، وPasskeys، ومسار استرداد | المشروع يصف نفسه بأنه مبكر. الاختبارات المعلنة (166) تعمل على Payload 3.92 مع MongoDB داخل الذاكرة، ولا يوجد إثبات PostgreSQL في مصفوفة الاختبار المنشورة. وثائق الاسترداد تقول صراحةً إن هذا المسار اختُبر على MongoDB فقط. Passkeys اختُبرت مع محاكي برمجي لا أجهزة/متصفحات فعلية. كما أن الموقع يبني صفحات الدخول والإعداد والاسترداد بنفسه؛ لا توجد واجهة Payload إدارية جاهزة |

## 3. تدقيق المصدر المنشور لـ`@purposeinplay/payload-totp@0.5.1` — 2026-12-21

تم فحص ملفات `dist/` المرتبطة بالإصدار المنشور نفسه عبر CDN مثبت الإصدار، وليس README وحده. لم تُثبت الحزمة ولم تُضف إلى COMPASS.

### ما اجتاز الفحص

- `dist/crypto/encryption.js`: تشفير AES-256-GCM، nonce عشوائي بطول 12 بايت وauthentication tag بطول 16 بايت، ومفتاح منفصل يقرأ من `TOTP_ENCRYPTION_KEY`. السر المشفر لا يدخل JWT.
- `dist/crypto/backup-codes.js`: عشرة رموز افتراضياً، 8 بايت عشوائية لكل رمز (64-bit entropy)، وتجزئة bcrypt بكلفة 10.
- `dist/db/strategies/drizzle.js`: تحديث `lastCounter` بشرط compare-and-set ذري، واستهلاك backup code بتحديث مشروط `used=false`؛ مسار PostgreSQL الرسمي يستخدم Drizzle. مسار fallback للمحولات غير المعروفة best-effort وليس مضمون الذرية.
- `dist/rate-limit/index.js` و`dist/collections/rate-limits.js`: مخزن Payload مخفي بمفتاح مستخدم فريد، وعمليات rate-limit دائمة، والسلوك الافتراضي fail-closed عند فشل قاعدة البيانات.
- `dist/hooks/restore-totp-after-sign.js`: يعيد حقول TOTP التي لا تحفظ في JWT بعد عملية توقيع Payload، ويحد من أثر mutation على بيانات المستخدم عند فشل login/resetPassword.

### الفجوات المانعة في النسخة المنشورة

1. **تغطية API غير مكتملة:** `dist/index.js` يضيف `createTOTPApiEnforcementHook` إلى `config.collections[].hooks.beforeOperation` فقط؛ لا يضيفه إلى `config.globals`. hook نفسه يسمح بالعملية إذا كان `overrideAccess` مفعلاً، أو العملية مستثناة، أو لا توجد جلسة JWT، أو كان `req.user.totp.enabled` مفقوداً/false. لا يوجد استعلام عن حالة TOTP الحالية من قاعدة البيانات.
2. **الجلسات القديمة لا تُبطل:** التحقق ينشئ token جديداً للجلسة الحالية ويحافظ على `sid`، لكنه لا يبطل الجلسات الأخرى. الجلسة القديمة التي لا تحمل claim `totp.enabled` ستجتاز شرط hook حتى تنتهي أو يعاد تسجيل الدخول.
3. **forceSetup ليس حاجز API:** خيار `forceSetup` مستخدم لمسار status/إعادة توجيه لوحة الإدارة؛ لا يظهر في شرط `createTOTPApiEnforcementHook`. لذلك لا يفرض التسجيل على مستخدم غير مسجل عبر عمليات البيانات.
4. **لا يوجد wrapper منشور للنقاط المخصصة:** ملفات exports والأنواع المنشورة لا تصدر `totpAccess` أو `disableAccessWrapper`. لا تُحمى custom endpoints تلقائياً، وعمليات Local API التي تستخدم `overrideAccess: true` تتجاوز hook صراحةً. مفاتيح API أيضاً ليست جلسات JWT ولا تخضع للتحقق.
5. **حقل enabled غير محمي على مستوى الحقل:** مجموعة TOTP مخفية في لوحة الإدارة، لكن حقل `enabled` نفسه لا يضع `access.update: false` في المصدر المنشور. يعتمد منع التغيير المباشر على صلاحية تحديث المجموعة، ولا يضمن plugin أن التفعيل/التعطيل لا يحدث إلا عبر endpoints المحمية.
6. **اختلاف واجهة التوثيق عن artifact:** ملفات exports/الأنواع المنشورة للإصدار 0.5.1 لا تحتوي `totpAccess`؛ أي وصف في فرع المصدر أو README أحدث لا يثبت أن هذه الواجهة موجودة في حزمة npm المثبتة. يجب تقييم artifact المنشور لا الفرع المتحرك.
7. **حدود تشغيلية:** `encryptionKey` في الأنواع لا يغير مصدر المفتاح؛ وقت التشغيل يقرأ `TOTP_ENCRYPTION_KEY` فقط. `backupCodeCount` و`pendingCookieMaxAge` و`loadingComponent` غير مطبقة. issuer الافتراضي `Casino CMS`، و`TOTPGuard` يحتاج تمرير `x-pathname`. كما أن مهمة تنظيف rate-limit معرفة في الوحدة لكنها غير مسجلة من plugin entry؛ قد تبقى سجلات قديمة بعد حذف مستخدمين.

### القرار

الخصائص التشفيرية والذرية قوية مبدئياً، لكنها لا تعوض فجوة فرض MFA. لا نعتمد 0.5.1 في COMPASS. لا يكفي إصلاح UI أو حماية `/admin`: يلزم artifact منشور يثبت تغطية collections وglobals وREST وGraphQL وLocal API مع استثناءات موثقة، ويفرض MFA على الحسابات التي لم تسجل، ويتعامل مع الجلسات القديمة (قراءة حالة DB أو إبطالها)، ويوفر wrapper فعلياً للنقاط المخصصة، ويحمي حقل `enabled` من التعديل المباشر. بعدها فقط تُشغّل دورة الحياة والتزامن على PostgreSQL وPayload 3.97.x.

## 4. خلاصة الفرز

- `payload-totp`: لا يجتاز بوابة حماية السر في الحالة الحالية، حتى مع نضج استخدامه النسبي ووجود Access Wrapper.
- `@purposeinplay/payload-totp@0.5.1`: يملك أقوى خصائص التشفير والذرية بين المرشحين المفحوصين، لكن تدقيق artifact المنشور كشف فجوات مانعة في فرض API والجلسات والحقول؛ لذلك لا يجتاز معيار الاعتماد. لا يعاد تقييمه إلا بعد إصدار منشور جديد يعالج الفجوات ويجتاز اختبارات COMPASS.
- `@extantape/payload-plugin-mfa`: أوسع وظيفياً، لكنه لا يملك دليلاً كافياً على PostgreSQL، ومسار الاسترداد غير مثبت خارج MongoDB، ومشروعه ما زال مبكراً.

**النتيجة:** لا توجد حزمة معتمدة. لا تضف اعتماداً أو حقولاً أو ترحيلاً أو مفتاحاً جديداً الآن. هذه المذكرة لا تحول توصية أو ادعاء README إلى قرار تقني معتمد.

## 5. بوابة العمل التالية

قبل إعادة تقييم أي إصدار جديد:
1. تثبيت رقم الإصدار وintegrity وفحص artifact المنشور وملفات exports/types؛ لا تعتمد README فرع main أو نسخة غير منشورة.
2. إثبات تغطية collections وglobals وREST وGraphQL وLocal API ونقاط custom endpoints، بما في ذلك سلوك `overrideAccess` ومفاتيح API والاستثناءات الخلفية.
3. إثبات أن forceSetup يمنع عمليات البيانات للمستخدم غير المسجل، وأن حالة MFA الحالية لا تعتمد على claim قديم في JWT؛ اختبر الجلسات الصادرة قبل التسجيل وإبطال كل الجلسات أو إعادة فحص الحالة من DB.
4. حماية حقول `enabled` وsecret وbackup codes من التعديل المباشر خارج المسارات المعتمدة.
5. إعادة فحص التشفير، nonce/tag، تدوير المفتاح، عدم التسريب إلى JWT/السجلات، hook الاستعادة، ومكافحة replay والاستهلاك الذري لرموز الاسترداد.
6. تشغيل دورة الحياة والسباقات على PostgreSQL وPayload 3.97.x بإعداد COMPASS، مع اختبار الاسترداد والتعطيل وانتهاء/إبطال الجلسات.
7. مراجعة الترخيص والصيانة والثغرات والاحتفاظ وسلوك rate-limit قبل اقتراح قرار.

إذا لم يجتز أي مرشح هذه البوابة، يكون البديل دراسة تنفيذ متكامل مراجع داخلياً أو تأجيل الاعتماد مع إبقاء فجوة MFA صريحة؛ لا يُسمح بتخفيف شرط حماية أسرار TOTP لمجرد إغلاق المهمة.

## 6. المصادر العامة

- [payload-totp على npm](https://www.npmjs.com/package/payload-totp)
- [سجل تنبيهات payload-totp الأمنية](https://github.com/GeorgeHulpoi/payload-totp/security)
- [@purposeinplay/payload-totp على npm](https://www.npmjs.com/package/@purposeinplay/payload-totp)
- [@extantape/payload-plugin-mfa على npm](https://www.npmjs.com/package/@extantape/payload-plugin-mfa)
- [مصدر ExtantApe وREADME](https://github.com/ExtantApe/payload-plugin-mfa)

- [Artifact 0.5.1 — plugin entry](https://unpkg.com/@purposeinplay/payload-totp@0.5.1/dist/index.js)
- [Artifact 0.5.1 — API enforcement hook](https://unpkg.com/@purposeinplay/payload-totp@0.5.1/dist/guard/api-enforcement.js)
- [Artifact 0.5.1 — injected TOTP fields](https://unpkg.com/@purposeinplay/payload-totp@0.5.1/dist/fields/totp-fields.js)
- [Artifact 0.5.1 — published exports](https://unpkg.com/@purposeinplay/payload-totp@0.5.1/dist/exports/index.d.ts)
- [Artifact 0.5.1 — encryption](https://unpkg.com/@purposeinplay/payload-totp@0.5.1/dist/crypto/encryption.js)
- [Artifact 0.5.1 — backup codes](https://unpkg.com/@purposeinplay/payload-totp@0.5.1/dist/crypto/backup-codes.js)
- [Artifact 0.5.1 — Drizzle atomic operations](https://unpkg.com/@purposeinplay/payload-totp@0.5.1/dist/db/strategies/drizzle.js)
- [Artifact 0.5.1 — rate-limit store](https://unpkg.com/@purposeinplay/payload-totp@0.5.1/dist/rate-limit/index.js)
