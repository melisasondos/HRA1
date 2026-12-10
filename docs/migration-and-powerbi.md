# مستندات مهاجرت پایگاه داده رابطه‌ای، گزارش‌گیری مدیریتی و اتصال Power BI

این سند ساختار جداول نرمال‌شده ارزیابی ریسک بهداشت حرفه‌ای (COHRA)، نحوه اتصال به PostgreSQL واقعی یا PGlite، اجرای مهاجرت idempotent و تعریف نقش دسترسی فقط‌خواندنی (Read-Only) برای اتصال Power BI را شرح می‌دهد.

---

## ۱. تنظیم اتصال پایگاه داده (`DATABASE_URL` و `PGlite`)

سامانه به صورت خودکار از متغیر محیطی `DATABASE_URL` پیروی می‌کند:

- **PostgreSQL واقعی (محیط عملیاتی / هلدینگ):**
  در فایل `.env` یا متغیرهای محیطی سرور مقدار `DATABASE_URL` را تنظیم کنید:
  ```env
  DATABASE_URL=postgresql://petro_app:STRONG_PASSWORD@127.0.0.1:5432/petro_hra_bipc
  ```
- **حالت پیش‌فرض (`PGlite` لوکال روی دیسک سرور):**
  اگر `DATABASE_URL` تعریف نشده باشد، سامانه بدون نیاز به سرویس خارجی از `PGlite` در مسیر `data/postgres_local` استفاده می‌کند.

---

## ۲. جداول نرمال‌شده و Viewهای گزارش‌گیری

### جداول اصلی
- `risk_levels`: جدول مرجع سطوح ریسک با رتبه عددی (`4=خیلی بالا / Very High`، `3=متوسط / Moderate`، `2=پایین / Low`، `1=ناچیز / Negligible`) و کد رنگ.
- `exposure_complexes`, `exposure_units`, `exposure_jobs`: ابعاد ساختار سازمانی (مجتمع ← واحد ← شغل، SEG، تعداد نفرات و الگوی کار).
- `risk_assessments`: سرصفحه نسخه‌دار ارزیابی هر شغل. هر ذخیره کاربرگ در سرور یک رکورد با `version` جدید می‌سازد و نسخه‌های قبلی هرگز بازنویسی نمی‌شوند.
- `risk_factor_results`: یک ردیف برای هر عامل زیان‌آور پنج‌گانه در هر نسخه ارزیابی با فیلدهای استانداردشده (`measured_value`, `oel`, `al`, `initial_level_rank`, `residual_level_rank`, `hazard_code`, `hazard_group`).
- `corrective_actions`: اقدامات اصلاحی توسعه یافته با `job_id`, `factor_result_id`, `due_date`, `completed_at` و وضعیت استاندارد (`open`, `in_progress`, `done`, `overdue`).
- `dim_date`: جدول تقویم میلادی و شمسی.

### Viewهای فقط‌خواندنی (Power BI)
- `vw_dim_org`: دایمنشن مجتمع، واحد، شغل، SEG، تعداد نفرات و الگوی شیفت.
- `vw_fact_risk`: آخرین نسخه ارزیابی هر شغل به تفکیک هر عامل، شامل `exposure_to_oel_ratio` و `risk_reduction_percent`.
- `vw_fact_actions`: اقدامات اصلاحی به همراه اطلاعات مجتمع/واحد/شغل و ستون محاسباتی `overdue_days`.
- `vw_dim_date`: تقویم شمسی شامل سال، ماه، فصل و نام ماه فارسی.

---

## ۳. اجرای اسکریپت مهاجرت (Idempotent)

برای انتقال کاربرگ‌های COHRA موجود (`ExposureJobItem.cohraWorksheet`) و اقدامات اصلاحی به جداول رابطه‌ای:

```bash
npx tsx scripts/migrate-cohra-to-relational.ts
```

ویژگی‌های این اسکریپت:
- **کاملاً Idempotent:** بر پایه `source_hash` و کلید یکتای `(job_id, version)` عمل می‌کند؛ اجرای چندباره بدون ایجاد هیچ ردیف تکراری انجام می‌شود.
- **راستی‌آزمایی خودکار:** در پایان اجرا، تعداد کاربرگ‌های موجود را با تعداد مشاغل ثبت‌شده در `risk_assessments` و تعداد کل عوامل نرمال‌شده تطبیق می‌دهد.

---

## ۴. ایجاد نقش فقط‌خواندنی (Read-Only BI Role) در PostgreSQL برای Power BI

برای اتصال امن Power BI به PostgreSQL واقعی، هرگز از کاربر اصلی سامانه استفاده نکنید. دستورات زیر را با کاربر `postgres` (Superuser) روی دیتابیس مقصد اجرا کنید:

```sql
-- ۱) ایجاد نقش/کاربر اختصاصی Power BI با رمز عبور قوی
CREATE ROLE powerbi_reader WITH
  LOGIN
  PASSWORD 'CHANGE_THIS_BI_STRONG_PASSWORD'
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  NOINHERIT
  NOREPLICATION;

-- ۲) محدود کردن اتصال صرفاً به دیتابیس سامانه
REVOKE ALL ON DATABASE petro_hra_bipc FROM PUBLIC;
GRANT CONNECT ON DATABASE petro_hra_bipc TO powerbi_reader;

-- ۳) اعطای دسترسی خواندن فقط روی Viewهای گزارش‌گیری و جداول مرجع
GRANT USAGE ON SCHEMA public TO powerbi_reader;

GRANT SELECT ON
  public.vw_dim_org,
  public.vw_fact_risk,
  public.vw_fact_actions,
  public.vw_dim_date,
  public.risk_levels
TO powerbi_reader;

-- (اختیاری) در صورت نیاز تحلیلگران BI به تاریخچه تمام نسخه‌های ارزیابی:
GRANT SELECT ON
  public.risk_assessments,
  public.risk_factor_results,
  public.exposure_complexes,
  public.exposure_units,
  public.exposure_jobs,
  public.corrective_actions
TO powerbi_reader;

-- ۴) اطمینان از نداشتن هیچ‌گونه دسترسی نوشتن، ویرایش یا حذف
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM powerbi_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM powerbi_reader;
```

### نکات اتصال در Power BI Desktop
1. گزینه **Get Data → PostgreSQL database** را انتخاب کنید.
2. آدرس سرور و نام دیتابیس (`petro_hra_bipc`) را وارد کرده و با نام کاربری `powerbi_reader` متصل شوید.
3. در Navigator، تنها ۴ View تحلیلی (`vw_dim_org`, `vw_fact_risk`, `vw_fact_actions`, `vw_dim_date`) و جدول `risk_levels` را بارگذاری کنید.
4. روابط مدل ستاره‌ای (Star Schema) در Power BI:
   - `vw_fact_risk[job_id]` → `vw_dim_org[job_id]` (`Many-to-One`)
   - `vw_fact_risk[assessment_date]` → `vw_dim_date[date_key]` (`Many-to-One`)
   - `vw_fact_risk[initial_level_rank]` → `risk_levels[rank]` (`Many-to-One`)
   - `vw_fact_actions[job_id]` → `vw_dim_org[job_id]` (`Many-to-One`)
   - `vw_fact_actions[due_date]` → `vw_dim_date[date_key]` (`Many-to-One`)
