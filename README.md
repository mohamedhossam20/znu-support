# ZNU Technical Support

نظام بلاغات الدعم الفني: بلاغ بمسح QR، توزيع على الفنيين، تصعيد للمهندسين، ولوحات متابعة.

> **المستودع عام (Public).** ممنوع رفع أي أسرار أو مفاتيح أو بيانات حقيقية أو ملفات Excel.
> كل القيم الحقيقية في `.env.local` على جهازك فقط (انظر `.env.example`).

## المراجع

| الملف | المحتوى |
|---|---|
| `docs/PROJECT_PLANNING.md` | المتطلبات |
| `docs/DECISIONS_FINAL.md` | القرارات المعتمدة |
| `docs/ARCHITECTURE.md` | المعمارية |
| `docs/DATABASE_ERD.md` | قاعدة البيانات |
| `docs/PERMISSIONS_RLS.md` | الصلاحيات وRLS |
| `docs/SECURITY_PLAN.md` | الأمان |
| `docs/TESTING_PLAN.md` | الاختبار |
| `docs/DESIGN.md` | نظام التصميم |

## التقنيات

Next.js 16 (App Router) · Supabase (Postgres + Auth، مستضاف ذاتيًا) · Tailwind CSS 4 · Zod · Vitest · pgTAP.

## التشغيل على جهاز التطوير

المتطلبات: Node.js 24، وDocker Desktop.

```bash
npm install
npm run db:start          # يشغّل Supabase محليًا ويطبق الـ migrations
npx supabase status       # انسخ API URL وanon key وservice_role key إلى .env.local
cp .env.example .env.local
npm run seed:admin        # أول مشرف عام (القيم من SEED_ADMIN_* في .env.local)
npm run dev               # http://localhost:3000
```

رسائل البريد في التطوير لا تُرسل فعليًا: تظهر في Mailpit على `http://127.0.0.1:54324`.

## الاختبارات

```bash
npm run lint
npm run typecheck
npm test          # اختبارات الوحدات (Vitest)
npm run db:test   # اختبارات قاعدة البيانات وRLS (pgTAP)، تحتاج db:start
```

## هيكل المشروع

```
src/app/(auth)/     الدخول، والاستعادة، والتحقق، وصفحات الخطأ
src/app/(app)/      الصفحات بعد الدخول: home (المبلّغ)، technician، engineer، admin، account
src/lib/auth/       طبقة الوصول للجلسة (DAL)، واسم المستخدم، وكلمة المرور، والروابط
src/lib/supabase/   عملاء Supabase (server / admin: على الخادم فقط)
src/proxy.ts        تجديد الجلسة وتحويل غير المسجّل لصفحة الدخول
supabase/migrations قاعدة البيانات: الجداول، وRLS، والدوال
supabase/tests      اختبارات pgTAP
```

## قواعد

- القراءة بـ RLS على كل جدول. الكتابة عبر دوال قاعدة البيانات فقط، ولا كتابة مباشرة من المتصفح.
- مفتاح `service_role` في الخادم فقط (`src/lib/supabase/admin.ts` محمي بـ `server-only`)، ويتأكد CI أنه غير موجود في حزمة المتصفح.
