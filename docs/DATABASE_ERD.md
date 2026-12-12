# DATABASE ERD — تصميم قاعدة البيانات

> **المرحلة:** Phase 0، تحليل فقط. هذا تصميم منطقي، والأنواع والفهارس النهائية تُكتب في الـ migrations عند التنفيذ.
> **المراجع:** Planning §22 · `ARCHITECTURE.md` · `DECISIONS_FINAL.md`
> **قواعد عامة (Planning §22):**
> - مفاتيح UUID.
> - Foreign Keys.
> - Constraints على مستوى قاعدة البيانات.
> - كل الأوقات `timestamptz`.
> - Snapshots لأسماء المواقع والفئات في البلاغات.
> - لا حذف فعلي (Hard Delete) لأي كيان مرتبط ببلاغات.
> - لا كلمات مرور في جداولنا: تحفظها Supabase Auth مشفّرة.

---

## 1. المخطط العام

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "1:1"
    PROFILES }o--o| ORG_UNITS : "الكلية/الإدارة"
    PROFILES ||--o| USER_PREFERENCES : ""
    BUILDINGS ||--o{ FLOORS : ""
    BUILDINGS }o--o| ORG_UNITS : ""
    FLOORS ||--o{ LOCATIONS : ""
    LOCATIONS ||--|| QR_CODES : ""
    LOCATIONS }o--o| PROFILES : "مستخدم محطة العمل"
    PROFILES ||--o{ TICKETS : "صاحب البلاغ"
    LOCATIONS ||--o{ TICKETS : ""
    TICKETS ||--|{ TICKET_ISSUE_ITEMS : ""
    ISSUE_CATEGORIES ||--o{ TICKET_ISSUE_ITEMS : ""
    TICKETS ||--o{ ASSIGNMENTS : ""
    TICKETS ||--o{ STATUS_HISTORY : ""
    TICKETS ||--o{ REPORTER_MESSAGES : "توضيحات"
    TICKETS ||--o{ DESCRIPTION_REVISIONS : ""
    TICKETS ||--o{ INTERNAL_NOTES : ""
    TICKETS ||--o{ TRANSFER_REQUESTS : ""
    TICKETS ||--o{ ESCALATIONS : ""
    TICKETS ||--o{ ENGINEER_SUPPORT_REQUESTS : ""
    PROFILES ||--o{ NOTIFICATIONS : ""
    NOTIFICATIONS ||--o| PUSH_OUTBOX : ""
    PROFILES ||--o{ PUSH_SUBSCRIPTIONS : ""
    PROFILES ||--o{ NOTIFICATION_PREFERENCES : ""
    NOTIFICATION_TYPES ||--o{ NOTIFICATION_PREFERENCES : ""
    PROFILES ||--o{ AUDIT_LOGS : "المنفّذ"
    IMPORT_BATCHES ||--o{ IMPORT_ROWS : ""
```

---

## 2. الأنواع المعدّدة (Enums)

| النوع | القيم |
|---|---|
| `app_role` | `reporter`، `technician`، `engineer`، `super_admin` |
| `ticket_status` | `new`، `assigned`، `accepted`، `on_the_way`، `started`، `escalated`، `eng_assigned`، `eng_on_the_way`، `eng_started`، `closed`، `cancelled` |
| `ticket_priority` | `urgent`، `normal` (OPN-01) |
| `queued_reason` | `no_technician`، `outside_hours`، `closure` |
| `building_type` | `administrative`، `educational` |
| `location_type` | `lecture_hall`، `auditorium`، `lab`، `room`، `office`، `workstation` |
| `org_unit_type` | `college`، `administration` |
| `request_status` | `pending`، `approved`، `rejected`، `cancelled` |
| `helper_status` | `pending`، `accepted`، `rejected`، `cancelled` |
| `escalation_status` | `pending`، `claimed`، `manually_assigned` |
| `assignment_method` | `round_robin`، `manual`، `transfer`، `reassignment`، `escalation_claim`، `escalation_manual` |

**ملاحظة:** الأولوية `urgent` تُحسب تلقائيًا إذا كان نوع الموقع `lecture_hall` أو `auditorium` أو `lab` (§8.6، وقرار المعامل).

---

## 3. الجداول

### 3.1 الحسابات

**`profiles`** — صف لكل مستخدم في `auth.users` (العلاقة 1:1)

| العمود | النوع | قيود وملاحظات |
|---|---|---|
| id | uuid PK | = `auth.users.id` |
| full_name | text | مطلوب. المستخدم يعدّله (OPN-07) |
| username | citext | فريد. يُولَّد تلقائيًا (§5.5)، ولا يُعدَّل (OPN-06) |
| email | citext | فريد. نسخة للعرض والبحث، والمصدر الفعلي `auth.users` |
| phone | text | اختياري |
| role | app_role | مطلوب |
| org_unit_id | uuid FK | **مطلوب لمقدم البلاغ** (CHECK)، واختياري لغيره |
| department | text | اختياري |
| is_active | boolean | افتراضي true |
| locked_until | timestamptz | القفل المؤقت |
| last_seen_at | timestamptz | يُستخدم لو اخترت التعريف (ب) في ARCH-1 |
| created_by | uuid FK | |
| created_at / updated_at | timestamptz | |

**`org_units`** — الكليات والإدارات: id، name، type، is_active

**`user_preferences`** — theme (`light`/`dark`، CON-10)، sound_enabled

**`login_attempts`** — جدول حماية، وليس سجل تدقيق

| العمود | ملاحظة |
|---|---|
| username_attempted | |
| user_id | nullable |
| ip | |
| succeeded | |
| created_at | |

فهرس على `(username_attempted, created_at)` وعلى `(ip, created_at)`.

### 3.2 المواقع

**`buildings`**: id، code (فريد، مثل `ENG`)، name، type، org_unit_id، is_active، created_at

**`floors`**: id، building_id FK، name، level، is_active
- فريد: `(building_id, name)`

**`locations`**

| العمود | ملاحظة |
|---|---|
| id | |
| floor_id FK | |
| name | |
| type | location_type |
| workstation_user_id FK | nullable. لمحطات العمل في المباني الإدارية (§6.1). **لا يظهر على الملصق** |
| is_active | الأرشفة بدل الحذف |
| created_by / created_at | |

> يغطي `workstation_contexts` المذكور في Planning §22، بدمجه في `locations` بنوع `workstation`. هذا يحقق القاعدة: "QR واحد لمحطة العمل يغطي الكمبيوتر والطابعة".

**`qr_codes`**

| العمود | ملاحظة |
|---|---|
| id | |
| location_id | FK فريد |
| code | فريد، مثل `ZNU-QR-ENG-204` (DSN-06). للعرض والطباعة |
| token | فريد. نص عشوائي غير قابل للتخمين، ويُستخدم في رابط QR `/r/{token}` |
| is_active | |
| created_at | |

> الرابط والـ code **لا يتغيران عند تعديل اسم الموقع** (§6.4).

### 3.3 فئات الأعطال

**`issue_categories`**: id، name (فريد)، is_active، sort_order، created_at
- لا حذف لفئة مرتبطة ببلاغات (FK بـ `RESTRICT`).

### 3.4 البلاغات

**`ticket_counters`**: year (PK)، last_seq

**`tickets`**

| العمود | ملاحظة |
|---|---|
| id | uuid PK |
| ticket_number | فريد، مثل `ZNU-2026-000125` |
| year / seq | فريد `(year, seq)` |
| reporter_id FK | صاحب البلاغ |
| created_by_id FK | = reporter_id، أو المشرف عند الإنشاء نيابةً (OPN-03) |
| location_id FK | |
| building_name_snap / floor_name_snap / location_name_snap | Snapshots |
| priority | ticket_priority |
| priority_changed_by / priority_reason | OPN-02 |
| description | اختياري (§6.2) |
| status | ticket_status |
| queued_reason | nullable (TEC-06) |
| assigned_technician_id FK | |
| primary_engineer_id FK | |
| assigned_at | بداية عداد الاستجابة |
| response_alert_sent_at | |
| accepted_at / on_the_way_at / started_at | |
| closed_at / closed_by | |
| cancelled_at / cancelled_by / cancel_reason | يغطي `cancellation_records` (§9) |
| reopened_count | |
| created_at / updated_at | |

**القيود:**
- `cancel_reason` مطلوب إذا كانت الحالة `cancelled`.
- الحالات التي تتطلب `assigned_technician_id` تفرضها الدالة.

**الفهارس:** `(status)`، `(assigned_technician_id, status)`، `(primary_engineer_id)`، `(reporter_id)`، `(location_id)`، `(created_at)`.

**`ticket_issue_items`**

| العمود | ملاحظة |
|---|---|
| id | |
| ticket_id FK | |
| category_id FK | |
| category_name_snap | |
| location_id | نسخة من البلاغ، لفهرس منع التكرار |
| is_open | |

- فريد: `(ticket_id, category_id)`.
- **فريد جزئي:** `(location_id, category_id) WHERE is_open`. هذا هو قلب منع التكرار (§8.5).

**`assignments`** — تاريخ كل إسناد

| العمود | ملاحظة |
|---|---|
| id، ticket_id | |
| assignee_id | |
| assignee_role | technician أو engineer |
| method | assignment_method |
| assigned_by | null = النظام |
| assigned_at | |
| ended_at | |
| end_reason | |

**`status_history`** — ticket_id، from_status، to_status، actor_id، is_override، reason، created_at

**`reporter_messages`** — التوضيحات (§8.8): ticket_id، author_id، body، created_at

**`description_revisions`** — ticket_id، old_description، new_description، edited_by، created_at (CON-09)

**`internal_notes`** — ticket_id، author_id، body، created_at. **لا يراها مقدم البلاغ أبدًا**

> **الخط الزمني العام للمبلّغ** = View تجمع المصادر التالية بصياغة مقدم البلاغ (DSN-04)، بدون أي تفاصيل داخلية:
> - `status_history`، مع إخفاء حالات التصعيد.
> - `reporter_messages`.
> - `description_revisions`.
>
> يغطي `public_updates` المذكور في Planning §22.

**`transfer_requests`**

| العمود | ملاحظة |
|---|---|
| id، ticket_id | |
| requested_by | الفني |
| reason | |
| status | request_status |
| decided_by | |
| decision_reason | |
| new_technician_id | |
| created_at / decided_at | |

- فريد جزئي: طلب `pending` واحد لكل بلاغ.

**`escalations`**

| العمود | ملاحظة |
|---|---|
| id، ticket_id | |
| escalated_by | |
| reason / steps_attempted / results | NOT NULL |
| status | escalation_status |
| engineer_id | |
| claimed_at | |
| alert_sent_at | |
| created_at | |

**`engineer_support_requests`**

| العمود | ملاحظة |
|---|---|
| id، ticket_id | |
| primary_engineer_id | |
| helper_engineer_id | |
| status | helper_status |
| cancel_reason | مطلوب عند الإلغاء |
| created_at / responded_at / cancelled_at | |

- **فريد جزئي:** طلب واحد `pending` أو `accepted` لكل بلاغ. هذا يضمن الحد الأقصى: مساعد واحد = مهندسان (§12.5).

### 3.5 الإشعارات

**`notification_types`** — كتالوج ثابت

| العمود | ملاحظة |
|---|---|
| code | PK |
| name_ar | |
| roles | app_role[] |
| is_mandatory_for | app_role[] |

**`notification_preferences`** — user_id، type_code، enabled
- PK: `(user_id, type_code)`

**`notifications`** — id، user_id، type_code، title، body، ticket_id، is_read، read_at، created_at
- فهرس: `(user_id, is_read, created_at)`

**`push_subscriptions`** — id، user_id، endpoint (فريد)، p256dh، auth، user_agent، created_at

**`push_outbox`** — id، notification_id، attempts، sent_at، last_error

### 3.6 الدوام والتوزيع

**`work_schedule`** — weekday (0–6)، is_working، start_time، end_time
- البيانات الافتراضية: السبت–الخميس 09:00–15:00.

**`schedule_periods`** — الفترات الاستثنائية (OPN-18)

| العمود | ملاحظة |
|---|---|
| id | |
| name | مثل "رمضان 2027" |
| start_date / end_date | |
| start_time / end_time | |
| created_by | |

- قيد: لا تتداخل الفترات.

**`closures`** — الإجازات والإغلاقات (§11.3): id، name، start_date، end_date، created_by

**`round_robin_state`** — صف واحد: last_technician_id، updated_at

### 3.7 الإدارة والسجلات

**`audit_logs`** — **إضافة فقط (Append-only)**: trigger يمنع أي UPDATE أو DELETE

| العمود | ملاحظة |
|---|---|
| id | bigint |
| actor_id | |
| action | |
| entity_type / entity_id | |
| old_values / new_values | jsonb |
| ip | |
| user_agent | |
| created_at | |

يشمل كل ما في §17.1، مع الأنواع التالية:

| النوع | يغطي في Planning §22 |
|---|---|
| التصدير `export` | `export_logs` |
| وضع الصيانة `maintenance_on/off` | `maintenance_events` |
| تعديلات الملف الشخصي | Profile Audit |
| محاولات الدخول الفاشلة | `security_events` |

**`activity_logs`** — موجز النشاط (§17.2): actor_id، summary، ticket_id، created_at

**`import_batches`**

| العمود | ملاحظة |
|---|---|
| id | |
| entity_type | users / buildings / floors / locations / org_units |
| file_name | |
| uploaded_by | |
| status | preview / confirmed / cancelled |
| inserted_count / ignored_count / rejected_count | |
| created_at / confirmed_at | |

**`import_rows`** — batch_id، row_number، raw (jsonb)، result (accepted / duplicate / rejected)، reason

**`system_settings`** — key (PK)، value (jsonb)، updated_by، updated_at
- مثال: `maintenance_mode`، `maintenance_message`.

**`release_versions`** — version، released_at، changes، notes (OPN-11: للمشرف فقط)

**`backup_metadata`** — id، type (auto/manual)، file_name، checksum، schema_version، size_bytes، created_by، created_at، restored_at

---

## 4. مقابلة قائمة Planning §22 بهذا التصميم

| في Planning | هنا |
|---|---|
| users، profiles، roles | `auth.users` + `profiles` + enum `app_role` |
| user_preferences | ✅ |
| buildings، floors، locations | ✅ |
| workstation_contexts | مدمج في `locations` (نوع `workstation`) |
| qr_codes | ✅ |
| issue_categories | ✅ |
| tickets، ticket_issue_items | ✅ |
| assignments | ✅ |
| status_history | ✅ |
| public_updates | View فوق `status_history` + `reporter_messages` + `description_revisions` |
| internal_notes | ✅ |
| reporter_messages | ✅ |
| cancellation_records | أعمدة في `tickets` |
| transfer_requests | ✅ |
| escalations | ✅ |
| engineer_support_requests | ✅ |
| notifications | ✅ |
| notification_preferences | ✅ + `notification_types` |
| work_schedules | `work_schedule` + `schedule_periods` (OPN-18) |
| exceptional_closures | `closures` |
| round_robin_state | ✅ |
| audit_logs | ✅ |
| activity_logs | ✅ |
| security_events | `login_attempts` + `audit_logs` |
| import_batches، import_rows | ✅ |
| export_logs | `audit_logs` (action = export) |
| system_settings | ✅ |
| maintenance_events | `audit_logs` |
| release_versions | ✅ |
| backup_metadata | ✅ |
| **إضافات** | `org_units`، `ticket_counters`، `description_revisions`، `notification_types`، `push_subscriptions`، `push_outbox`، `login_attempts`، `schedule_periods` |

---

## 5. ملاحظات على الحجم والأداء
- **أكبر الجداول نموًا:** `audit_logs` و`status_history` و`notifications`، والأخير ثابت تقريبًا بسبب حذف المقروء.
- **فهارس `audit_logs`:** `(created_at)` و`(entity_type, entity_id)` و`(actor_id)`. عند تجاوز ملايين الصفوف، يمكن تقسيمه (Partitioning) بالسنة دون تغيير في التطبيق.
- **البحث الشامل (§14.1):**
  - فهارس `pg_trgm` على الأسماء، لدعم البحث الجزئي بالعربي.
  - البحث برقم البلاغ عبر الفهرس الفريد.
