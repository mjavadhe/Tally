# استقرار روی VPS عمومی — HiShot Tally

این سند مراحل بالا آوردن نسخهٔ تولیدی روی یک سرور لینوکسی (Ubuntu 22.04/24.04) با یک دامنه و HTTPS خودکار را توضیح می‌دهد. همهٔ سرویس‌ها با **یک** فایل Compose تولیدی اجرا می‌شوند و فقط Caddy روی پورت‌های 80 و 443 به اینترنت باز است؛ PostgreSQL، Redis و API روی شبکهٔ خصوصی داکر می‌مانند.

## ۰. پیش‌نیازها

- یک VPS با حداقل ۲ گیگابایت رم (۴ گیگابایت برای راحتی) و ۲۰ گیگابایت دیسک
- Docker Engine + Compose plugin
- دامنه‌ای که رکورد `A` آن به IP سرور اشاره کند (مثلاً `vote.example.com`)
- پورت‌های 80 و 443 در فایروال/پنل ابری باز باشند (Caddy برای گرفتن گواهی Let's Encrypt به هر دو نیاز دارد)
- اعتبارنامهٔ پنل پیامک (کاوه‌نگار یا ملی‌پیامک) برای ارسال کد تأیید رأی‌دهندگان

> اگر دامنه پشت Cloudflare است، برای اولین بار بهتر است حالت Proxy را خاموش (DNS only) بگذارید تا Caddy گواهی بگیرد؛ بعد از صدور گواهی می‌توانید Full (strict) را فعال کنید. برای نمایشگر سالن نیازی به ساب‌دامین جدا نیست؛ مسیر `/display/` روی همان دامنه است.

## ۱. نصب Docker (روی سرور تازه)

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git rsync
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"   # logout/login بعد از این دستور
```

فایروال:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

## ۲. انتقال کد به سرور

پروژه در حال حاضر مخزن Git ندارد؛ از سیستم خودتان (ویندوز) با `rsync` یا `scp` کپی کنید. `node_modules`، `dist`، کش‌ها و فایل‌های env توسعه را نفرستید:

```bash
# از سیستم محلی، در پوشهٔ والد پروژه
rsync -av --exclude node_modules --exclude dist --exclude .tmp-build \
  --exclude '.env' --exclude '.env.prod' --exclude '__pycache__' \
  Tally/ user@SERVER_IP:/opt/tally/
```

## ۳. تنظیم فایل محیطی تولید

```bash
cd /opt/tally
cp infra/docker/.env.prod.example infra/docker/.env.prod
chmod 600 infra/docker/.env.prod
nano infra/docker/.env.prod
```

مقادیر کلیدی:

| متغیر | توضیح |
|---|---|
| `CADDY_DOMAIN` | دامنهٔ عمومی، مثلاً `vote.example.com` |
| `CADDY_EMAIL` | ایمیل برای Let's Encrypt |
| `SECRET_KEY` / `CSRF_SECRET_KEY` | دو رشتهٔ تصادفی متفاوت، حداقل ۳۲ کاراکتر |
| `POSTGRES_PASSWORD` | رمز قوی و URL-safe (حروف/عدد/`-`/`_`) |
| `SMS_PROVIDER` | `kavenegar` یا `melipayamak` |
| `KAVENEGAR_API_KEY` / `KAVENEGAR_SENDER` | در صورت استفاده از کاوه‌نگار |
| `MELIPAYAMAK_USERNAME` / `MELIPAYAMAK_PASSWORD` / `MELIPAYAMAK_SENDER` | در صورت استفاده از ملی‌پیامک |

تولید مقادیر تصادفی:

```bash
openssl rand -hex 32   # برای SECRET_KEY (یکی دیگر برای CSRF_SECRET_KEY)
openssl rand -hex 16   # برای POSTGRES_PASSWORD
```

نکات:

- در حالت `APP_ENV=production` اگر `SMS_PROVIDER=mock` باشد برنامه عمداً بالا نمی‌آید تا کد تأیید فقط در لاگ سرور نماند. برای تست محلی حالت تولید می‌توانید موقتاً `ALLOW_MOCK_SMS_IN_PRODUCTION=true` بگذارید، ولی برای سرور عمومی هرگز این کار را نکنید.
- `APP_DEBUG` باید `false` بماند (در compose هم تحمیل می‌شود). مستندات API در تولید غیرفعال است.
- فایل `.env.prod` حاوی رمزهاست؛ آن را در جای امن نگه دارید و از آن نسخهٔ پشتیبان رمزگذاری‌شده بگیرید. هرگز آن را در پیام‌رسان یا مخزن کد نگذارید.

## ۴. ساخت و اجرای سرویس‌ها

از ریشهٔ پروژه:

```bash
docker compose --env-file infra/docker/.env.prod \
  -f infra/docker/docker-compose.prod.yml up -d --build
```

این دستور:

- `backend` را از `backend/Dockerfile` (target `production`) می‌سازد، مهاجرت‌های Alembic را اجرا می‌کند و Gunicorn را بالا می‌آورد؛
- ایمیج `caddy` را از `frontend/Dockerfile.prod` می‌سازد: هر سه اپ Vite (رأی‌دهنده، مدیر، نمایشگر) build می‌شوند و همراه Caddyfile تولیدی داخل ایمیج قرار می‌گیرند؛
- PostgreSQL و Redis را روی شبکهٔ `hishot` بالا می‌آورد؛
- Caddy را با HTTPS خودکار روی دامنه اجرا می‌کند.

وضعیت را ببینید:

```bash
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml ps
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml logs -f backend caddy
```

(می‌توانید از `make prod-up` / `make prod-logs` هم استفاده کنید؛ Makefile همین دستورها را صدا می‌زند.)

## ۵. ساخت اولین حساب مدیر و سازمان

دیتابیس تولیدی **هیچ دادهٔ دمویی ندارد**. اسکریپت `scripts/create_admin.py` فقط سازمان و حساب مدیر می‌سازد و برخلاف `seed_dev_data.py` هیچ انتخاب، رأی‌دهنده یا رأی نمونه‌ای اضافه نمی‌کند:

```bash
docker compose --env-file infra/docker/.env.prod \
  -f infra/docker/docker-compose.prod.yml exec backend \
  python scripts/create_admin.py
```

ایمیل، رمز حداقل ۱۲ کاراکتری و نام/اسلاگ سازمان را می‌پرسد. می‌توانید غیرتعاملی هم اجرا کنید:

```bash
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml exec \
  -e ADMIN_EMAIL=admin@example.com -e ADMIN_PASSWORD='...' \
  -e ADMIN_ORG_NAME='مجمع پزشکان' -e ADMIN_ORG_SLUG=main \
  backend python scripts/create_admin.py
```

- نقش پیش‌فرض `superadmin` است؛ با `--role election_admin` یا `--role observer` می‌توانید حساب‌های دیگر بسازید.
- **هرگز `scripts/seed_dev_data.py` را روی دیتابیس عمومی اجرا نکنید.** رمزهای آن عمومی و ثابت‌اند.
- برای حساب مدیر تولیدی، TOTP را فعال نکرده‌ایم چون جریان ثبت‌نام TOTP در UI وجود ندارد؛ رمز قوی و نگهداری امن آن مهم است. اگر بعداً TOTP را فعال کردید، `totp_secret` باید ثبت شود وگرنه ورود بدون کد انجام می‌شود (منطق backend فقط وقتی هم `totp_enabled` و هم `totp_secret` باشد کد می‌خواهد).

## ۶. آزمایش سلامت و آدرس‌ها

```bash
curl -fsS https://vote.example.com/health
curl -I https://vote.example.com/voter/
curl -I https://vote.example.com/admin/
curl -I https://vote.example.com/display/
```

آدرس‌ها:

| بخش | آدرس |
|---|---|
| پنل مدیریت | `https://vote.example.com/admin/` |
| اپ رأی‌دهنده | `https://vote.example.com/voter/` (اسلاگ انتخاب بعد از `/voter/` یا انتخاب از صفحهٔ ورود) |
| نمایشگر سالن | `https://vote.example.com/display/` |
| لینک نمایشگر با توکن | از پنل مدیریت، دکمهٔ «لینک نمایشگر» در صفحهٔ انتخاب‌ها؛ فرمت `/display/results/{slug}/{token}` |
| API | `https://vote.example.com/api/v1/...` (فقط از همان دامنه؛ CORS به دامنه محدود است) |

نکته دربارهٔ کوکی‌ها: در تولید کوکی‌های نشست `Secure` و روی دامنهٔ `CADDY_DOMAIN` تنظیم می‌شوند؛ بنابراین سایت باید حتماً از طریق HTTPS باز شود. کوکی مدیر (`hishot_admin_session`) از کوکی رأی‌دهنده (`hishot_session`) جداست.

## ۷. راه‌اندازی یک انتخاب واقعی (خلاصه)

1. با حساب مدیر وارد `/admin/` شوید.
2. از بخش «انتخابات» یک انتخاب جدید بسازید (عنوان، اسلاگ، قوانین: حداکثر انتخاب، تعداد برنده‌ها، رأی سفید مجاز و ...).
3. نامزدها را اضافه/مرتب کنید.
4. رأی‌دهندگان را یکی‌یکی یا با فایل Excel/CSV (ستون‌های `نام نمایشی`، `موبایل`، `وزن`، `کد ملی`) وارد کنید. وزن‌ها را قبل از باز شدن انتخاب اصلاح کنید.
5. انتخاب را «پیکربندی» و زمان‌بندی کنید یا مستقیماً «باز» کنید. تا قبل از باز شدن می‌توان تعداد نامزدها و لیست رأی‌دهندگان را تغییر داد؛ بعد از باز شدن قوانین و لیست قفل می‌شوند.
6. در صفحهٔ رأی‌دهنده با موبایل وارد شوید، کد پیامکی را بگیرید، رأی را ثبت و کد رسید را دریافت کنید. تأیید رسید عمومی است.
7. برای نمایشگر سالن یک توکن فعال بسازید و لینک آن را روی سیستم نمایشگر باز کنید. نمایش نتایج به `show_live_results` انتخاب و وضعیت آن بستگی دارد.
8. در پایان، انتخاب را «بسته» و سپس «نهایی» کنید. پس از نهایی‌سازی خروجی‌های Excel (نتایج، مشارکت، ممیزی) از بخش «خروجی‌ها» قابل دانلود است.

## ۸. پیامک: قبل از رویداد تست کنید

با `SMS_PROVIDER=kavenegar` یا `melipayamak`، یک رأی‌دهندهٔ آزمایشی با شمارهٔ واقعی خودتان اضافه کنید و جریان «دریافت کد» را یک بار روی سرور عمومی اجرا کنید. اگر پیامک نرسید:

- `docker compose ... logs backend` را ببینید (خطای provider در لاگ ثبت می‌شود)؛
- اعتبار/اعتبارنامهٔ پنل و شمارهٔ فرستنده را بررسی کنید؛
- محدودیت‌های ارسال پنل (IP سرور، الگوی پیام، شمارهٔ فرستنده) را چک کنید.

پیامک ارسالی از قالب `sms.py` ساخته می‌شود؛ اگر پنل شما نیاز به الگوی تأییدشده دارد، متن/الگو و پارامترها را با پنل هماهنگ کنید (در صورت لزوم `backend/app/services/sms.py` را برای الگوی پنل خود تنظیم کنید).

## ۹. پشتیبان‌گیری و بازیابی

پشتیبان کامل PostgreSQL به‌صورت فایل custom-format روی هاست:

```bash
mkdir -p backups
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml exec -T db \
  pg_dump -U hishot -d hishot_tally -Fc > backups/hishot_$(date +%Y%m%d_%H%M%S).dump
```

از `backups/` و فایل `.env.prod` نسخهٔ پشتیبان خارج از سرور نگه دارید. برای بازیابی (با احتیاط؛ داده‌های فعلی جداول را جایگزین می‌کند):

```bash
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml exec -T db \
  pg_restore -U hishot -d hishot_tally --clean --if-exists < backups/FILE.dump
```

> قبل از هر به‌روزرسانی یا تغییر بزرگ، یک پشتیبان تازه بگیرید. خروجی‌های Excel حاوی دادهٔ شخصی رأی‌دهندگان‌اند؛ ذخیره‌سازی و اشتراک‌گذاری آن‌ها را محدود کنید.

## ۱۰. به‌روزرسانی نسخه

```bash
cd /opt/tally
# 1) پشتیبان دیتابیس (بخش ۹)
# 2) انتقال کد جدید (rsync/scp)
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml up -d --build
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml ps
```

مهاجرت‌های Alembic هنگام بالا آمدن `backend` اجرا می‌شوند. اگر مهاجرتی شکست خورد، لاگ backend را ببینید و از پشتیبان بازیابی کنید.

## ۱۱. عیب‌یابی سریع

| نشانه | بررسی |
|---|---|
| Caddy گواهی نمی‌گیرد | DNS دامنه، باز بودن 80/443، Logs `caddy`؛ Cloudflare proxy را موقتاً DNS-only کنید |
| صفحهٔ سفید روی `/voter/` یا `/admin/` | Logs `caddy`؛ در مرورگر Console خطای 404 برای `/voter/assets/...` را چک کنید؛ مطمئن شوید ایمیج caddy از build جدید است |
| 502 روی `/api/...` | سلامت backend (`docker compose ... ps`، `curl localhost:8000/health` داخل کانتینر)؛ `CORS_ORIGINS` و `CADDY_DOMAIN` |
| ورود مدیر کار نمی‌کند | کوکی `Secure` روی HTTP ست نمی‌شود؛ حتماً HTTPS. رمز/ایمیل حساب مدیر را با اسکریپت ساخت حساب بررسی کنید |
| کد تأیید رأی‌دهنده نمی‌آید | تنظیمات SMS و لاگ backend؛ در تولید `SMS_PROVIDER=mock` ممنوع است |
| خروجی Excel خطا می‌دهد | لاگ backend؛ نسخهٔ ایمیج backend را دوباره build کنید |

## ۱۲. چک‌لیست امنیتی پیش از رویداد

- [ ] `SECRET_KEY` و `CSRF_SECRET_KEY` تولیدی و متفاوت‌اند؛ رمز دیتابیس قوی است.
- [ ] `APP_ENV=production`، `APP_DEBUG=false`، کوکی‌ها `Secure` و دامنه درست.
- [ ] فقط 80/443 عمومی است؛ 5432، 6379، 8000 و 2019 از بیرون بسته‌اند.
- [ ] SSH با کلید و غیرفعال‌کردن ورود رمز (در حد امکان)؛ به‌روزرسانی‌های امنیتی سیستم.
- [ ] `.env.prod` و پشتیبان‌ها فقط برای افراد مجاز قابل خواندن‌اند.
- [ ] حساب مدیر پیش‌فرض دمو (`admin@test.local`) روی سرور عمومی وجود ندارد.
- [ ] `seed_dev_data.py` اجرا نشده و انتخاب‌ها/رأی‌دهندگان واقعی وارد شده‌اند.
- [ ] پیامک با شمارهٔ واقعی تست شده و کد تأیید دریافت شده است.
- [ ] یک جریان کامل (ورود رأی‌دهنده → رأی → رسید → نمایشگر → خروجی) قبل از رویداد آزمایش شده است.

## ۱۳. تست محلی نسخهٔ تولیدی (اختیاری)

برای اطمینان قبل از خرید VPS می‌توانید همان ایمیج‌های تولیدی را روی سیستم خود اجرا کنید. Caddy برای `localhost` از CA داخلی استفاده می‌کند و مرورگر هشدار گواهی می‌دهد (`curl -k`):

```bash
# در infra/docker/.env.prod محلی: CADDY_DOMAIN=localhost و SMS_PROVIDER=mock + ALLOW_MOCK_SMS_IN_PRODUCTION=true
# و در صورت اشغال بودن 80/443 ابتدا استک توسعه را متوقف کنید:
docker compose -f infra/docker/docker-compose.yml down
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml up -d --build
curl -k https://localhost/health
```

سپس `/admin/`، `/voter/` و `/display/` را با `https://localhost/...` باز کنید. برای تست OTP در این حالت کد در لاگ backend (`docker compose ... logs backend`) چاپ می‌شود. بعد از تست، استک تولیدی محلی را با `down` خاموش و استک توسعه را دوباره روشن کنید. این حالت فقط برای آزمایش است و روی سرور عمومی باید `SMS_PROVIDER` واقعی و `ALLOW_MOCK_SMS_IN_PRODUCTION` خاموش باشد.
