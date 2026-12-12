# ZNU Technical Support
## Project Planning & Functional Requirements

**اسم المشروع:** ZNU Technical Support  
**الجهة:** جامعة الزقازيق  
**نوع النظام:** Internal Web-Based Technical Support Ticketing System  
**لغة الواجهة:** العربية فقط  
**اتجاه الواجهة:** RTL  
**الاستضافة المستهدفة:** Vercel + Supabase (مبدئيًا)  
**حالة الوثيقة:** Functional Planning — قبل التنفيذ  
**الملف المرجعي للتصميم:** `DESIGN.md`

---

# 1. تعليمات أساسية لفريق التطوير وClaude Code

هذه الوثيقة هي المرجع الأساسي لمتطلبات نظام ZNU Technical Support.

قبل البدء في أي تنفيذ، يجب الالتزام بما يلي:

1. اقرأ هذه الوثيقة بالكامل.
2. اقرأ ملف `DESIGN.md` وجميع ملفات التصميم المتاحة ومخرجات Google Stitch.
3. افهم جميع الأدوار والصلاحيات وقواعد العمل قبل كتابة الكود.
4. لا تفترض قرارات لم يعتمدها صاحب المشروع.
5. لا تحذف أو تختصر أي متطلب بحجة تسهيل التنفيذ.
6. أي نقطة غير محسومة يجب أن تظل موضحة على أنها Open Decision.
7. اقترح Tech Stack مناسبًا للمشروع، واشرح الاختيارات والبدائل والقيود والتكاليف.
8. راجع قيود Vercel وSupabase، خاصة الخطط المجانية.
9. قدم Architecture Proposal وDatabase ERD وAuthorization/RLS Matrix قبل التنفيذ.
10. انتظر موافقة صاحب المشروع على التحليل الفني والـ Tech Stack قبل البدء في تطوير النظام.
11. عند وجود تعارض بين التصميم المرئي ومتطلبات هذه الوثيقة، لا تخترع حلًا؛ اعرض التعارض واطلب القرار.
12. لا تضف Features جديدة دون موافقة.
13. لا تعتبر إخفاء زر في الواجهة حماية كافية؛ جميع الصلاحيات يجب تطبيقها في Backend وDatabase.
14. يجب أن يكون النظام قابلًا للتوسع والصيانة والاختبار.

## تصنيف القرارات

- **Confirmed:** قرار تم اعتماده.
- **Proposed:** اقتراح يحتاج مراجعة واعتمادًا.
- **Open:** قرار لم يتم حسمه بعد.

---

# 2. Project Overview

نظام داخلي لإدارة بلاغات الدعم الفني داخل جامعة الزقازيق.

يتيح النظام لمستخدمي الجامعة تقديم بلاغات الأعطال، وربطها بالمباني والمواقع من خلال QR Codes، ثم توزيع البلاغات على الفنيين، ومتابعة مراحل العمل، وتصعيد المشكلات التي تحتاج تدخل مهندس، مع توفير إدارة مركزية وتقارير وسجلات تدقيق.

## الأهداف

- توحيد عملية استقبال بلاغات الدعم الفني.
- تسهيل تحديد موقع العطل.
- تقليل البلاغات المكررة.
- توزيع البلاغات على الفنيين آليًا.
- متابعة حالة البلاغ من الاستلام حتى الحل.
- تنظيم عملية التصعيد للمهندسين.
- توثيق كل العمليات المهمة.
- توفير تقارير تشغيلية وإدارية.
- تطبيق صلاحيات دقيقة لكل دور.

---

# 3. Scope of the Project

## 3.1 Included Features

- Authentication & Account Management.
- Role-Based Access Control.
- Buildings, Floors & Locations Management.
- QR Code Generation & Management.
- Technical Support Tickets.
- Multiple Issues per Ticket.
- Duplicate Ticket Prevention.
- Automatic Technician Assignment.
- Manual Ticket Assignment.
- Ticket Status Workflow.
- Technician Transfer Requests.
- Engineer Escalation Workflow.
- Engineer Support Requests.
- In-App Notifications.
- Browser Push Notifications.
- Role-Based Dashboards.
- Global Search.
- Ticket Tracking.
- Reports & Analytics.
- Excel Import.
- Excel/PDF Export.
- Issue Categories Management.
- Audit Logs.
- Activity Feed.
- Maintenance Mode.
- Manual Backup & Restore.
- Version Management.
- Responsive Arabic RTL Interface.
- PWA Support.

## 3.2 Explicitly Out of Scope

لا يتم تنفيذ الوظائف التالية في الإصدار الحالي:

- Asset Management أو إدارة أصول الأجهزة.
- تسجيل Serial Number أو Model أو Warranty للأجهزة.
- Preventive Maintenance.
- جدولة الصيانة الدورية.
- التكامل مع جداول المحاضرات.
- WhatsApp Notifications.
- SMS Notifications.
- Email Notifications الخاصة بالبلاغات.
- رفع صور أو فيديوهات أو ملفات مع البلاغات.
- تقييم مقدم البلاغ للفني.
- Technician Rating أو Ranking.
- Predictive Analytics.
- Smart Insights.
- Offline Ticket Submission.
- Grouped Incidents.
- Public Ticket Tracking بدون تسجيل دخول.
- Technician Ticket Creation.
- Engineer Ticket Creation.
- Reporter Ticket History List.

أي Feature من هذه القائمة لا تتم إضافته إلا بموافقة صريحة.

---

# 4. User Roles

يوجد أربعة أدوار فقط:

## 4.1 Reporter

مقدم البلاغ، ويشمل:

- أعضاء هيئة التدريس.
- المعيدين والمدرسين المساعدين.
- الموظفين الإداريين.

## 4.2 Technician

الفني المسؤول عن استقبال البلاغات المسندة إليه وتنفيذ أعمال الدعم الفني.

## 4.3 Engineer

المهندس المسؤول عن التصعيدات الفنية وإدارة بعض العمليات التشغيلية.

## 4.4 Super Admin

مدير النظام، صاحب الصلاحيات الإدارية الكاملة.

**لا يوجد Department Manager.**

## 4.5 General Permission Rules

- جميع الأدوار تستخدم Login Page موحدة.
- النظام يحدد الدور تلقائيًا بعد تسجيل الدخول.
- لا يختار المستخدم نوع الحساب من شاشة الدخول.
- جميع الصفحات الداخلية تتطلب تسجيل الدخول.
- لا توجد صفحات داخلية عامة دون Authentication.
- كل دور يرى البيانات والعمليات المسموح بها فقط.
- يجب فرض الصلاحيات على مستوى Backend/Database، وليس الواجهة فقط.

## 4.6 Permission Matrix

| الوظيفة | Reporter | Technician | Engineer | Super Admin |
|---|---|---|---|---|
| إنشاء بلاغ | لنفسه فقط | لا | لا | إدارة البلاغات؛ الإنشاء نيابة عن مستخدم غير محسوم |
| رؤية كل البلاغات | لا | لا | حسب الصلاحيات | نعم |
| قائمة بلاغاته السابقة | لا | — | — | نعم |
| البحث عن بلاغه برقم البلاغ | نعم | حسب الإسناد | حسب الصلاحيات | نعم |
| تعديل وصف البلاغ قبل بدء العمل | نعم | لا | لا | نعم |
| إضافة توضيح قبل بدء العمل | نعم | لا | لا | نعم |
| إضافة توضيح بعد بدء العمل | لا | — | — | حسب صلاحيات الإدارة |
| إلغاء البلاغ | وفق القواعد | لا | لا | نعم |
| تنفيذ البلاغ | لا | المسند إليه | التصعيد المسند إليه | إشراف وتدخل |
| طلب نقل بلاغ | لا | نعم | لا في التصعيد المقبول | إدارة القرار |
| قبول التصعيد | لا | لا | نعم | إسناد يدوي |
| إدارة Reporter/Technician Accounts | لا | لا | نعم | نعم |
| إدارة Engineer Accounts | لا | لا | لا | نعم |
| إدارة Super Admin Accounts | لا | لا | لا | نعم |
| إدارة Buildings/Locations/QR | لا | لا | نعم | نعم |
| إدارة Issue Categories | لا | لا | لا | نعم |
| إدارة إعدادات النظام | لا | لا | لا | نعم |
| Audit Logs | لا | لا | لا | نعم |
| Backup/Restore | لا | لا | لا | نعم |

**Open Decision:** هل يستطيع Super Admin إنشاء بلاغ نيابة عن مستخدم؟ لا تنفذ هذه الصلاحية قبل اعتمادها.

---

# 5. Authentication & Account Management

## 5.1 Login

- Login Page واحدة لجميع المستخدمين.
- Username + Password.
- النظام يحدد Role تلقائيًا.
- عند فتح رابط النظام تظهر Login Page مباشرة.
- لا توجد Landing Page قبل تسجيل الدخول.
- جميع الصفحات الداخلية تتطلب Authentication.

## 5.2 Sessions

- يسمح بتسجيل الدخول من أكثر من جهاز في الوقت نفسه.
- تستمر الجلسة حتى تسجيل الخروج اليدوي أو تعطيل الحساب أو إلغاء الجلسة إداريًا.
- لا يوجد Session/Device Management Dashboard.
- تغيير أو إعادة تعيين كلمة المرور يبطل الجلسات القديمة.
- تسجيل الدخول والخروج الناجح يسجل في Activity Log.

## 5.3 Account Creation

Super Admin يستطيع:

- إنشاء جميع أنواع الحسابات.
- تعديل الحسابات.
- تفعيل وتعطيل الحسابات.
- استيراد الحسابات من Excel.

Engineer يستطيع:

- إنشاء Reporter.
- إنشاء Technician.
- تعديل Reporter وTechnician.
- تفعيل وتعطيل Reporter وTechnician.

Engineer لا يستطيع:

- إنشاء Engineer.
- إنشاء Super Admin.
- تعديل صلاحيات Engineer أو Super Admin.

أي Super Admin يستطيع إنشاء Super Admin آخر.

جميع حسابات Super Admin لها نفس الصلاحيات، ولا يوجد Root Admin أعلى منهم.

## 5.4 Account Fields

- Full Name: Required.
- Username: Auto-generated.
- Password: Auto-generated.
- Email: Required and Unique.
- Phone: Optional.
- Role: Required.
- Reporter College/Administration: Required.
- Reporter Department: Optional.
- Technician/Engineer College/Administration: Optional.
- Technician/Engineer Department: Optional.
- University ID / Employee ID: Not Required.

## 5.5 Username Generation

- يتم إنشاء Username تلقائيًا اعتمادًا على الاسم.
- عند وجود Username مكرر، يضاف Suffix رقمي.
- يجب ضمان عدم التكرار داخل قاعدة البيانات.

## 5.6 Initial Password

- ينشئ النظام كلمة مرور قوية تلقائيًا.
- بعد إنشاء الحساب تظهر بيانات الدخول الأولية.
- تعرض Username وPassword.
- توجد أزرار Copy.
- كلمة المرور الأولية تظهر مرة واحدة فقط.
- بعد إغلاق شاشة البيانات لا يمكن استرجاع كلمة المرور الحالية.
- لا يتم تخزين Password Plaintext.
- لا يستطيع Super Admin مشاهدة كلمة المرور الحالية.
- يستطيع Super Admin بدء Password Reset فقط.

## 5.7 Password Policy

- Minimum 8 Characters.
- Uppercase Letter.
- Lowercase Letter.
- Number.
- Special Character.
- لا يوجد Forced Password Expiry.

## 5.8 Email Verification

- Email مطلوب وفريد.
- يجب التحقق من البريد قبل أول Login.
- البريد يستخدم للتحقق واستعادة كلمة المرور فقط.
- لا يستخدم لإرسال Ticket Notifications.

## 5.9 Change Email

- يستطيع المستخدم تغيير البريد الإلكتروني ذاتيًا.
- البريد الجديد لا يصبح فعالًا قبل تأكيده.
- يظل البريد القديم فعالًا حتى تأكيد البريد الجديد.

## 5.10 Forgot Password

- Reset Link عبر Email.
- صلاحية الرابط 15 دقيقة.
- الرابط Single Use.
- إصدار رابط جديد يبطل الرابط السابق.
- لا يكشف النظام هل البريد موجود أم لا.

## 5.11 MFA

MFA غير مطلوب في الإصدار الحالي.

## 5.12 Failed Login Protection

يتم تسجيل:

- Username.
- Timestamp.
- Outcome.
- IP Address إن توفر.

لا يتم تسجيل كلمة المرور.

بعد 5 محاولات فاشلة خلال 10 دقائق:

- إرسال تنبيه إلى Super Admin.
- قفل الحساب لمدة 15 دقيقة.
- يستطيع Super Admin فك القفل.

يجب تطبيق Rate Limiting وحماية من DoS/Lockout Abuse دون تغيير قاعدة القفل المعتمدة.

## 5.13 Account Deactivation

- تعطيل الحساب يمنع الوصول للنظام.
- لا يحذف البلاغات المرتبطة بالحساب.
- لا يحذف التاريخ والسجلات.
- الحذف الدائم ليس السلوك الافتراضي.

## 5.14 Profile Audit

تسجيل:

- Old Value.
- New Value.
- Actor.
- Timestamp.

لا تحفظ كلمات المرور أو Tokens أو Secrets في السجلات.

---

# 6. Buildings, Floors, Locations & QR

## 6.1 Administrative Buildings

المباني الإدارية تحتوي غالبًا على:

- Computers.
- Printers.
- Network Connections.

لكل جهاز كمبيوتر QR خاص بسياق محطة العمل والمستخدم المسند إليه.

الطابعة تستخدم نفس QR الخاص بكمبيوتر المستخدم.

لا يوجد QR مستقل للطابعة.

بعد مسح QR يختار المستخدم نوع المشكلة، مثل:

- PC.
- Printer.
- Network.

لا يوجد Asset Register أو تفاصيل Serial Number أو Model أو Warranty.

## 6.2 Educational Buildings

تشمل:

- Lecture Halls.
- Auditoriums.
- Labs.
- Rooms.

لكل Location QR واحد مربوط بالموقع فقط.

QR لا يرتبط بشخص أو جهاز محدد.

بعد المسح يتم تحديد:

- Building.
- Floor.
- Room/Location.

ثم يختار المستخدم نوع عطل واحد أو أكثر، مثل:

- Microphone.
- Speakers.
- Smart Board.
- Projector.
- Network.

اختيار Issue Category إلزامي.

Description اختياري.

لا نحتاج سجلًا تفصيليًا لكل جهاز داخل القاعة.

## 6.3 QR Management

Engineer وSuper Admin يستطيعان:

- إنشاء Buildings.
- إنشاء Floors.
- إنشاء Locations.
- إنشاء QR Codes.
- تعديل بيانات المواقع.
- تعطيل/أرشفة المواقع.

## 6.4 QR Generation

- إضافة الموقع يدويًا.
- النظام يولد QR تلقائيًا.
- دعم Single Creation.
- دعم Bulk Creation.
- إدخال عدة أسماء مواقع.
- إنشاء QR منفصل لكل موقع.
- تجميع QR Codes في PDF واحد للطباعة.
- عرض اسم الموقع بجانب QR.
- Label يعرض اسم الموقع/الجهاز، وليس اسم الشخص.

تعديل اسم الموقع أو تفاصيله لا يغير QR ID/URL.

إذا كان الموقع مرتبطًا ببلاغات، يستخدم Archive/Deactivate بدل Hard Delete.

## 6.5 Manual Fallback

إذا تعذر مسح QR، يستطيع المستخدم اختيار:

- Building.
- Floor.
- Location.

يدويًا.

---

# 7. Issue Categories

- Flat List دون Hierarchy.
- Super Admin فقط ينشئ أو يعدل أو يعطل Issue Categories.
- Category غير النشطة لا تظهر في إنشاء البلاغات الجديدة.
- تظل Category محفوظة في البلاغات والتقارير التاريخية.
- يمكن إعادة تفعيل Category.
- إعادة التسمية لا تغير Snapshot التاريخي في البلاغات القديمة.
- لا يتم Hard Delete لفئة مرتبطة ببلاغات.

قائمة الأعطال الأولية تحتاج مراجعة واعتمادًا من Super Admin.

---

# 8. Ticket Management

## 8.1 Ticket Creation Permissions

- Reporter يستطيع إنشاء بلاغ لنفسه فقط.
- Technician لا يستطيع إنشاء بلاغات.
- Engineer لا يستطيع إنشاء بلاغات.
- Reporter لا يستطيع إنشاء بلاغ نيابة عن شخص آخر.
- كل بلاغ مرتبط بحساب Reporter الذي أنشأه.
- صلاحية Super Admin في إنشاء بلاغ نيابة عن مستخدم غير محسومة.

## 8.2 Ticket Data

كل Ticket يحتوي على الأقل على:

- Ticket ID.
- Reporter.
- Building.
- Floor.
- Room/Location/Workstation Context.
- Issue Categories.
- Description.
- Created At.
- Assigned Technician/Engineer.
- Current Status.
- Ticket Timeline.
- Status History.

## 8.3 Ticket Number

الصيغة:

`ZNU-YYYY-000001`

القواعد:

- التسلسل يبدأ من جديد كل سنة.
- Ticket ID لا يتكرر.
- يجب توليد الرقم داخل Database باستخدام Atomic Transaction/Locking.
- لا تعتمد على توليد الرقم من Frontend.

## 8.4 Multiple Issues per Ticket

يسمح بأن يحتوي البلاغ على أكثر من Issue Category.

فني واحد مسؤول عن البلاغ بالكامل حتى لو احتوى على عدة أعطال.

الإغلاق أو الإلغاء يطبق على البلاغ كله وكل Issue Items التابعة له.

لا يوجد إلغاء منفصل لجزء من البلاغ.

## 8.5 Duplicate Ticket Prevention

إذا اختار المستخدم Issue Category موجودة بالفعل في Ticket مفتوح لنفس:

`Location ID + Issue Category ID`

يحدث التالي:

1. النظام يكتشف العطل المكرر.
2. يستبعد العطل المكرر من البلاغ الجديد.
3. يعرض Ticket ID للبلاغ المفتوح الموجود.
4. ينشئ بلاغًا جديدًا بالأعطال الجديدة فقط.
5. إذا كانت جميع الأعطال المختارة موجودة بالفعل في بلاغات مفتوحة، لا ينشئ Ticket جديدًا.
6. يعرض أرقام البلاغات المفتوحة ذات الصلة.
7. Ticket مغلق لا يمنع إنشاء بلاغ جديد لنفس العطل.

**Critical Technical Requirement:**

Duplicate Prevention يجب أن يتم في Backend/Database باستخدام Transactions/Locking أو آلية مناسبة تمنع Race Conditions.

لا تعتمد على Frontend Validation فقط.

## 8.6 Priority

كل البلاغات القادمة من:

- Lecture Halls.
- Auditoriums.
- Labs.

تكون Urgent افتراضيًا.

لا يوجد Timetable Integration.

أولويات المباني الإدارية لم تُحسم.

## 8.7 Ticket Description Editing

Reporter يستطيع تعديل Description فقط قبل أن يبدأ الفني العمل.

بعد Started Work لا يستطيع تعديل الوصف.

## 8.8 Reporter Clarifications

- Reporter يستطيع إضافة Clarification بعد إرسال البلاغ وقبل بدء العمل.
- التوضيح يسجل كرسالة منفصلة.
- لا يستبدل Description الأصلي.
- التوضيحات تظهر للفني والمهندس المعنيين.
- لا يستطيع Reporter إضافة توضيحات بعد Started Work.
- لا يستطيع Reporter إضافة توضيحات بعد Closed.

## 8.9 Reporter Ticket History

Reporter لا يرى قائمة ببلاغاته السابقة.

يستطيع البحث عن بلاغ يخصه باستخدام Ticket ID بعد تسجيل الدخول.

لا تنشئ Reporter Ticket History/List Page.

---

# 9. Ticket Cancellation

- قبل إسناد البلاغ لفني، يستطيع Reporter إلغاءه فورًا.
- يجب إدخال Cancellation Reason.
- إذا تم إسناد البلاغ ولم يبدأ الفني العمل، يستطيع Reporter إلغاءه فورًا مع Reason.
- عند إلغاء بلاغ مسند، يتم إشعار Technician وSuper Admin.
- بعد Started Work لا يستطيع Reporter إلغاء البلاغ.
- إلغاء Multi-Issue Ticket يلغي Ticket بالكامل وجميع Issue Items التابعة له.
- لا يتم حذف البلاغ الملغي.
- يحتفظ النظام بسجل الإلغاء وسببه ووقته ومنفذه.
- Closed وCancelled حالتان مختلفتان.

---

# 10. Ticket Workflow

الحالات بالترتيب:

1. New / Received.
2. Assigned to Technician.
3. Technician Accepted.
4. Technician On The Way.
5. Started Work.
6. Resolved / Closed.

القواعد:

- لا يمكن تخطي أي مرحلة.
- يجب تسجيل On The Way قبل Started Work.
- يجب تسجيل Started Work قبل Resolved/Closed.
- Technician لا يستطيع رفض Ticket مباشرة.
- Technician يستطيع طلب Transfer إلى Technician آخر مع Reason.
- Super Admin يوافق أو يرفض Transfer Request.
- عند اختيار Technician أو Engineer أن البلاغ تم حله، يتم إغلاقه فورًا.
- لا توجد Waiting State.
- لا يحتاج الإغلاق موافقة Reporter.
- Closed Tickets تكون Read-only لـ Technician وEngineer.
- Super Admin يستطيع Override/Edit/Reopen مع Audit Log.
- إذا تكرر العطل بعد إغلاق البلاغ، يتم إنشاء Ticket جديد.

كل Status Transition يجب أن يسجل:

- Actor.
- Timestamp.
- Previous Status.
- New Status.

Internal Notes منفصلة عن Public Updates.

---

# 11. Technician Assignment

## 11.1 Assignment Algorithm

- Round Robin فقط.
- جميع الفنيين متساوون.
- لا يوجد Skill Matching.
- لا يوجد Weighted Assignment.

## 11.2 Technician Availability

الفني متاح إذا:

- لديه Session صالحة وفق نظام المصادقة.
- الوقت داخل ساعات العمل الرسمية.

لا يوجد Manual Available Toggle.

لا يوجد Inactivity Timeout إضافي.

إغلاق المتصفح وحده لا يلغي التوفر طالما الجلسة ما زالت صالحة.

هذا التعريف لا يثبت وجود الفني فعليًا أو قربه من موقع البلاغ.

## 11.3 Working Schedule

أيام العمل:

السبت إلى الخميس.

ساعات العمل:

09:00 AM – 03:00 PM.

الجمعة:

إجازة.

Super Admin يستطيع تحديد:

- Exceptional Holidays.
- University Closures.

عند وجود عطلة أو إغلاق استثنائي يتوقف التوزيع الآلي.

## 11.4 Unassigned Queue

إذا:

- لم يوجد Technician متاح.
- أو وصل Ticket خارج ساعات العمل.
- أو كان هناك University Closure.

يدخل Ticket إلى Unassigned Queue.

يتم إشعار Super Admin.

البلاغات التي دخلت Queue خارج الدوام أو أثناء العطلات لا يتم توزيعها آليًا عند عودة الدوام.

Super Admin يقوم بإسنادها يدويًا.

## 11.5 Response Alert

يبدأ عداد 10 دقائق من Assignment Time.

إذا لم يبدأ الفني الاستجابة/التحرك خلال 10 دقائق:

يتم إشعار Super Admin.

هذا Response Alert وليس Repair SLA.

Transfer Request لا يوقف العداد ولا يعيده.

عند موافقة Super Admin على Transfer وإسناد Ticket إلى Technician جديد، يبدأ العداد من Assignment Time الجديد.

## 11.6 Manual Reassignment

Engineer يستطيع إعادة توزيع البلاغات العادية بين الفنيين.

Super Admin يستطيع إعادة التوزيع أيضًا.

Technician لا يستطيع رفض Ticket مباشرة.

Technician يستطيع طلب Transfer فقط.

## 11.7 After-Hours Behavior

- إذا كان Ticket Assigned وStarted Work، يمكن متابعة التحديثات خارج الدوام.
- Tickets الجديدة خارج الدوام تدخل Queue.
- Ticket Assigned ولم يبدأ العمل ينتظر فترة العمل التالية.
- لا توجد Auto Reassignment بسبب انتهاء الدوام.

---

# 12. Engineer Escalation

## 12.1 Escalation Conditions

Technician يستطيع تصعيد Ticket بعد Started Work فقط.

يتطلب التصعيد:

- Escalation Reason.
- Steps Attempted.
- Results/Details.

## 12.2 Escalation Queue

- التصعيد يدخل Shared Queue يراها جميع Engineers.
- أول Engineer يضغط Accept يصبح مسؤولًا عن Ticket.
- يجب تنفيذ Atomic Claim لمنع قبول أكثر من Engineer لنفس Ticket.
- بعد قبول Engineer يظل البلاغ مسندًا إليه حتى الحل.
- لا يعود تلقائيًا إلى Technician.
- يحتفظ النظام بمحاولات الفني وتفاصيل التصعيد.

## 12.3 Escalation Timeout

إذا لم يقبل Engineer التصعيد خلال 10 دقائق:

- يتم إشعار Super Admin.
- Super Admin يقوم بالإسناد اليدوي.

إذا لم يكن Super Admin متاحًا:

- يظل Ticket في Escalation Queue.
- لا يوجد Auto Engineer Assignment.

## 12.4 Engineer Workflow

بعد قبول التصعيد يتبع Engineer:

On The Way → Started Work → Resolved/Closed.

Engineer لا يستطيع نقل التصعيد المقبول إلى Engineer آخر.

Super Admin فقط يستطيع ذلك.

## 12.5 Helper Engineer

Primary Engineer يستطيع طلب مهندس مساعد واحد فقط بعد Started Work.

القواعد:

- Primary Engineer يختار Helper Engineer.
- يتم إرسال Support Request مباشر.
- Helper يستطيع Accept أو Reject.
- عند الرفض، يستطيع Primary اختيار Engineer آخر.
- تحتفظ قاعدة البيانات بالطلبات المرفوضة.
- الحد الأقصى مهندسان إجمالًا.
- لا يسمح بمهندس ثالث.
- Helper للمساعدة فقط.
- Helper لا يستطيع تغيير Ticket Status.
- Helper لا يستطيع إغلاق Ticket.
- Primary Engineer وحده مسؤول عن Ticket ويغلقه.
- Primary يستطيع إلغاء مشاركة Helper بعد قبول الطلب/بدء المساعدة مع Reason.
- يتم تسجيل إلغاء المشاركة.
- يفقد Helper صلاحيات المشاركة بعد الإلغاء.

## 12.6 Primary Engineer Unavailability

إذا أصبح Primary Engineer غير متاح أو غادر أثناء وجود Ticket مفتوح:

- تعود مسؤولية الإسناد إلى Super Admin.
- لا يعود Ticket إلى General Queue.
- Super Admin يختار Engineer متاحًا.
- يحتفظ النظام بكل History.
- يحتفظ بالمرحلة الحالية.
- يسجل تغيير المسؤول في Audit Log.

---

# 13. Notifications

## 13.1 Notification Channels

- In-App Notification Center.
- Browser Push Notifications على PC/Mobile عند دعم المتصفح ومنح الإذن.
- Sound Alerts لـ Super Admin وEngineer وTechnician.
- يستطيع المستخدم التحكم في الصوت.
- لا Email Notifications للبلاغات.
- لا WhatsApp Notifications.
- لا SMS Notifications.
- Email يستخدم للتحقق واستعادة كلمة المرور فقط.

إذا تعذر Browser Push، يعتمد النظام على In-App Notifications.

قد يتطلب تشغيل الصوت تفاعلًا أوليًا من المستخدم بسبب قيود المتصفح.

## 13.2 Super Admin Notifications

- New Ticket.
- New Escalation.
- Transfer Request.
- Unassigned Ticket.
- Queued Ticket.
- 10-Minute Response Alert.

## 13.3 Engineer Notifications

- Escalation Queue Updates.
- Assigned Ticket Updates.
- Engineer Support Request.

## 13.4 Technician Notifications

- New Assignment.
- Ticket Updates.
- Transfer Response.

## 13.5 Reporter Notifications

- Ticket Received.
- Public Status Changes.

## 13.6 Notification Preferences

- لكل مستخدم Notification Preferences.
- الإشعارات الاختيارية مفعلة افتراضيًا.
- Mandatory Notifications لا يمكن إيقافها.
- الإشعارات المقروءة تحذف تلقائيًا بعد 30 يومًا.
- الإشعارات غير المقروءة تبقى حتى قراءتها.

Notification Center منفصل عن:

- Ticket Timeline.
- Activity Feed.
- Audit Logs.

---

# 14. Search & Ticket Tracking

## 14.1 Global Search

شريط بحث موحد للبحث عن:

- Tickets.
- Users.
- Buildings.
- Floors.
- Rooms/Locations.
- Issue Categories.

## 14.2 Ticket Search Filters

- Ticket ID.
- Reporter.
- Location.
- Issue Category.
- Date Range.
- Technician.
- Engineer.
- Status.

يدعم Multi-Filters.

## 14.3 Search Permissions

Reporter:

- يستطيع البحث عن بلاغ يخصه فقط.
- لا يرى قائمة عامة.
- لا يرى History List.

Technician:

- يستطيع رؤية البلاغات المسندة إليه فقط ضمن صلاحياته.

Engineer:

- يستطيع رؤية نطاق البلاغات المسموح له به.

Super Admin:

- يستطيع رؤية جميع البلاغات.

## 14.4 Ticket Tracking

- Ticket Tracking يتطلب Login.
- لا توجد Public Tracking Page.
- Reporter يدخل Ticket ID الخاص به بعد تسجيل الدخول.
- النظام يتحقق أن Ticket يخص Reporter الحالي.
- يعرض Public Timeline فقط.

لا تعرض للـ Reporter:

- Internal Notes.
- Internal Transfer Details.
- Internal Escalation Details.
- Private Contact Information.
- Phone Numbers الخاصة بالمستخدمين.

لا يمكن لمستخدم الاطلاع على Ticket لا يملكه بتغيير Ticket ID.

---

# 15. Dashboards & Reports

## 15.1 Super Admin Dashboard

يعرض:

- Total Tickets.
- New.
- Assigned.
- In Progress.
- Resolved.
- Closed.
- Cancelled.
- Escalated.
- Unassigned.
- Overdue.
- Technician Availability.
- Engineer Availability.
- Latest Activity.
- Tickets by Day/Week/Month.
- Tickets by Issue Category.
- Tickets by Building/Floor/Room.
- Recurring Issues.
- Average Response Time.
- Average Resolution Time.
- Priority Distribution.

## 15.2 Engineer Dashboard

- Escalation Queue.
- Assigned Tickets.
- Ordinary Ticket Reassignment.
- Buildings/QR Management.
- Technician Performance Reports.

## 15.3 Technician Dashboard

- Assigned Tickets.
- Accept Ticket.
- Update Status.
- Response Timer.
- Transfer Requests.
- Past Tickets within permissions.

## 15.4 Reporter Dashboard

- Create Ticket.
- Search/Track Ticket by ID.
- No Ticket History List.

## 15.5 Metrics

- Assigned.
- Completed.
- Pending.
- Escalated.
- Average Response Time.
- Average Resolution Time.
- Transfers.
- Overdue Start Alerts.

لا يوجد Technician Rating أو Ranking أو Score.

## 15.6 Export

- Excel Export.
- PDF Export.
- Date Range Filters.
- Column Selection.
- Data Filters.

صلاحيات التصدير:

- Reporter: بياناته المسموح بها فقط.
- Technician: البلاغات المسندة إليه فقط.
- Engineer: نطاق صلاحياته.
- Super Admin: جميع البيانات.

Audit Logs Export متاح لـ Super Admin فقط.

عملية Export نفسها يجب تسجيلها في Audit Logs.

---

# 16. Excel Import

## 16.1 Import Permissions

Super Admin:

- يستطيع استيراد جميع البيانات المعتمدة بما فيها Users.

Engineer:

- يستطيع استيراد Buildings/Floors/Rooms/Locations فقط.

Reporter وTechnician:

- لا يستطيعان الاستيراد.

## 16.2 Import Workflow

1. Upload Excel.
2. Preview.
3. Validate Required Fields.
4. Validate Formats.
5. Detect Duplicates.
6. Detect Invalid Rows.
7. Show Accepted Rows.
8. Show Rejected Rows and Reasons.
9. Ask for Confirmation.
10. Insert Valid New Rows.
11. Ignore Existing Duplicates.
12. Reject Invalid Rows.
13. Show Summary.

النتيجة تعرض:

- Inserted Count.
- Ignored Count.
- Rejected Count.

لا يتم تحديث أو حذف بيانات موجودة تلقائيًا.

يتم تسجيل كل Import Batch ونتيجته.

---

# 17. Audit Logs & Activity Feed

## 17.1 Audit Logs

- Immutable للعمليات العادية.
- لا يستطيع المستخدم العادي تعديلها أو حذفها.
- لا تحذف تلقائيًا.
- الاحتفاظ بها غير محدد المدة وفق القرار الحالي.
- تحتوي على Actor وAction وTimestamp.
- تحفظ Old/New Values عند الحاجة.

تسجل على الأقل:

- Account Creation.
- Account Changes.
- Role Changes.
- Activation/Deactivation.
- Assignment.
- Reassignment.
- Transfer.
- Escalation.
- Ticket Close/Reopen.
- Maintenance Mode.
- Import.
- Export.
- Backup.
- Restore.
- System Settings Changes.
- Successful Login/Logout.
- Failed Login Attempts.

لا تسجل كلمات المرور أو Tokens أو Secrets.

## 17.2 Activity Feed

موجز نشاط مختصر.

منفصل عن Audit Logs.

## 17.3 Ticket Timeline

تاريخ خاص بكل Ticket.

منفصل عن:

- Internal Notes.
- Activity Feed.
- Audit Logs.

---

# 18. System Administration

## 18.1 Super Admin Responsibilities

- إدارة جميع الحسابات.
- إدارة جميع البلاغات.
- إدارة Issue Categories.
- إدارة Work Schedule.
- إدارة Holidays/Closures.
- إدارة Notifications.
- إدارة Audit Logs.
- Backup/Restore.
- System Settings.
- Maintenance Mode.
- Version Management.

## 18.2 Engineer Responsibilities

- إدارة Reporter Accounts.
- إدارة Technician Accounts.
- إدارة Buildings/Floors/Locations/QR.
- إعادة توزيع Ordinary Tickets بين الفنيين.
- الاطلاع على Technician Performance Reports وفق الصلاحيات.

## 18.3 Version Management

صفحة تشمل:

- Current Version.
- Last Update.
- Historical Versions.
- Changes/Fixes.
- Release Notes.

---

# 19. Maintenance Mode

- Super Admin فقط يستطيع تفعيل أو تعطيل Maintenance Mode.
- المستخدمون العاديون يرون Maintenance Message.
- Super Admin يظل قادرًا على الدخول والإدارة.

أثناء Maintenance Mode:

- منع إنشاء Tickets جديدة.
- منع جميع Ticket Updates.
- منع Status Changes.
- السماح بعرض وتتبع Tickets الموجودة حسب Role Permissions.
- السماح لـ Super Admin بإدارة النظام.

يجب فرض Maintenance Mode على Backend/API وليس Frontend فقط.

يتم تسجيل التفعيل والإيقاف في Audit Logs.

---

# 20. Hosting & Backup

## 20.1 Target Hosting

- Vercel.
- Supabase.

هذه اختيارات مستهدفة مبدئيًا وليست اعتمادًا نهائيًا للـ Tech Stack.

يجب مراجعة الخطط المجانية والقيود الحالية قبل اعتماد التصميم النهائي.

## 20.2 Backup Strategy

- Manual Backup فقط في المرحلة الحالية.
- إلى حين توفر Private Server.
- Super Admin يستطيع تنزيل Full System Backup عند الحاجة.
- صيغة النسخة ZIP قابلة للاستعادة.
- ليست PDF فقط.

النسخة المقترحة تشمل:

- Database Data.
- Storage Files إذا وجدت.
- Metadata.
- Version Manifest.

لا تشمل:

- Plaintext Passwords.
- Secrets.
- Service Role Keys.

## 20.3 Restore Workflow

1. Upload Backup.
2. Integrity Validation.
3. Compatibility Check.
4. Preview Contents.
5. Display Backup Date/Version.
6. Explicit Confirmation.
7. Restore.
8. Audit Log Entry.

## 20.4 Supabase Auth Limitation

لا تفترض أن Supabase Auth Users أو Password Hashes قابلة للتصدير والاستعادة كجزء من نسخة قاعدة بيانات عادية.

يجب اختبار Auth Backup/Restore فعليًا على بيئة منفصلة.

إذا لم تكن الاستعادة الكاملة ممكنة، قدم بديلًا موثقًا لإعادة تهيئة الحسابات أو إعادة تعيين كلمات المرور.

كود التطبيق على GitHub/Vercel منفصل عن Database Backup.

لا تضع Service Role Secrets في Frontend أو Backup Archive.

لا تدّعِ أن Backup/Restore كامل قبل اختبار استعادة حقيقي ناجح.

---

# 21. UI/UX & Design Requirements

## 21.1 Design Reference

`DESIGN.md` ومخرجات Google Stitch هما المرجع الأساسي للتصميم المرئي.

نمط التصميم:

Modern SaaS fused with official ZNU identity.

المظهر:

- Premium Dark UI.
- Glassmorphism.
- Subtle Neon/Glow.
- Gradients.
- Advanced Data Visualization.
- Micro-interactions.
- Modern Arabic Typography.

يجب استخدام الشعار والألوان الرسمية من دليل الهوية المعتمد.

لا تخترع شعار الجامعة أو ألوانها الرسمية ولا تعدل الشعار بطريقة غير معتمدة.

## 21.2 Language & Direction

- Arabic Only.
- RTL Everywhere.
- Dark Mode.
- Light Mode.
- User-selectable Theme.
- Save User Theme Preference.

## 21.3 Responsive Design

دعم:

- Desktop.
- Tablet.
- Mobile.

## 21.4 PWA

النظام قابل للتثبيت كتطبيق PWA على الأجهزة المدعومة.

## 21.5 Browser Support

دعم الإصدارات الحديثة من:

- Chrome.
- Edge.
- Firefox.
- Safari.

## 21.6 Unified Design System

جميع الأدوار تستخدم نفس Design System.

الاختلاف يكون في:

- Navigation.
- Data.
- Actions.
- Permissions.

لا تنشئ Palette أو Components مختلفة بلا سبب.

## 21.7 Important Design Correction

أي تصميم سابق لصفحة Public Ticket Tracking أصبح ملغيًا.

كل صفحات النظام، بما فيها Ticket Tracking، تتطلب Login.

يجب تعديل Prompt الخاص بهذه الصفحة في Google Stitch أو استبعاد الصفحة العامة من التنفيذ.

---

# 22. Proposed Data Model

هذا تصور مبدئي غير نهائي، ويجب مراجعته وتطويره في ERD قبل التنفيذ.

الجداول/الكيانات المقترحة:

- users
- profiles
- roles
- user_preferences
- buildings
- floors
- locations
- workstation_contexts
- qr_codes
- issue_categories
- tickets
- ticket_issue_items
- assignments
- status_history
- public_updates
- internal_notes
- reporter_messages
- cancellation_records
- transfer_requests
- escalations
- engineer_support_requests
- notifications
- notification_preferences
- work_schedules
- exceptional_closures
- round_robin_state
- audit_logs
- activity_logs
- security_events
- import_batches
- import_rows
- export_logs
- system_settings
- maintenance_events
- release_versions
- backup_metadata

## Data Design Requirements

- UUIDs للمفاتيح الداخلية ما لم يوجد سبب فني موثق لاستخدام بديل.
- Foreign Keys.
- Proper Indexes.
- Database Constraints.
- Historical Snapshots لأسماء المواقع وأنواع الأعطال عند الحاجة.
- Atomic Ticket Number Generation.
- Transactional Duplicate Prevention.
- Atomic Round Robin Assignment.
- Atomic Escalation Claim.
- No Asset Registry.
- No Plaintext Password Storage.
- فصل Notifications عن Ticket Timeline وAudit Logs وInternal Notes.

---

# 23. Security & RLS Requirements

يجب إعداد Role/Permission Matrix مفصلة قبل التنفيذ.

## Reporter

- يرى بلاغاته فقط.
- لا يستطيع الوصول لبلاغات مستخدم آخر.
- لا يستطيع عرض قائمة تاريخية ببلاغاته.
- يستطيع تتبع بلاغه برقم البلاغ بعد Login.
- لا يرى Internal Notes.

## Technician

- يرى البلاغات المسندة إليه فقط.
- لا ينشئ بلاغات.
- لا يرى بيانات خارج صلاحياته.

## Engineer

- يرى البلاغات والتصعيدات ضمن نطاق صلاحياته.
- لا ينشئ بلاغات.
- لا يصل إلى بيانات Super Admin الخاصة.

## Super Admin

- وصول إداري كامل.

## Technical Security

- Server-side Authorization.
- Database RLS.
- IDOR Protection.
- Enumeration Protection.
- Login/Search Rate Limiting.
- Secure Session Management.
- Email Verification.
- No Secrets in Frontend.
- No Service Role Key in Client.
- No Passwords/Tokens in Logs.
- Negative RLS Tests for Every Role.

اختبر محاولات الوصول غير المصرح بها، وليس فقط الاستخدام الصحيح.

---

# 24. Acceptance Criteria & Testing

لا يعتبر النظام جاهزًا قبل اختبار المتطلبات التالية:

## 24.1 Authentication & Permissions

- Login موحد لجميع الأدوار.
- تحديد Role تلقائيًا.
- تعدد الأجهزة يعمل.
- Password Reset يبطل الجلسات القديمة.
- تعطيل الحساب يمنع الدخول.
- Technician لا ينشئ Ticket.
- Engineer لا ينشئ Ticket.
- Reporter لا يرى Ticket History List.
- Reporter لا يرى Ticket لمستخدم آخر.
- اختبار جميع الصلاحيات على Backend وRLS.

## 24.2 Ticket Management

- Ticket IDs فريدة.
- التسلسل يعاد سنويًا.
- Multi-Issue Ticket يعمل.
- Duplicate Prevention يعمل مع الطلبات المتزامنة.
- الأعطال المكررة تستبعد من البلاغ الجديد.
- إذا كانت كل الأعطال مكررة لا ينشأ Ticket.
- إلغاء Multi-Issue Ticket يلغي جميع Issue Items.
- Reporter يستطيع تعديل الوصف قبل Started Work فقط.
- Reporter يستطيع إضافة Clarification قبل Started Work فقط.
- لا يمكن إضافة Clarification بعد Started Work أو Closed.
- لا يمكن تخطي Status Workflow.
- Closed وCancelled حالتان منفصلتان.

## 24.3 Assignment

- Round Robin يحترم التوفر.
- Round Robin يحترم ساعات العمل.
- Round Robin يتوقف في العطلات.
- Outside-hours Tickets تدخل Queue.
- لا توجد Auto Assignment عند العودة من العطلة.
- Response Alert يعمل بعد 10 دقائق.
- Transfer Request لا يعيد العداد.
- إعادة الإسناد المعتمدة تبدأ عدادًا جديدًا.
- Technician لا يرفض Ticket مباشرة.

## 24.4 Escalation

- التصعيد لا يحدث قبل Started Work.
- Escalation Reason وSteps Attempted إلزاميان.
- Engineer Atomic Accept يمنع القبول المزدوج.
- 10-Minute Escalation Alert يعمل.
- Helper Engineer واحد فقط.
- Helper لا يغير الحالة ولا يغلق Ticket.
- Primary Engineer وحده يغلق Ticket.
- غياب Primary يعيد مسؤولية الإسناد إلى Super Admin.

## 24.5 Notifications & Reports

- الإشعارات تصل للأدوار الصحيحة.
- Reporter لا يرى Internal Notes.
- Read Notifications تحذف بعد 30 يومًا.
- Unread Notifications تبقى.
- Export يحترم صلاحيات كل دور.
- Export Audit Logs متاح لـ Super Admin فقط.
- Export نفسه يسجل في Audit Logs.

## 24.6 Administration & Security

- Maintenance Mode يمنع عمليات الكتابة من Backend/API.
- Excel Import Preview يعمل.
- Duplicate Rows تتجاهل.
- Invalid Rows ترفض.
- Audit Logs تسجل العمليات الحساسة.
- Backup/Restore يتم اختباره عمليًا.
- Auth Restore limitations موثقة.
- Negative RLS Tests ناجحة.
- IDOR Tests ناجحة.

---

# 25. Implementation Roadmap

هذه مراحل مقترحة، ولا يبدأ التنفيذ قبل اعتماد التحليل والـ Tech Stack.

## Phase 0 — Analysis & Approval

- مراجعة Planning.
- مراجعة DESIGN.md.
- مراجعة Google Stitch.
- حسم Open Decisions.
- Tech Stack Proposal.
- Architecture Proposal.
- ERD.
- RLS Matrix.
- Testing Plan.
- اعتماد صاحب المشروع.

## Phase 1 — Authentication & Roles

- Login/Logout.
- Account Management.
- Email Verification.
- Password Reset.
- Role-Based Permissions.
- RLS.
- Security Logs.

## Phase 2 — Buildings & QR

- Buildings.
- Floors.
- Locations.
- QR Generation.
- QR Management.
- Bulk QR PDF.
- Manual Location Selection.

## Phase 3 — Ticketing

- Ticket Creation.
- Multiple Issues.
- Duplicate Prevention.
- Ticket Numbering.
- Ticket Timeline.
- Edit Rules.
- Clarification Rules.
- Cancellation.

## Phase 4 — Technician Workflow

- Round Robin.
- Assignment.
- Status Workflow.
- Transfer Requests.
- Response Alerts.

## Phase 5 — Engineer Escalation

- Escalation Queue.
- Atomic Accept.
- Engineer Workflow.
- Helper Engineer.
- Super Admin Reassignment.

## Phase 6 — Notifications & Dashboards

- In-App Notifications.
- Browser Push.
- Sound Alerts.
- Role Dashboards.
- Global Search.
- Ticket Tracking.

## Phase 7 — Administration & Reports

- Excel Import.
- Excel/PDF Export.
- Issue Categories.
- Audit Logs.
- Maintenance Mode.
- Version Management.
- Backup/Restore.

## Phase 8 — QA & Deployment

- Functional Testing.
- Security Testing.
- RLS Testing.
- Concurrency Testing.
- Performance Testing.
- Backup/Restore Drill.
- PWA Testing.
- Responsive Testing.
- Pilot Rollout.
- Production Rollout.

---

# 26. Open Decisions — لا تفترض إجابات

النقاط التالية لم يتم حسمها، ويجب ألا يخترع فريق التطوير إجابات لها:

1. هل يستطيع Super Admin إنشاء بلاغ نيابة عن مستخدم؟ وما طريقة تحديد صاحب البلاغ الفعلي؟
2. مراجعة نهائية للخصوصية والبيانات التي يستطيع كل Role رؤيتها في كل صفحة ونتيجة بحث وتقرير.
3. هل توجد أولويات خاصة بالمباني الإدارية، أم تظل دون Priority خاصة؟
4. إعداد قائمة Issue Categories أولية واعتمادها.
5. تحديد ساعات العمل في رمضان وفترات الامتحانات.
6. تقدير Concurrent Users ومعدل البلاغات المتوقع.
7. تحديد مدة الاحتفاظ بالبلاغات والبيانات الشخصية. Audit Logs لا تحذف تلقائيًا وفق القرار الحالي.
8. تأكيد الاسم الرسمي العربي والإنجليزي للجامعة واستخدام ملفات الهوية الرسمية.
9. اعتماد Tech Stack بعد تقديم مقارنة فنية.
10. إثبات إمكانية Backup/Restore لحسابات Supabase Auth عمليًا.
11. التحقق من `Africa/Cairo` والتوقيت الصيفي DST وطريقة تخزين التواريخ.
12. تحديد مستلمي إشعار Reporter Clarification إذا لم تكن قواعد الإشعارات كافية لتحديدهم.

---

# 27. Instructions to Claude Code

عند استلام المشروع وهذه الوثيقة:

1. لا تبدأ تنفيذ التطبيق مباشرة.
2. افحص ملفات المشروع الحالية.
3. اقرأ `PROJECT_PLANNING.md` كاملًا.
4. اقرأ `DESIGN.md` وجميع ملفات التصميم.
5. افحص مخرجات Google Stitch.
6. حدد أي تعارض بين التصميم والمتطلبات الوظيفية.
7. أعد Requirements Summary.
8. قدم Tech Stack Proposal مع مقارنة البدائل.
9. وضح حدود Vercel وSupabase Free Tier والتكاليف والمخاطر.
10. قدم System Architecture.
11. قدم Database ERD.
12. قدم Role/Permission Matrix.
13. قدم RLS Plan.
14. قدم Security Plan.
15. قدم Testing Plan.
16. اعرض Open Decisions.
17. لا تفترض إجابات للنقاط المفتوحة.
18. لا تبدأ كتابة التطبيق قبل موافقة صاحب المشروع على التحليل والـ Tech Stack.
19. نفذ المشروع على مراحل صغيرة بعد الاعتماد.
20. اختبر كل مرحلة قبل الانتقال للمرحلة التالية.
21. لا تغير قرارات العمل المعتمدة دون موافقة.
22. لا تدّعِ اكتمال أي وظيفة قبل اختبارها.

---

# End of PROJECT_PLANNING.md
