# استقرار بایتی‌چت روی cPanel (Node.js + MySQL)

این راهنما برای بالا آوردن نسخهٔ نهایی بایتی‌چت روی هاست cPanel با دامنهٔ
`chat.bytea-code.ir` است.

---

## ۱) دیتابیس MySQL را بساز

1. در cPanel وارد **MySQL® Databases** شو.
2. یک دیتابیس بساز، مثلاً `bytea_chat`.
3. یک کاربر بساز (مثلاً `bytea_chat_user`) و رمز قوی بده.
4. کاربر را به دیتابیس اضافه کن و **ALL PRIVILEGES** را تیک بزن.
5. اسم دیتابیس کامل معمولاً `{account}_bytea_chat` است — همان را در `.env` بگذار.

## ۲) فایل‌ها را آپلود کن

1. از پوشهٔ `chat/` (همین پوشه) این موارد را آپلود کن:
   - `server/` (کل پوشه)
   - `public/` (کل پوشه)
   - `package.json`
   - `package-lock.json`
   - `.env.example` (به‌عنوان الگو؛ فایل واقعی `.env` را در قدم ۴ می‌سازی)
2. **هرگز این موارد را آپلود نکن:**
   - `.env` (کلیدها!) — در قدم ۴ به‌جایش متغیرهای محیطی را در خود cPanel می‌گذاری
   - `node_modules/`
   - `bytea-chat.db` و فایل‌های `*.db*`
   - پوشهٔ قدیمی `chat-test/` (کلید sandbase داخلش است)

   اگر از git استفاده می‌کنی: `.gitignore` ریشه همین کارها را انجام می‌دهد.

## ۳) اپ Node.js را بساز

1. در cPanel وارد **Setup Node.js App** (یا Setup Node.js Selector).
2. **CREATE APPLICATION** را بزن:
   - Node.js version: نسخهٔ ۲۰ یا بالاتر (ترجیحاً ۲۲+)
   - Application root: پوشه‌ای که فایل‌ها را آپلود کردی، مثلاً `chat`
   - Application URL: `https://chat.bytea-code.ir` (یا `bytea-code.ir/chat` اگر زیرمسیر است)
   - Application startup file: `server/index.mjs`
   - **Application name:** `bytea-chat`
3. ذخیره کن — cPanel خودش `npm install` را اجرا می‌کند (اگر نه، از ترمینال cPanel `npm install` بزن).

## ۴) متغیرهای محیطی (Environment Variables)

در صفحهٔ همان اپ Node.js بخش **Environment Variables** را باز کن و این‌ها را اضافه کن
(مقدارها را از `.env.example` و اطلاعات خودت پر کن):

| کلید | مقدار |
|---|---|
| `PORT` | بگذار خالی باشد — cPanel پورت خودش را می‌دهد |
| `JWT_SECRET` | یک رشتهٔ تصادفی بلند (مثلاً از `openssl rand -hex 32`) |
| `COOKIE_SECURE` | `true` (چون https داریم) |
| `DB_DRIVER` | `mysql` |
| `DB_HOST` | `localhost` |
| `DB_PORT` | `3306` |
| `DB_USER` | نام کاربر دیتابیس |
| `DB_PASSWORD` | رمز دیتابیس |
| `DB_NAME` | اسم کامل دیتابیس |
| `AI_BASE_URL` | `https://api.sandbase.ai/v1` |
| `AI_API_KEY` | کلید sandbase |
| `AI_MODEL` | `deepseek/deepseek-v4-flash` |
| `MAIL_MODE` | `smtp` |
| `SMTP_HOST` | `smtp-relay.brevo.com` |
| `SMTP_PORT` | `587` |
| `SMTP_USER` | `bc8375001@smtp-brevo.com` |
| `SMTP_PASS` | کلید SMTP برِو |
| `SMTP_FROM` | مثلاً `bytea-chat <bc8375001@smtp-brevo.com>` |
| `GOOGLE_CLIENT_ID` | Client ID گوگل |
| `GOOGLE_CLIENT_SECRET` | Client Secret گوگل |
| `GOOGLE_REDIRECT_URI` | `https://chat.bytea-code.ir/auth/google/callback` |

## ۴-ب) متغیرهای ورود اعضا (سایت اصلی)

ورود اعضای سایت اصلی حالا از طریق همین بکند انجام می‌شود (`/member/*`) —
این دو را هم در Environment Variables بگذار تا صفحهٔ `/auth/` کار کند:

| کلید | مقدار |
|---|---|
| `SUPABASE_URL` | `https://srfrzrdfeuprjfzsklxi.supabase.co` |
| `SUPABASE_ANON_KEY` | کلید publishable سوپابیس |

نکته: تا این اپ Node بالا نیاید، صفحهٔ ورود اعضای bytea-code.ir آماده نمی‌شود
(بکند `/member/config` را به صفحهٔ ورود می‌دهد). CORS فقط برای دامنهٔ سایت باز است.

## ۴-پ) ساختار آدرس‌های تمیز (Clean URLs)

سایت الان این مسیرها را در **ریشه** دارد (بدون `.html`):
`/frontend/` — `/backend/` — `/algorithms/` — `/devops/` — `/videos/` —
`/auth/` — `/studio/` — `/view/` — `/articles/<مسیر>/<عنوان>/` — `/templates/<مسیر>/<عنوان>/`

آدرس‌های قدیمی (`/app/tracks/...html` و `/app/auth/auth.html`) به‌صورت
صفحهٔ ریدایرکت خودکار به آدرس جدید می‌روند. هنگام آپلود روی GitHub Pages،
**کل پوشه‌های ریشه** (frontend، articles، templates، auth، studio، view، videos، app و index.html) را بگذار.

## ۵) گوگل لاگین را برای دامنهٔ واقعی تنظیم کن

در [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials):

1. همان OAuth Client را باز کن (که قبلاً ساختی).
2. در **Authorized redirect URIs** این را هم اضافه کن (اگر نیست):
   `https://chat.bytea-code.ir/auth/google/callback`
3. در **OAuth consent screen**، اپ را از Testing به **In production** ببر (Publish) تا همه بتوانند وارد شوند.
4. ذخیره کن.

## ۵) ایمیل کد یک‌بارمصرف سایت اصلی (Supabase → Brevo)

کد OTP ورود اعضا را **سوپابیس** می‌فرستد، نه بکند چت. سرویس پیش‌فرض ایمیل
سوپابیس محدود است (چند ایمیل در ساعت) و اغلب به اسپم می‌رود. برای ارسال
مطمئن، SMTP شخصی را در پنل سوپابیس فعال کن:

1. [dashboard.supabase.com](https://dashboard.supabase.com) → پروژهٔ بایتی
2. **Project Settings → Authentication → SMTP settings**
3. Enable SMTP را روشن کن و این مقادیر برِو را وارد کن:
   - Host: `smtp-relay.brevo.com`
   - Port: `587`
   - Username: `bc8375001@smtp-brevo.com`
   - Password: کلید SMTP برِو (همان `xsmtpsib-...`)
   - Sender email: ایمیلی که در برِو تأیید شده (مثلاً `contact@bytea-code.ir`)
   - Sender name: `بایتی`
4. Save و بعد **Send test email** را بزن.
5. در همان بخش Authentication → **Email templates → Magic Link / OTP** متن و
   عنوان فارسی را اگر خواستی ویرایش کن.

> اگر دامنهٔ bytea-code.ir را هنوز در برِو تأیید نکرده‌ای: در برِو
> **Senders/Domains → Add domain** و رکوردهای DKIM/SPF را در DNS دامنه بگذار؛
> وگرنه ایمیل‌ها اسپمی می‌شوند.

## ۶) اجرا

- در **Setup Node.js App**، دکمهٔ **RESTART** (یا Stop/Start) را بزن.
- اگر جواب نداد، در صفحهٔ اپ روی **Run JS script** یا از ترمینال:
  `cd ~/chat && node server/index.mjs` و لاگ را ببین.
- تست: `https://chat.bytea-code.ir` باز شود؛ ثبت‌نام با ایمیل (کد بیاید)، ورود، چت، تاریخچه.

## ۷) نکات

- جدول‌ها هنگام اولین اجرا خودکار ساخته می‌شوند (initSchema).
- اگر خطای `EADDRINUSE` دیدی یعنی دو نمونه روشن شده — فقط یکی را نگه دار.
- لاگ‌ها را از **Setup Node.js App → Logs** ببین.
- به کاربران فقط آدرس دامنه را بده؛ هیچ‌وقت `.env` یا `server/` را در معرض مرورگر نگذار
  (Express فقط `public/` را سرو می‌کند، پس `server/` در دسترس نیست).
