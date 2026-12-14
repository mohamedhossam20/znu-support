# دليل التشغيل على السيرفر (Phase 8ب)

> كيف يُركَّب النظام على سيرفر الجامعة، وكيف يُنشر إصدار جديد، وكيف تُؤخذ النسخ الاحتياطية وتُسترجع، وماذا تفعل عند التنبيه.
> المرجع: `ARCHITECTURE.md` §2 و§10 و§11، `SECURITY_PLAN.md` §2 و§3، والقرارات DEP-01 وDEP-02 وDEP-03 في `DECISIONS_FINAL.md`.
> كل ما هنا جُرِّب كاملًا على جهاز التطوير كأنه السيرفر (القسم 9).

## 1. الصورة العامة

```
الإنترنت ──► nginx (80/443 فقط) ──► web (Next.js)
                     │                   │
                     └─ /realtime/v1/ ──► kong ──► realtime ─┐
                                          │                  ├─► db (PostgreSQL)
                         web/worker ─────► kong ──► auth/rest ┘
```

| الخدمة | الصورة | ملاحظات |
|---|---|---|
| `nginx` | `nginx:1.29-alpine` | الباب الوحيد. TLS، رؤوس الأمان، حد الطلبات، `X-Real-IP` |
| `web` | `ghcr.io/mohamedhossam20/znu-support-web:<commit>` | التطبيق |
| `worker` | `ghcr.io/mohamedhossam20/znu-support-worker:<commit>` | يرسل إشعارات Web Push، وفيه سكربت أول مشرف |
| `kong`, `auth`, `rest`, `realtime`, `db` | Supabase | نفس إصدارات البيئة المحلية التي جرت عليها كل الاختبارات |
| `uptime-kuma` | `louislam/uptime-kuma:2` | المراقبة، على `127.0.0.1:3001` فقط |
| `certbot` | `certbot/certbot` | تجديد الشهادة (`--profile tls`) |
| `studio`, `meta` | Supabase Studio | لا تعمل إلا بـ `--profile tools`، على `127.0.0.1:54323` |

كل ما يخص السيرفر (الدومين، المفاتيح، SMTP، مفتاح النسخ) في `deploy/.env` فقط: صلاحية 600، وخارج git. صور التطبيق عامة (DEP-03) ولا تحمل أي سر؛ CI يتحقق من ذلك في كل بناء.

## 2. ما يلزم قبل البدء

1. **السيرفر:** Ubuntu 24.04 (أو ما يماثله)، 4 GB RAM على الأقل (8 أفضل)، 40 GB قرص. الدخول بمفتاح SSH فقط، وكلمات السر القديمة مغيّرة.
2. **الدومين:** يشير (سجل A) إلى عنوان السيرفر، والمنفذان 80 و443 مفتوحان من الخارج.
3. **البريد:** بيانات SMTP لإرسال روابط التفعيل واستعادة كلمة السر والتنبيهات.
4. **NAS:** مجلد مشترك مركّب على السيرفر (مثل `/mnt/nas/znu-backups`) يستطيع المستخدم الكتابة فيه.
5. **مفتاح age:** يُنشأ **على جهاز آخر غير السيرفر** (`age-keygen -o znu-backup.key`). المفتاح العام (`age1...`) فقط يُكتب في `.env`. المفتاح الخاص يُحفظ في مكانين آمنين خارج السيرفر؛ بدونه لا يمكن فتح أي نسخة.
6. **Telegram:** بوت (من BotFather) ورقم المحادثة التي تصلها التنبيهات.

## 3. التركيب أول مرة

```bash
# على السيرفر، كمستخدم عادي في مجموعة docker
sudo apt install -y docker.io docker-compose-v2 git age curl openssl
sudo mkdir -p /opt/znu && sudo chown "$USER" /opt/znu
git clone https://github.com/mohamedhossam20/znu-support /opt/znu/app
cd /opt/znu/app && git checkout <commit الإصدار>

deploy/scripts/new-env.sh          # ينشئ deploy/.env بمفاتيح عشوائية جديدة (لا يطبع أي مفتاح)
nano deploy/.env                   # املأ السطور المكتوب عليها FILL IN
```

**مهم:** انسخ `BACKUP_ENCRYPTION_KEY` من `deploy/.env` إلى مكان آمن خارج السيرفر. هو مفتاح النسخ التي يأخذها المشرف من داخل النظام (`/admin/backup`)، ولا تُسترجع بدونه.

```bash
deploy/scripts/init-tls.sh <بريد لتنبيهات Let's Encrypt>   # أول شهادة (المنفذ 80 يجب أن يكون فارغًا)
deploy/scripts/deploy.sh <commit>                          # يشغّل كل شيء ويطبّق الـ migrations
docker compose --project-directory deploy --profile tls up -d certbot
sudo deploy/scripts/install-cron.sh                        # النسخ اليومي والمراقبة
```

**أول مشرف عام** (مرة واحدة). كلمة السر تُكتب ولا تظهر، ولا تُحفظ في سجل الأوامر:

```bash
read -r -s -p "Password: " SEED_ADMIN_PASSWORD; echo; export SEED_ADMIN_PASSWORD
docker compose --project-directory deploy run --rm \
  -e SEED_ADMIN_EMAIL=<البريد> -e SEED_ADMIN_USERNAME=<اسم الدخول> -e SEED_ADMIN_NAME="<الاسم>" \
  -e SEED_ADMIN_PASSWORD worker node scripts/seed-admin.mts
unset SEED_ADMIN_PASSWORD
```

**المراقبة (Uptime Kuma):** افتح نفقًا `ssh -L 3001:127.0.0.1:3001 <السيرفر>` ثم `http://localhost:3001`، وأنشئ حساب المدير، ثم:

| المراقب | النوع | الإعداد |
|---|---|---|
| الموقع | HTTP(s) | `https://<الدومين>/api/health`، كل 60 ثانية، يتوقع الكلمة `"ok":true` |
| الشهادة | (نفس المراقب) | فعّل "Certificate Expiry Notification" |
| النسخة اليومية | Push | فترة 26 ساعة؛ انسخ رابطه إلى `BACKUP_HEARTBEAT_URL` في `.env` |

وفي Settings → Notifications أضف Telegram (التوكن ورقم المحادثة) وSMTP (نفس بيانات البريد)، وفعّلهما على كل المراقبين (DEP-02).

## 4. نشر إصدار جديد

**تلقائيًا (DEP-04):** ارفع على `main` وخلاص. GitHub Actions يختبر كل شيء، ولو نجح يبني الصورتين ويرفعهما على GHCR. السيرفر يبص كل دقيقتين (`auto-update.sh` من الـ cron)، وأول ما يلاقي صور الـ commit الجديد ينشره بـ `deploy.sh`. يعني التحديث يوصل السيرفر بعد ما CI يخلص بدقيقتين تقريبًا (CI نفسه حوالي 8 دقايق).
- commit فشل في الاختبارات: صوره لا تُبنى، فلا يُنشر أبدًا، والسيرفر يستنى الـ commit اللي بعده.
- إصدار فشل فحص الصحة بعد النشر: يرجع للسابق ويرسل تنبيهًا، ولا يحاول هو تاني (`deploy/.failed-release`). الـ commit التالي يُجرَّب عادي.
- السجل: `/var/log/znu/deploy.log`.
- لا باب مفتوح على السيرفر، ولا أسرار له على GitHub: السيرفر بيقرا المستودع والصور العامة بس.

**يدويًا** (لإصدار معين، أو لو التحديث التلقائي متوقف):

```bash
cd /opt/znu/app && git fetch && git checkout --detach <commit>
deploy/scripts/deploy.sh <commit>
```

ما يفعله `deploy.sh` بالترتيب:
1. يسحب صورتي الإصدار.
2. يأخذ نسخة احتياطية مشفّرة إلى الـ NAS (`pre-deploy`).
3. يطبّق الـ migrations الجديدة فقط، كل واحدة في معاملة (transaction) واحدة. لو فشلت واحدة لا يُطبَّق منها شيء ويتوقف النشر.
4. يعيد تشغيل التطبيق ويعيد تحميل إعداد nginx.
5. يفحص `/api/health` عبر nginx. لو فشل يرجع للصور السابقة ويرسل تنبيهًا.
6. يسجّل الإصدار في صفحة "الإصدارات".

**الرجوع لإصدار سابق:** `deploy/scripts/deploy.sh <commit السابق>`. لو الإصدار الجديد غيّر قاعدة البيانات بشكل لا يعمل معه القديم، استرجع نسخة `pre-deploy` (القسم 6) ثم انشر القديم.

## 5. النسخ الاحتياطي (DEP-01)

- **يوميًا 02:30:** `backup.sh` يأخذ القاعدة كاملة (ومعها حسابات الدخول)، ويضغطها ويشفّرها بـ age أثناء الكتابة، فلا يلمس القرص أي شيء غير مشفّر. تذهب إلى `NAS_DIR/daily`.
- **الاحتفاظ:** 14 يومية، و8 أسبوعية (كل جمعة)، و12 شهرية (أول الشهر).
- مع كل نسخة ملف `.sha256`، ونبضة لـ Uptime Kuma. لو فشلت النسخة يصل تنبيه فورًا، ولو لم تصل نبضة خلال 26 ساعة يصل تنبيه أيضًا.
- لا تحتوي النسخة جداول Realtime الداخلية (رسائل مؤقتة يعيد Realtime بناءها).
- هذه غير النسخ التي يأخذها المشرف من داخل النظام (`/admin/backup`، IMP-07). الاثنتان مكمّلتان لبعض.

## 6. الاسترجاع

**تمرين شهري (لا يلمس القاعدة الحية):**
```bash
deploy/scripts/restore-check.sh <ملف .dump.age> <ملف المفتاح الخاص>
```
يفك النسخة في قاعدة مؤقتة بجانب الحية، ويقارن أعداد المستخدمين والبلاغات وسجل التدقيق وإصدار القاعدة، ثم يحذفها. الأخطاء المتعلقة بـ `pg_cron` متوقعة هنا (الامتداد لا يعمل إلا في القاعدة الرئيسية). **احذف ملف المفتاح الخاص من السيرفر بعد التمرين.**

**استرجاع فعلي (كارثة، أو التراجع عن إصدار):**
```bash
deploy/scripts/restore-full.sh <ملف .dump.age> <ملف المفتاح الخاص>
deploy/scripts/deploy.sh <commit الإصدار المطلوب>
```
- يطلب كتابة الدومين للتأكيد، لأن كل ما كُتب بعد النسخة يضيع.
- يوقف التطبيق، ويسترجع في معاملة واحدة: لو فشل تبقى القاعدة كما كانت.
- على **سيرفر جديد:** ركّب كما في القسم 3 حتى `init-tls.sh`، ثم `restore-full.sh`، ثم `deploy.sh`. يمكن أن تكون مفاتيح `.env` جديدة (الجلسات القديمة تنتهي فقط)، **ما عدا** `BACKUP_ENCRYPTION_KEY`: انسخه من مكانه الآمن، وإلا لن تفتح نسخ `/admin/backup` القديمة.

## 7. عند التنبيه

| التنبيه | ماذا تفعل |
|---|---|
| الموقع لا يرد | `docker compose --project-directory deploy ps` ثم `logs --tail 100 <الخدمة>`. غالبًا `docker compose ... up -d` يكفي |
| القرص 80% | `docker system df`، ثم `docker image prune -a` (الصور القديمة)، وراجع `/var/log/znu` |
| فشل النسخة اليومية | `tail -50 /var/log/znu/backup.log`. غالبًا الـ NAS غير مركّب (`mount`)، ثم شغّل `deploy/scripts/backup.sh` يدويًا |
| لم تصل نبضة النسخة | الـ cron نفسه لا يعمل: `cat /etc/cron.d/znu`، `systemctl status cron` |
| الشهادة تنتهي خلال 14 يومًا | `docker compose ... --profile tls logs certbot`. المنفذ 80 يجب أن يصل لـ `/.well-known/acme-challenge/` |
| قاعدة البيانات متوقفة | `docker compose ... logs db`. لا تحذف volume `znu_db-data` أبدًا |

## 8. الأمان على السيرفر (SECURITY_PLAN §3)

- `ufw`: اسمح بـ 22 (من شبكة الجامعة فقط إن أمكن) و80 و443، وامنع الباقي.
- SSH: `PasswordAuthentication no` و`PermitRootLogin no`.
- `deploy/.env` صلاحيته 600 (السكربتات ترفض العمل غير ذلك).
- Studio وUptime Kuma على `127.0.0.1` فقط، عبر نفق SSH.
- سجلات Docker محدودة (20 MB × 5 لكل خدمة)، وسجلات السكربتات تدور أسبوعيًا.
- **Content-Security-Policy:** تسمح بالسكربتات من نفس الموقع فقط، مع `'unsafe-inline'` لأن Next.js يكتب بيانات الصفحة كسكربتات داخلية. الحل الأقوى (nonce لكل طلب) يجعل كل صفحة تُبنى عند كل طلب ويلغي الهيكل الجاهز للصفحات، وهو قرار مؤجل للمراجعة.

## 9. التجربة على جهاز التطوير (كأنه السيرفر)

جُرّب كل ما سبق على ويندوز بـ Docker Desktop. الدومين `znu.localhost` بشهادة موقّعة ذاتيًا، والـ NAS مجلد مؤقت، ونُسخ مفتاح age للتجربة فقط:

| الخطوة | النتيجة |
|---|---|
| `deploy.sh` على قاعدة فارغة | كل الخدمات healthy، 13 migration |
| رؤوس الأمان | HSTS وCSP وX-Frame-Options وnosniff وReferrer-Policy وPermissions-Policy، كل رأس مرة واحدة |
| المسارات الداخلية | `/auth/v1` و`/rest/v1` = 404، `/realtime/v1/api/tenants` = 403، دومين آخر = لا يرد، HTTP → HTTPS |
| اختبارات المتصفح عبر nginx وHTTPS | 32/32، ومنها الإشعار الفوري عبر `wss` |
| `backup.sh` | 651 KB مشفّرة (رأس age، لا نص مقروء) + sha256 |
| `restore-check.sh` | الأعداد مطابقة للقاعدة الحية |
| حذف القاعدة كلها ثم `restore-full.sh` | رجع 27 مستخدمًا و2 بلاغ و3 مهام مجدولة، والملكيات صحيحة، ثم 32/32 مرة أخرى |
| `monitor.sh` | تنبيه القرص مرة واحدة دون تكرار، وفحص الشهادة، وبريد التنبيه وصل (Mailpit) |

أعطال وجدتها التجربة وأُصلحت قبل السيرفر:
1. `roles.sql` الرسمي يوقف تهيئة القاعدة مع إصدار الصورة المستخدم (دور غير موجود). استُبدل بنسخة تتخطى الأدوار غير الموجودة.
2. الـ migrations تحتاج جداول خدمة الدخول، فصار `deploy.sh` يشغّلها قبلها.
3. حد nginx على صفحات الدخول كان يحسب الـ prefetch التلقائي لروابط الصفحة، فيحظر مستخدمًا عاديًا. صار يحسب الإرسال (POST) فقط.
4. النسخة كانت بلا ملكيات الجداول، فبعد الاسترجاع الكامل تتعطل ترقيات خدمة الدخول. صارت تحفظ الملكيات.
5. جداول Realtime المقسّمة تفشل في الاسترجاع الكامل. صارت مستبعدة من النسخة ومن الاسترجاع.

**لإعادة التجربة:** صورتان محليتان بوسم `trial`، و`deploy/.env` بـ `DOMAIN=znu.localhost`، وشهادة ذاتية في `deploy/certs/live/znu.localhost/`، ثم `SKIP_PULL=1 ZNU_SKIP_MODE_CHECK=1 INSECURE_TLS=1 deploy/scripts/deploy.sh trial`. ولاختبارات المتصفح: `E2E_BASE_URL=https://znu.localhost E2E_IGNORE_HTTPS_ERRORS=1` مع فتح Kong على `127.0.0.1` لملف الاختبار فقط. اختبار A6 يُشغَّل وحده في الآخر، لأن nginx يتجاهل عنوان IP المزيّف (وهذا هو الصحيح) فيحظر عنوان الجهاز كله 10 دقائق.
