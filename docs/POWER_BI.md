# راهنمای کامل اتصال Microsoft Power BI به سامانه ارزیابی ریسک‌های بهداشت حرفه‌ای (PetroHRA)

این مستند شامل روش‌های رسمی اتصال **Microsoft Power BI Desktop** و **Power BI Service / Gateway** به داده‌های تحلیلی نرمال‌شده سامانه PetroHRA، مدل‌سازی Star Schema، فرمول‌های DAX استاندارد، تنظیم تقویم شمسی و پیاده‌سازی امنیت سطح سطر (RLS) به تفکیک مجتمع است.

---

## ۱. روش‌های اتصال به داده‌ها

سامانه PetroHRA دو روش استاندارد و فقط‌خواندنی (Read-Only) برای اتصال Power BI فراهم می‌کند:

### روش اول: اتصال مستقیم به پایگاه داده PostgreSQL (از طریق SQL Viewها)

در این روش، Power BI مستقیماً به Viewهای تحلیلی رابطه‌ای متصل می‌شود و نیازی به خواندن JSON خام کاربرگ‌ها ندارد:

| نام View در PostgreSQL | نقش در مدل ستاره‌ای | توضیح |
| :--- | :--- | :--- |
| `vw_dim_org` | دایمنشن سازمان و مشاغل (`DimOrg`) | سلسله‌مراتب مجتمع، واحد، شغل، رنگ مجتمع (`complex_theme_color`)، کد `SEG` و تعداد نفرات |
| `vw_fact_risk` | جدول واقعیت ارزیابی ریسک (`FactRisk`) | آخرین نسخه (`version`) ارزیابی COHRA هر شغل به ازای هر عامل زیان‌آور (۵ دسته) |
| `vw_fact_actions` | جدول واقعیت اقدامات اصلاحی (`FactActions`) | اقدامات اصلاحی و کنترلی متصل به شغل و عامل زیان‌آور به‌همراه وضعیت تأخیر (`status`, `is_overdue`) |
| `vw_dim_date` | دایمنشن تقویم شمسی/میلادی (`DimDate`) | جدول تقویم ۱۰ ساله (`۲۰۲۲` تا `۲۰۳۱`) با معادل دقیق شمسی، نام ماه فارسی و فصل |
| `vw_fact_training_courses` | جدول دوره‌های آموزشی (`FactTraining`) | دوره‌های آموزشی مورد نیاز استخراج‌شده از کاربرگ‌های COHRA |

#### مراحل اتصال در Power BI Desktop:
1. در حالت استقرار شبکه‌ای با PostgreSQL مرکزی، متغیر محیطی `DATABASE_URL` در سرور تنظیم شده است (`postgres://user:pass@host:5432/petrohra`). *(نکته: در حالت پیش‌فرض لوکال بدون `DATABASE_URL`، پایگاه داده به‌صورت توکار در پوشه `data/postgres_local/` اجرا می‌شود و برای اتصال مستقیم Power BI از شبکه، یا باید سرویس را به یک PostgreSQL مرکزی متصل کنید یا از **روش دوم: اتصال Web API** استفاده نمایید.)*
2. در Power BI Desktop مسیر زیر را انتخاب کنید:
   `Get Data` ← `Database` ← `PostgreSQL database`
3. نام سرور (`Host:Port`) و نام Database را وارد کرده و با یک کاربر **دارای دسترسی فقط‌خواندنی (`SELECT` روی Viewهای `vw_*`)** وارد شوید.
4. چهار View اصلی `vw_dim_org`، `vw_fact_risk`، `vw_fact_actions` و `vw_dim_date` (و در صورت نیاز `vw_fact_training_courses`) را انتخاب و **Load** کنید.
5. برای سرعت بالا در محاسبات DAX و پشتیبانی کامل از Sort-by-Column تقویم شمسی، حالت **Import** (با زمان‌بندی بروزرسانی ساعتی/روزانه در Gateway) نسبت به DirectQuery توصیه می‌شود.

---

### روش دوم: اتصال امن Web REST API با توکن ثابت و دریافت افزایشی (`updated_since`)

چهار مسیر فقط‌خواندنی (`GET`) برای دریافت مستقیم داده‌ها در فرمت **CSV (UTF-8 با BOM)** و **JSON** روی سرور فعال هستند:

| مسیر Endpoint | معادل View | نام جدول پیشنهادی در Power BI |
| :--- | :--- | :--- |
| `/api/bi/dim-org` | `vw_dim_org` | `vw_dim_org` |
| `/api/bi/fact-risk` | `vw_fact_risk` | `vw_fact_risk` |
| `/api/bi/fact-actions` | `vw_fact_actions` | `vw_fact_actions` |
| `/api/bi/dim-date` | `vw_dim_date` | `vw_dim_date` |

#### الف) ساخت و ابطال توکن ثابت در تنظیمات مدیر:
1. با حساب **مدیر ارشد سیستم (Admin)** وارد سامانه شوید.
2. به بخش **مدیریت کاربران و نقش‌ها** ← تب **«۴. توکن‌های اتصال Power BI»** بروید.
3. یک نام توصیفی (مثلاً `Power BI Gateway - تولید`) وارد کرده و دکمه **«ایجاد توکن جدید»** را بزنید.
4. توکن تولیدشده (با پیشوند `pbi_...`) **فقط یک‌بار** نمایش داده می‌شود؛ آن را کپی کنید. (در سرور صرفاً هش `SHA-256` توکن ذخیره می‌شود و هر زمان از همان جدول قابل **ابطال فوری** است.)

#### ب) پارامترهای Query String و هدر احراز هویت:
- **هدر مجاز احراز هویت (یکی از سه هدر زیر):**
  - `X-BI-Token: pbi_...` *(پیشنهادی برای Power Query)*
  - `X-API-Key: pbi_...`
  - `Authorization: Bearer pbi_...`
- **خروجی CSV (UTF-8 با BOM):** `?format=csv` (یا هدر `Accept: text/csv`)
- **خروجی JSON:** `?format=json` (پیش‌فرض) — ساختار خروجی: `{ "view": "...", "count": ..., "updatedSince": ..., "generatedAt": "...", "data": [...] }`
- **دریافت افزایشی (Incremental Refresh):** پارامتر `?updated_since=` با فرمت ISO-8601 (مانند `2026-11-01T00:00:00Z`) یا تاریخ میلادی/شمسی (`2026-11-01` یا `1405/08/10`). تنها رکوردهایی که `updated_at >= updated_since` دارند بازگردانده می‌شوند.

#### ج) کد آماده Power Query (M) برای اتصال CSV با BOM و هدر توکن:
در Power BI Desktop مسیر `Get Data` ← `Blank Query` ← `Advanced Editor` را باز کنید و کد زیر را جای‌گذاری نمایید *(در حالت Authentication گزینه **Anonymous** را انتخاب کنید زیرا توکن در هدر `X-BI-Token` ارسال می‌شود)*:

```powerquery
let
    BaseUrl = "https://YOUR_SERVER_DOMAIN",
    BiToken = "pbi_REPLACE_WITH_YOUR_ADMIN_TOKEN",
    // برای بارگذاری کامل، مقدار null و برای دریافت افزایشی تاریخ ISO بدهید:
    UpdatedSince = null, // مثال: "2026-11-01T00:00:00Z"
    QueryParams = if UpdatedSince <> null
        then [format = "csv", updated_since = UpdatedSince]
        else [format = "csv"],
    Source = Web.Contents(
        BaseUrl,
        [
            RelativePath = "api/bi/fact-risk",
            Query = QueryParams,
            Headers = [#"X-BI-Token" = BiToken]
        ]
    ),
    CsvTable = Csv.Document(
        Source,
        [Delimiter = ",", Encoding = 65001, QuoteStyle = QuoteStyle.Csv]
    ),
    PromotedHeaders = Table.PromoteHeaders(CsvTable, [PromoteAllScalars = true])
in
    PromotedHeaders
```

#### د) کد آماده Power Query (M) برای اتصال JSON:
```powerquery
let
    BaseUrl = "https://YOUR_SERVER_DOMAIN",
    BiToken = "pbi_REPLACE_WITH_YOUR_ADMIN_TOKEN",
    Source = Json.Document(
        Web.Contents(
            BaseUrl,
            [
                RelativePath = "api/bi/fact-risk",
                Query = [format = "json"],
                Headers = [#"X-BI-Token" = BiToken]
            ]
        )
    ),
    DataList = Source[data],
    AsTable = Table.FromList(DataList, Splitter.SplitByNothing(), null, null, ExtraValues.Error),
    Expanded = if Table.IsEmpty(AsTable) then AsTable else Table.ExpandRecordColumn(
        AsTable,
        "Column1",
        Record.FieldNames(AsTable{0}[Column1])
    )
in
    Expanded
```

> **نکته برای Power BI Service Incremental Refresh:**
> در Power Query می‌توانید دو پارامتر `RangeStart` و `RangeEnd` (نوع `Date/Time`) بسازید، مقدار `DateTime.ToText(RangeStart, "yyyy-MM-ddTHH:mm:ssZ")` را به `updated_since` پاس دهید و سپس در Power BI فیلتر `updated_at >= RangeStart` و `updated_at < RangeEnd` را روی ستون `updated_at` اعمال کنید. (فقط برای جدول ابعاد `vw_dim_org` و `vw_dim_date` توصیه می‌شود همیشه به‌صورت Full Refresh بارگذاری شوند تا هیچ کلید ابعادی حذف نشود.)

---

## ۲. نمودار روابط بین جدول‌ها (Star Schema)

مدل پیشنهادی از نوع **ستاره‌ای (Star Schema)** است که در آن دایمنشن‌ها در بالا و جدول‌های واقعیت در پایین قرار می‌گیرند و جهت فیلتر همیشه **یک‌طرفه (Single)** از دایمنشن به واقعیت است:

```text
+-----------------------------------+           +-----------------------------------+
|          vw_dim_org               |           |           vw_dim_date             |
| (PK) job_id                       |           | (PK) date_key                     |
|      complex_id, complex_name     |           |      jalali_date, jalali_year     |
|      complex_theme_color          |           |      jalali_month,                |
|      unit_id, unit_name           |           |      jalali_month_name_fa         |
|      job_title, worker_count      |           |      jalali_season_number,        |
|      seg_code, shift_pattern      |           |      jalali_season_fa             |
+-----------------+-----------------+           +---------+---------------+---------+
                  | 1                                     | 1             | 1
                  | (Single)                              | (Active)      | (Inactive /
                  +-------------------+-------------------+               | USERELATIONSHIP)
                  |                   |                                   |
                  v *                 v *                                 v *
+-----------------------------------+           +-----------------------------------+
|          vw_fact_risk             |           |         vw_fact_actions           |
| (PK) factor_result_id             |           | (PK) action_id                    |
| (FK) job_id ──────────────────────┼───────────┼─► vw_dim_org[job_id]              |
| (FK) assessment_date ─────────────┼───────────┼─► vw_dim_date[date_key]           |
|      assessment_version           |           | (FK) due_date ────────────────────┼─► vw_dim_date[date_key]
|      category, factor_key         |           | (FK) factor_result_id (اختیاری)   |
|      measured_value, oel, al      |           |      responsible_party            |
|      initial_score,               |           |      status (open|in_progress|      |
|      initial_level_rank (1..4)    |           |             done|overdue)         |
|      residual_score,              |           |      is_overdue, overdue_days     |
|      residual_level_rank (1..4)   |           |      risk_reduction_percent       |
|      exposure_to_oel_ratio        |           |      complex_id, unit_id          |
+-----------------------------------+           +-----------------------------------+
```

### جدول مشخصات دقیق کلیدها و رابطه‌ها:

| جدول مبدا (One / Dimension) | ستون کلید اصلی (PK) | جدول مقصد (Many / Fact) | ستون کلید خارجی (FK) | کاردینالیتی | جهت فیلتر (Cross-Filter) | وضعیت رابطه |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `vw_dim_org` | `job_id` | `vw_fact_risk` | `job_id` | `1 : *` | `Single` (`vw_dim_org` ← `vw_fact_risk`) | **Active** |
| `vw_dim_org` | `job_id` | `vw_fact_actions` | `job_id` | `1 : *` | `Single` (`vw_dim_org` ← `vw_fact_actions`) | **Active** |
| `vw_dim_date` | `date_key` | `vw_fact_risk` | `assessment_date` | `1 : *` | `Single` (`vw_dim_date` ← `vw_fact_risk`) | **Active** |
| `vw_dim_date` | `date_key` | `vw_fact_actions` | `due_date` | `1 : *` | `Single` (`vw_dim_date` ← `vw_fact_actions`) | **Active** |
| `vw_dim_date` | `date_key` | `vw_fact_actions` | `DATE(created_at)` | `1 : *` | `Single` | **Inactive** (با `USERELATIONSHIP`) |

> **نکته کلیدی درباره `vw_fact_actions`:** برخی اقدامات اصلاحی کلان سازمان ممکن است مستقیماً به یک شغل خاص متصل نباشند (`job_id = NULL`). Power BI این موارد را در Visualها در گروه `(Blank)` نمایش می‌دهد. برای فیلتر کردن گزارش‌های اقدامات اصلاحی بر اساس مجتمع، می‌توانید در صورت خالی بودن `job_id` از ستون `vw_fact_actions[complex_id]` یا اسلایسر `vw_dim_org[complex_name]` استفاده کنید.

---

## ۳. تقویم شمسی و تنظیمات `vw_dim_date`

جدول `vw_dim_date` تقویم روزانه شمسی و میلادی را به‌صورت از پیش محاسبه‌شده در اختیار Power BI قرار می‌دهد:

| نام ستون | نوع داده | نمونه مقدار | کاربرد |
| :--- | :--- | :--- | :--- |
| `date_key` | `Date` | `2026-11-21` | کلید یکتای ارتباط با `assessment_date` و `due_date` |
| `jalali_date` | `Text` | `1405/08/30` | نمایش تاریخ کامل شمسی در جدول‌ها و Tooltip |
| `jalali_year` | `Whole Number` | `1405` | اسلایسر و محور سال شمسی |
| `jalali_month` | `Whole Number` | `8` | عدد ماه شمسی (`1` تا `12`) برای مرتب‌سازی صحیح |
| `jalali_month_name_fa` | `Text` | `آبان` | برچسب فارسی ماه در نمودارهای روند |
| `jalali_season_number` | `Whole Number` | `3` | شماره فصل (`1` تا `4`) برای مرتب‌سازی |
| `jalali_season_fa` | `Text` | `پاییز` | برچسب فارسی فصل (`بهار`، `تابستان`، `پاییز`، `زمستان`) |
| `jalali_year_month` | `Text` | `1405/08` | محور ترکیبی سال-ماه شمسی (در نمودارهای روند چندساله) |

### تنظیمات اجباری در Power BI Desktop (Tab: Data / Model View):
1. روی جدول `vw_dim_date` راست‌کلیک کرده و **Mark as date table** را بزنید و ستون `date_key` را به‌عنوان **Date column** انتخاب کنید.
2. **مرتب‌سازی صحیح ماه‌های فارسی (Sort by Column):** اگر ستون `jalali_month_name_fa` را روی محور X بگذارید، به صورت حروف الفبا (`آبان`، `آذر`، `اردیبهشت`...) مرتب می‌شود! برای اصلاح:
   - ستون `jalali_month_name_fa` را انتخاب کنید ← در ریبون بالا **Sort by column** ← ستون `jalali_month` را انتخاب کنید.
   - ستون `jalali_season_fa` را انتخاب کنید ← **Sort by column** ← ستون `jalali_season_number` را انتخاب کنید.
3. برای نمایش صحیح تاریخ در اسلایسرها بدون بهم‌ریختگی تاریخ میلادی و شمسی، همیشه از ستون‌های `jalali_year`، `jalali_season_fa`، `jalali_month_name_fa` و `jalali_year_month` روی محورهای بصری استفاده نمایید.

---

## ۴. فهرست اندازه‌های DAX پیشنهادی

تمام اندازه‌های زیر را می‌توانید داخل یک جدول اختصاصی به نام `_Measures` تعریف کنید:

### ۱) پوشش ارزیابی (`Assessment Coverage %`)
نسبت مشاغل دارای حداقل یک کاربرگ COHRA ثبت‌شده به کل مشاغل سازمانی:

```dax
Total Jobs =
DISTINCTCOUNT ( vw_dim_org[job_id] )

Assessed Jobs =
DISTINCTCOUNT ( vw_fact_risk[job_id] )

Assessment Coverage % =
VAR _Total = [Total Jobs]
VAR _Assessed = [Assessed Jobs]
RETURN
    DIVIDE ( _Assessed, _Total, 0 )
```
*(فرمت نمایشی: `0.0%`)*

---

### ۲) تعداد ریسک خیلی بالا (`Very High Risk Count`)
شمارش عوامل دارای تراز ریسک اولیه «خیلی بالا» (`initial_level_rank = 4`):

```dax
Very High Risk Count =
CALCULATE (
    COUNTROWS ( vw_fact_risk ),
    vw_fact_risk[initial_level_rank] = 4
)
```

---

### ۳) میانگین ریسک وزندار با نفرات (`Worker-Weighted Risk Index`)
ابتدا میانگین امتیاز ریسک اولیه هر شغل محاسبه می‌شود، سپس در تعداد شاغلان آن شغل (`worker_count`) ضرب و بر مجموع شاغلان مشاغل ارزیابی‌شده تقسیم می‌گردد (مطابق منطق داشبورد مدیریتی سرور):

```dax
Worker-Weighted Risk Index =
VAR _JobTable =
    SUMMARIZE (
        vw_fact_risk,
        vw_fact_risk[job_id],
        "JobWorkers", MAX ( vw_fact_risk[worker_count] ),
        "JobAvgInitScore",
            AVERAGEX (
                vw_fact_risk,
                COALESCE ( vw_fact_risk[initial_score], vw_fact_risk[initial_level_rank] )
            )
    )
VAR _TotalWeightedLoad =
    SUMX ( _JobTable, [JobAvgInitScore] * [JobWorkers] )
VAR _TotalWorkers =
    SUMX ( _JobTable, [JobWorkers] )
RETURN
    DIVIDE ( _TotalWeightedLoad, _TotalWorkers, 0 )
```
*(فرمت نمایشی: `0.00`)*

---

### ۴) درصد کاهش ریسک (`Risk Reduction %`)
میزان کاهش تجمیعی امتیاز ریسک پس از اجرای کنترل‌های مهندسی/مدیریتی (فقط برای ردیف‌هایی که هر دو امتیاز اولیه و باقیمانده ثبت شده‌اند):

```dax
Risk Reduction % =
VAR _FilteredRows =
    FILTER (
        vw_fact_risk,
        NOT ISBLANK ( vw_fact_risk[initial_score] )
            && vw_fact_risk[initial_score] > 0
            && NOT ISBLANK ( vw_fact_risk[residual_score] )
    )
VAR _SumInitial =
    SUMX ( _FilteredRows, vw_fact_risk[initial_score] )
VAR _SumResidual =
    SUMX ( _FilteredRows, vw_fact_risk[residual_score] )
RETURN
    DIVIDE ( _SumInitial - _SumResidual, _SumInitial, 0 )
```
*(فرمت نمایشی: `0.0%`)*

---

### ۵) تعداد اقدام تأخیردار (`Overdue Actions Count`)
تعداد اقدامات اصلاحی باز که تاریخ سررسید آن‌ها (`due_date`) گذشته یا وضعیت `overdue` دارند:

```dax
Overdue Actions Count =
CALCULATE (
    COUNTROWS ( vw_fact_actions ),
    vw_fact_actions[status] = "overdue"
)
```

---

### ۶) نسبت مواجهه به OEL و تعداد نفرات فراتر از حد مجاز
اندازه اول میانگین نسبت مواجهه اندازه‌گیری‌شده به حد مجاز شغلی (`measured_value / oel`) و اندازه دوم مجموع شاغلان در معرض مواجهه بالاتر از `OEL` (`ratio > 1`) بدون شمارش تکراری شغل را برمی‌گرداند:

```dax
Exposure-to-OEL Ratio =
AVERAGE ( vw_fact_risk[exposure_to_oel_ratio] )

Workers Above OEL =
VAR _ExceedingJobs =
    SUMMARIZE (
        FILTER (
            vw_fact_risk,
            NOT ISBLANK ( vw_fact_risk[exposure_to_oel_ratio] )
                && vw_fact_risk[exposure_to_oel_ratio] > 1
        ),
        vw_fact_risk[job_id],
        "WorkersInJob", MAX ( vw_fact_risk[worker_count] )
    )
RETURN
    SUMX ( _ExceedingJobs, [WorkersInJob] )
```
*(فرمت نمایشی `Exposure-to-OEL Ratio`: `0.00` — مقدار بزرگ‌تر از `1.00` به معنی عبور از حد مجاز شغلی است.)*

---

## ۵. تعریف Row-Level Security (RLS) بر اساس مجتمع

برای اینکه مدیر یا کارشناس HSE هر مجتمع (مانند `آب‌نیرو`، `کیمیا`، `بسپاران`، `فرآورش ۱` و...) هنگام مشاهده گزارش در Power BI فقط داده‌های مجتمع خود را ببیند، دو روش استاندارد وجود دارد:

### الف) RLS ایستا (Static Roles به ازای هر مجتمع)
1. در Power BI Desktop به منوی **Modeling** ← **Manage Roles** بروید.
2. روی **Create** کلیک کرده و یک نقش مثلاً با نام `Complex_Kimia` بسازید.
3. جدول **`vw_dim_org`** را انتخاب کرده و فیلتر DAX زیر را وارد کنید *(توصیه می‌شود روی `complex_id` یا `complex_name` اعمال شود تا با یک رابطه Single-direction هم `vw_fact_risk` و هم `vw_fact_actions` به‌صورت خودکار فیلتر شوند)*:

```dax
[complex_name] = "کیمیا"
```
*(یا با شناسه ثابت مجتمع: `[complex_id] = "EXP-COMP-KIMIA"`)*

4. با گزینه **Modeling ← View as** نقش ساخته شده را تست کنید و پس از Publish در Power BI Service (بخش `Dataset Settings → Security`) ایمیل کاربران هر مجتمع را به نقش متناظر اضافه کنید.

---

### ب) RLS پویا (Dynamic RLS با جدول نگاشت ایمیل کاربران ← مجتمع)
اگر تعداد مجتمع‌ها یا کاربران زیاد است، به‌جای ساخت نقش جدا برای هر مجتمع، یک جدول کمکی `UserComplexAccess` (شامل ستون‌های `user_email` و `complex_id`) وارد مدل کنید:

1. در **Manage Roles** فقط **یک نقش** به نام `ComplexScopedViewer` بسازید.
2. یک رابطه `1:*` (یا پل امنیتی `Enable security filter in both directions`) بین `UserComplexAccess[complex_id]` و `vw_dim_org[complex_id]` برقرار کنید، یا مستقیماً روی `vw_dim_org` شرط DAX زیر را بنویسید:

```dax
vw_dim_org[complex_id] IN
CALCULATETABLE (
    VALUES ( UserComplexAccess[complex_id] ),
    LOWER ( UserComplexAccess[user_email] ) = LOWER ( USERPRINCIPALNAME () )
)
```

> **تذکر مهم درباره `vw_fact_actions` در RLS:**
> از آنجا که برخی اقدامات اصلاحی کلان ممکن است `job_id = NULL` داشته باشند (بنابراین از طریق رابطه `vw_dim_org[job_id]` به مجتمع متصل نشده باشند)، در صورت نیاز به نمایش اقدامات بدون شغل برای ادمین کل، یک نقش جداگانه `Executive_All_Complexes` بدون هیچ فیلتر DAX تعریف کنید؛ و برای مدیران مجتمع‌ها رابطه با `vw_dim_org[job_id]` فقط اقدامات مربوط به مشاغل همان مجتمع را نمایش خواهد داد.
