import crypto from 'crypto';
import { executeSql, type SqlParam, type SqlRunner } from '../db/index.ts';

export type JobChangeEntityType = 'job' | 'activity' | 'exposure' | 'risk_result';

export type JobChangeEventType =
  | 'baseline_snapshot'
  | 'job_created'
  | 'job_title_changed'
  | 'job_headcount_changed'
  | 'job_status_changed'
  | 'job_updated'
  | 'job_merged'
  | 'job_deleted'
  | 'activity_added'
  | 'activity_updated'
  | 'activity_deleted'
  | 'exposure_added'
  | 'exposure_updated'
  | 'exposure_deleted'
  | 'risk_recalculated'
  | 'risk_superseded';

export type JobChangeSource =
  | 'manual'
  | 'excel_import'
  | 'pdf_import'
  | 'review_queue'
  | 'job_merge'
  | 'oel_fix'
  | 'rollback'
  | 'initial_migration'
  | 'recalculate'
  | 'risk_dedup'
  | 'system';

export const JOB_CHANGE_EVENT_LABELS_FA: Record<JobChangeEventType, string> = {
  baseline_snapshot: 'وضعیت اولیه شناسنامه',
  job_created: 'شغل ساخته شد',
  job_title_changed: 'عنوان شغل تغییر کرد',
  job_headcount_changed: 'تعداد نفرات تغییر کرد',
  job_status_changed: 'وضعیت شغل تغییر کرد',
  job_updated: 'مشخصات شغل ویرایش شد',
  job_merged: 'ادغام شغل',
  job_deleted: 'شغل حذف شد',
  activity_added: 'فعالیت اضافه شد',
  activity_updated: 'فعالیت ویرایش شد',
  activity_deleted: 'فعالیت حذف شد',
  exposure_added: 'مواجهه اضافه شد',
  exposure_updated: 'مواجهه تغییر کرد',
  exposure_deleted: 'مواجهه حذف شد',
  risk_recalculated: 'بازمحاسبه ریسک',
  risk_superseded: 'جایگزینی ردیف ریسک',
};

export const JOB_CHANGE_SOURCE_LABELS_FA: Record<JobChangeSource, string> = {
  manual: 'دستی',
  excel_import: 'ایمپورت فایل',
  pdf_import: 'ایمپورت PDF',
  review_queue: 'صف بازبینی',
  job_merge: 'ادغام شغل',
  oel_fix: 'اصلاح OEL',
  rollback: 'بازگردانی',
  initial_migration: 'مهاجرت اولیه',
  recalculate: 'بازمحاسبه',
  risk_dedup: 'جایگزینی ریسک',
  system: 'سیستم',
};

export const JOB_CHANGE_ENTITY_LABELS_FA: Record<JobChangeEntityType, string> = {
  job: 'شغل',
  activity: 'فعالیت',
  exposure: 'مواجهه',
  risk_result: 'نتیجه ریسک',
};

export const RISK_RANK_LABELS_FA: Record<number, string> = {
  1: 'قابل قبول',
  2: 'کم‌اهمیت',
  3: 'اهمیت متوسط',
  4: 'مهم',
  5: 'بسیار مهم',
};

export function formatRiskRankFa(rank: number | null | undefined): string {
  if (rank === null || rank === undefined || Number.isNaN(Number(rank))) {
    return 'ارزیابی‌نشده';
  }
  return RISK_RANK_LABELS_FA[Number(rank)] || `سطح ${rank}`;
}

export const JOB_FIELD_LABELS_FA: Record<string, string> = {
  title: 'عنوان شغل',
  complex_id: 'مجتمع',
  unit_id: 'واحد',
  role_type: 'نوع نقش',
  work_type: 'نوع کار / شیفت',
  worker_count: 'تعداد نفرات کل / رسمی',
  official_workers: 'نفرات رسمی',
  contractor_workers: 'نفرات قراردادی',
  subcontractor_workers: 'نفرات پیمانکاری',
  profile_headcount: 'تعداد نفرات شناسنامه',
  headcount_source: 'منبع تعداد نفرات',
  daily_work_hours: 'ساعت کار روزانه',
  seg_group: 'گروه مواجهه مشابه (SEG)',
  exposure_duration_hours: 'مدت مواجهه',
  existing_controls: 'کنترل‌های موجود',
  exposure_notes: 'یادداشت مواجهه',
  is_active: 'وضعیت فعال',
  is_official: 'وضعیت رسمی',
  merged_into_job_id: 'ادغام‌شده در شغل',
  source: 'منبع شغل',
};

export const ACTIVITY_FIELD_LABELS_FA: Record<string, string> = {
  title: 'عنوان فعالیت',
  task_type: 'نوع وظیفه',
  frequency: 'تناوب انجام',
  duration_minutes: 'مدت (دقیقه)',
  description: 'توضیحات فعالیت',
  source_tag: 'برچسب منبع',
  source_unit_name: 'نام واحد مبدأ',
};

export const EXPOSURE_FIELD_LABELS_FA: Record<string, string> = {
  category: 'گروه عامل',
  agent_name: 'نام عامل',
  catalog_key: 'کد کاتالوگ',
  unit_of_measure: 'واحد اندازه‌گیری',
  unit_source: 'منبع واحد',
  source_or_details: 'منبع / جزئیات',
  consequence: 'پیامد سلامتی',
  exposure_duration_text: 'مدت مواجهه (متن)',
  exposure_duration_hours: 'مدت مواجهه (ساعت)',
  exposure_amount: 'مقدار اندازه‌گیری',
  oel_limit: 'حد مجاز (OEL)',
  evaluation_text: 'ارزیابی',
  existing_controls: 'کنترل‌های موجود',
  required_controls: 'کنترل‌های موردنیاز',
  needs_review: 'نیازمند بازبینی',
  is_custom_agent: 'عامل سفارشی',
};

export interface JobChangeActorContext {
  actorUserId?: number | null;
  actorUsername?: string | null;
  actorRole?: string | null;
  source?: JobChangeSource;
  reason?: string | null;
  batchId?: string | null;
  createdAt?: string | Date | null;
}

export interface JobChangeEntryInput {
  eventType: JobChangeEventType;
  entityType: JobChangeEntityType;
  entityId?: string | null;
  fieldName?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  summaryFa: string;
  reason?: string | null;
  originJobId?: string | null;
  originJobTitle?: string | null;
  /**
   * Set to false for creation/deletion/merge/baseline events where oldValue === newValue check does not apply.
   */
  requireDiff?: boolean;
}

export interface RecordJobChangeInput extends JobChangeActorContext {
  jobId: string;
  entries: JobChangeEntryInput[];
  /**
   * Override version_no explicitly ONLY during initial historical migration.
   */
  explicitVersionNo?: number;
}

export interface RecordJobChangeResult {
  jobId: string;
  versionNo: number | null;
  batchId: string | null;
  insertedCount: number;
}

export interface JobHistoryDbRow {
  [key: string]: unknown;
  id: number;
  job_id: string;
  version_no: number;
  batch_id: string | null;
  event_type: string;
  entity_type: string;
  entity_id: string | null;
  field_name: string | null;
  old_value: string | null;
  new_value: string | null;
  summary_fa: string;
  reason: string | null;
  source: string;
  origin_job_id: string | null;
  origin_job_title: string | null;
  actor_user_id: number | null;
  actor_username: string | null;
  actor_role: string;
  created_at: string | Date;
}

export interface JobSnapshotRow {
  [key: string]: unknown;
  id: string;
  complex_id: string;
  unit_id: string;
  title: string;
  role_type: string | null;
  work_type: string | null;
  worker_count: number | null;
  official_workers: number | null;
  contractor_workers: number | null;
  subcontractor_workers: number | null;
  profile_headcount: number | null;
  headcount_source: string | null;
  daily_work_hours: string | number | null;
  seg_group: string | null;
  exposure_duration_hours: string | null;
  existing_controls: string | null;
  exposure_notes: string | null;
  is_active: boolean;
  is_official: boolean;
  merged_into_job_id: string | null;
  source: string | null;
}

export interface ActivitySnapshotRow {
  [key: string]: unknown;
  id: string;
  job_id: string;
  title: string;
  task_type: string | null;
  frequency: string | null;
  duration_minutes: number | null;
  description: string | null;
  source_tag: string | null;
  source_unit_name: string | null;
}

export interface ExposureSnapshotRow {
  [key: string]: unknown;
  id: string;
  job_id: string;
  activity_id: string;
  category: string;
  catalog_key: string | null;
  agent_name: string;
  unit_of_measure: string | null;
  unit_source: string | null;
  source_or_details: string | null;
  consequence: string | null;
  exposure_duration_text: string | null;
  exposure_duration_hours: string | number | null;
  exposure_amount: string | null;
  oel_limit: string | null;
  evaluation_text: string | null;
  existing_controls: string | null;
  required_controls: string | null;
  needs_review: boolean;
  is_custom_agent: boolean;
}

export function buildJobHistoryBatchId(prefix = 'job-change'): string {
  const rand = crypto.randomBytes(3).toString('hex');
  return `${prefix}-${Date.now()}-${rand}`;
}

export function serializeHistoryValue(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed === '') return null;
    return trimmed.length > 600 ? `${trimmed.slice(0, 597)}...` : trimmed;
  }
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return null;
    return String(val);
  }
  if (typeof val === 'boolean') {
    return val ? 'true' : 'false';
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  const s = JSON.stringify(val);
  return s.length > 600 ? `${s.slice(0, 597)}...` : s;
}

export function valuesAreEquivalent(oldVal: unknown, newVal: unknown): boolean {
  const a = serializeHistoryValue(oldVal);
  const b = serializeHistoryValue(newVal);
  if (a === b) return true;
  if (a === null || b === null) return false;
  // Numeric equivalence (e.g., "10.0" vs "10")
  if (/^-?\d+(\.\d+)?$/.test(a) && /^-?\d+(\.\d+)?$/.test(b)) {
    return Number(a) === Number(b);
  }
  return false;
}

function formatReadableValue(fieldName: string | null | undefined, val: string | null): string {
  if (val === null || val === '') return 'خالی';
  if (fieldName === 'is_active') return val === 'true' ? 'فعال' : 'غیرفعال';
  if (fieldName === 'is_official') return val === 'true' ? 'رسمی' : 'خارج از فهرست رسمی (شناسنامه‌ای)';
  if (fieldName === 'needs_review' || fieldName === 'is_custom_agent') {
    return val === 'true' ? 'بله' : 'خیر';
  }
  return val;
}

/**
 * Central append-only writer for `job_change_history`.
 * ALWAYS runs on the caller's transactional `SqlRunner` so history and data mutation commit or rollback together.
 */
export async function recordJobChange(
  run: SqlRunner,
  input: RecordJobChangeInput
): Promise<RecordJobChangeResult> {
  const jobId = String(input.jobId || '').trim();
  if (!jobId) {
    throw new Error('jobId برای ثبت سابقهٔ تغییرات شغل الزامی است.');
  }

  const effectiveEntries = input.entries.filter((entry) => {
    if (entry.requireDiff === false) return true;
    return !valuesAreEquivalent(entry.oldValue, entry.newValue);
  });

  if (effectiveEntries.length === 0) {
    return { jobId, versionNo: null, batchId: null, insertedCount: 0 };
  }

  let versionNo = input.explicitVersionNo;
  if (typeof versionNo !== 'number' || !Number.isInteger(versionNo) || versionNo < 1) {
    const [verRow] = await run<{ next_ver: number }>(
      `SELECT (COALESCE(MAX(version_no), 0) + 1)::int AS next_ver FROM job_change_history WHERE job_id = $1;`,
      [jobId]
    );
    versionNo = Number(verRow?.next_ver ?? 1);
  }

  const batchId = input.batchId || buildJobHistoryBatchId('job-chg');
  const source: JobChangeSource = input.source || 'manual';
  const actorUserId =
    typeof input.actorUserId === 'number' && Number.isInteger(input.actorUserId)
      ? input.actorUserId
      : null;
  const actorUsername = input.actorUsername ? String(input.actorUsername).slice(0, 120) : null;
  const actorRole = String(input.actorRole || 'system').slice(0, 120);
  const createdAtParam =
    input.createdAt instanceof Date
      ? input.createdAt.toISOString()
      : typeof input.createdAt === 'string' && input.createdAt.trim()
        ? input.createdAt.trim()
        : null;

  for (const entry of effectiveEntries) {
    const oldText = serializeHistoryValue(entry.oldValue);
    const newText = serializeHistoryValue(entry.newValue);
    const reasonText = (entry.reason ?? input.reason ?? null)
      ? String(entry.reason ?? input.reason).slice(0, 1000)
      : null;

    await run(
      `
      INSERT INTO job_change_history (
        job_id, version_no, batch_id, event_type, entity_type, entity_id,
        field_name, old_value, new_value, summary_fa, reason, source,
        origin_job_id, origin_job_title,
        actor_user_id, actor_username, actor_role, created_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11, $12,
        $13, $14,
        $15, $16, $17, COALESCE($18::timestamptz, CURRENT_TIMESTAMP)
      );
      `,
      [
        jobId,
        versionNo,
        batchId,
        entry.eventType,
        entry.entityType,
        entry.entityId ? String(entry.entityId) : null,
        entry.fieldName ? String(entry.fieldName) : null,
        oldText,
        newText,
        String(entry.summaryFa || JOB_CHANGE_EVENT_LABELS_FA[entry.eventType] || entry.eventType).slice(0, 1000),
        reasonText,
        source,
        entry.originJobId ? String(entry.originJobId) : null,
        entry.originJobTitle ? String(entry.originJobTitle) : null,
        actorUserId,
        actorUsername,
        actorRole,
        createdAtParam,
      ]
    );
  }

  return {
    jobId,
    versionNo,
    batchId,
    insertedCount: effectiveEntries.length,
  };
}

export async function loadJobFullSnapshotWithRunner(
  run: SqlRunner,
  jobId: string
): Promise<{
  job: JobSnapshotRow | null;
  activities: ActivitySnapshotRow[];
  exposures: ExposureSnapshotRow[];
}> {
  const [job] = await run<JobSnapshotRow>(
    `
    SELECT
      id, complex_id, unit_id, title, role_type, work_type, worker_count,
      official_workers, contractor_workers, subcontractor_workers,
      profile_headcount, headcount_source, daily_work_hours, seg_group,
      exposure_duration_hours, existing_controls, exposure_notes,
      is_active, is_official, merged_into_job_id, source
    FROM exposure_jobs
    WHERE id = $1
    LIMIT 1;
    `,
    [jobId]
  );
  if (!job) {
    return { job: null, activities: [], exposures: [] };
  }
  const activities = await run<ActivitySnapshotRow>(
    `
    SELECT
      id, job_id, title, task_type, frequency, duration_minutes,
      description, source_tag, source_unit_name
    FROM exposure_job_activities
    WHERE job_id = $1
    ORDER BY id ASC;
    `,
    [jobId]
  );
  const exposures = await run<ExposureSnapshotRow>(
    `
    SELECT
      id, job_id, activity_id, category::text AS category, catalog_key,
      agent_name, unit_of_measure, unit_source, source_or_details,
      consequence, exposure_duration_text, exposure_duration_hours,
      exposure_amount, oel_limit, evaluation_text,
      existing_controls, required_controls, needs_review, is_custom_agent
    FROM exposure_activity_exposures
    WHERE job_id = $1
    ORDER BY activity_id ASC, id ASC;
    `,
    [jobId]
  );
  return { job, activities, exposures };
}

export function buildJobFieldDiffEntries(
  before: JobSnapshotRow,
  after: JobSnapshotRow
): JobChangeEntryInput[] {
  const entries: JobChangeEntryInput[] = [];
  const fields: Array<{ key: keyof JobSnapshotRow; eventType: JobChangeEventType }> = [
    { key: 'title', eventType: 'job_title_changed' },
    { key: 'worker_count', eventType: 'job_headcount_changed' },
    { key: 'official_workers', eventType: 'job_headcount_changed' },
    { key: 'contractor_workers', eventType: 'job_headcount_changed' },
    { key: 'subcontractor_workers', eventType: 'job_headcount_changed' },
    { key: 'profile_headcount', eventType: 'job_headcount_changed' },
    { key: 'headcount_source', eventType: 'job_headcount_changed' },
    { key: 'is_active', eventType: 'job_status_changed' },
    { key: 'is_official', eventType: 'job_status_changed' },
    { key: 'merged_into_job_id', eventType: 'job_merged' },
    { key: 'complex_id', eventType: 'job_updated' },
    { key: 'unit_id', eventType: 'job_updated' },
    { key: 'role_type', eventType: 'job_updated' },
    { key: 'work_type', eventType: 'job_updated' },
    { key: 'daily_work_hours', eventType: 'job_updated' },
    { key: 'seg_group', eventType: 'job_updated' },
    { key: 'exposure_duration_hours', eventType: 'job_updated' },
    { key: 'existing_controls', eventType: 'job_updated' },
    { key: 'exposure_notes', eventType: 'job_updated' },
    { key: 'source', eventType: 'job_updated' },
  ];

  const hcSourceAfter = serializeHistoryValue(after.headcount_source);

  for (const { key, eventType } of fields) {
    const oldVal = before[key];
    const newVal = after[key];
    if (valuesAreEquivalent(oldVal, newVal)) continue;
    const fieldName = String(key);
    const label = JOB_FIELD_LABELS_FA[fieldName] || fieldName;
    const oldFmt = formatReadableValue(fieldName, serializeHistoryValue(oldVal));
    const newFmt = formatReadableValue(fieldName, serializeHistoryValue(newVal));

    let summaryFa = `${label} از «${oldFmt}» به «${newFmt}» تغییر کرد.`;
    if (eventType === 'job_title_changed') {
      summaryFa = `عنوان شغل از «${oldFmt}» به «${newFmt}» تغییر کرد.`;
    } else if (eventType === 'job_headcount_changed') {
      const sourceNote =
        fieldName !== 'headcount_source' && hcSourceAfter ? ` (منبع: ${hcSourceAfter})` : '';
      summaryFa = `${label} از «${oldFmt}» به «${newFmt}» تغییر کرد${sourceNote}.`;
    } else if (eventType === 'job_status_changed') {
      summaryFa = `${label} از «${oldFmt}» به «${newFmt}» تغییر کرد.`;
    } else if (fieldName === 'merged_into_job_id' && newVal) {
      summaryFa = `شغل در شغل «${newFmt}» ادغام شد.`;
    }

    entries.push({
      eventType,
      entityType: 'job',
      entityId: after.id,
      fieldName,
      oldValue: oldVal,
      newValue: newVal,
      summaryFa,
    });
  }
  return entries;
}

export function buildActivitiesAndExposuresDiffEntries(
  beforeActivities: ActivitySnapshotRow[],
  afterActivities: ActivitySnapshotRow[],
  beforeExposures: ExposureSnapshotRow[],
  afterExposures: ExposureSnapshotRow[]
): JobChangeEntryInput[] {
  const entries: JobChangeEntryInput[] = [];

  const beforeActMap = new Map(beforeActivities.map((a) => [a.id, a]));
  const afterActMap = new Map(afterActivities.map((a) => [a.id, a]));

  const actFields: Array<keyof ActivitySnapshotRow> = [
    'title',
    'task_type',
    'frequency',
    'duration_minutes',
    'description',
    'source_tag',
    'source_unit_name',
  ];

  for (const act of afterActivities) {
    const prev = beforeActMap.get(act.id);
    if (!prev) {
      entries.push({
        eventType: 'activity_added',
        entityType: 'activity',
        entityId: act.id,
        fieldName: 'title',
        oldValue: null,
        newValue: act.title,
        summaryFa: `فعالیت «${act.title}» (${act.task_type || 'روتین'}، ${act.frequency || 'روزانه'}) اضافه شد.`,
        requireDiff: false,
      });
    } else {
      for (const f of actFields) {
        if (valuesAreEquivalent(prev[f], act[f])) continue;
        const fieldName = String(f);
        const label = ACTIVITY_FIELD_LABELS_FA[fieldName] || fieldName;
        const oldFmt = formatReadableValue(fieldName, serializeHistoryValue(prev[f]));
        const newFmt = formatReadableValue(fieldName, serializeHistoryValue(act[f]));
        entries.push({
          eventType: 'activity_updated',
          entityType: 'activity',
          entityId: act.id,
          fieldName,
          oldValue: prev[f],
          newValue: act[f],
          summaryFa: `در فعالیت «${act.title}»، ${label} از «${oldFmt}» به «${newFmt}» ویرایش شد.`,
        });
      }
    }
  }

  for (const prev of beforeActivities) {
    if (!afterActMap.has(prev.id)) {
      entries.push({
        eventType: 'activity_deleted',
        entityType: 'activity',
        entityId: prev.id,
        fieldName: 'title',
        oldValue: prev.title,
        newValue: null,
        summaryFa: `فعالیت «${prev.title}» حذف شد.`,
        requireDiff: false,
      });
    }
  }

  const beforeExpMap = new Map(beforeExposures.map((e) => [e.id, e]));
  const afterExpMap = new Map(afterExposures.map((e) => [e.id, e]));
  const expFields: Array<keyof ExposureSnapshotRow> = [
    'category',
    'agent_name',
    'unit_of_measure',
    'exposure_amount',
    'oel_limit',
    'exposure_duration_text',
    'exposure_duration_hours',
    'source_or_details',
    'consequence',
    'evaluation_text',
    'existing_controls',
    'required_controls',
    'needs_review',
    'is_custom_agent',
    'catalog_key',
    'unit_source',
  ];

  const getActTitle = (actId: string) =>
    afterActMap.get(actId)?.title || beforeActMap.get(actId)?.title || actId;

  for (const exp of afterExposures) {
    const prev = beforeExpMap.get(exp.id);
    const actTitle = getActTitle(exp.activity_id);
    if (!prev) {
      const valInfo = exp.exposure_amount ? ` — مقدار: ${exp.exposure_amount}${exp.unit_of_measure ? ` ${exp.unit_of_measure}` : ''}` : '';
      const oelInfo = exp.oel_limit ? `، OEL: ${exp.oel_limit}` : '';
      entries.push({
        eventType: 'exposure_added',
        entityType: 'exposure',
        entityId: exp.id,
        fieldName: 'agent_name',
        oldValue: null,
        newValue: `${exp.agent_name}${valInfo}${oelInfo}`,
        summaryFa: `مواجهه «${exp.agent_name}» به فعالیت «${actTitle}» اضافه شد${valInfo}${oelInfo}.`,
        requireDiff: false,
      });
    } else {
      for (const f of expFields) {
        if (valuesAreEquivalent(prev[f], exp[f])) continue;
        const fieldName = String(f);
        const label = EXPOSURE_FIELD_LABELS_FA[fieldName] || fieldName;
        const oldFmt = formatReadableValue(fieldName, serializeHistoryValue(prev[f]));
        const newFmt = formatReadableValue(fieldName, serializeHistoryValue(exp[f]));
        entries.push({
          eventType: 'exposure_updated',
          entityType: 'exposure',
          entityId: exp.id,
          fieldName,
          oldValue: prev[f],
          newValue: exp[f],
          summaryFa: `در مواجهه «${exp.agent_name}» (فعالیت «${actTitle}»)، ${label} از «${oldFmt}» به «${newFmt}» تغییر کرد.`,
        });
      }
    }
  }

  for (const prev of beforeExposures) {
    if (!afterExpMap.has(prev.id)) {
      const actTitle = getActTitle(prev.activity_id);
      entries.push({
        eventType: 'exposure_deleted',
        entityType: 'exposure',
        entityId: prev.id,
        fieldName: 'agent_name',
        oldValue: prev.agent_name,
        newValue: null,
        summaryFa: `مواجهه «${prev.agent_name}» از فعالیت «${actTitle}» حذف شد.`,
        requireDiff: false,
      });
    }
  }

  return entries;
}

export async function recordJobSnapshotDiff(
  run: SqlRunner,
  jobId: string,
  before: {
    job: JobSnapshotRow | null;
    activities: ActivitySnapshotRow[];
    exposures: ExposureSnapshotRow[];
  },
  after: {
    job: JobSnapshotRow | null;
    activities: ActivitySnapshotRow[];
    exposures: ExposureSnapshotRow[];
  },
  meta: JobChangeActorContext
): Promise<RecordJobChangeResult> {
  const entries: JobChangeEntryInput[] = [];
  if (!before.job && after.job) {
    entries.push({
      eventType: 'job_created',
      entityType: 'job',
      entityId: after.job.id,
      fieldName: 'title',
      oldValue: null,
      newValue: after.job.title,
      summaryFa: `شغل «${after.job.title}» (${Number(after.job.worker_count ?? 1)} نفر) ساخته شد.`,
      requireDiff: false,
    });
  } else if (before.job && after.job) {
    entries.push(...buildJobFieldDiffEntries(before.job, after.job));
  }

  entries.push(
    ...buildActivitiesAndExposuresDiffEntries(
      before.activities,
      after.activities,
      before.exposures,
      after.exposures
    )
  );

  if (entries.length === 0) {
    return { jobId, versionNo: null, batchId: null, insertedCount: 0 };
  }

  return recordJobChange(run, {
    jobId,
    entries,
    ...meta,
  });
}

export interface JobHistoryItemDto {
  id: number;
  jobId: string;
  versionNo: number;
  batchId: string | null;
  eventType: string;
  eventTypeLabelFa: string;
  entityType: string;
  entityTypeLabelFa: string;
  entityId: string | null;
  fieldName: string | null;
  fieldLabelFa: string | null;
  oldValue: string | null;
  newValue: string | null;
  summaryFa: string;
  reason: string | null;
  source: string;
  sourceLabelFa: string;
  originJobId: string | null;
  originJobTitle: string | null;
  isFromMergedSourceJob: boolean;
  actorUserId: number | null;
  actorUsername: string | null;
  actorRole: string;
  createdAt: string;
}

export interface JobHistoryQueryFilters {
  eventType?: string;
  entityType?: string;
  actor?: string;
  source?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}

export async function queryJobChangeHistory(
  jobId: string,
  filters: JobHistoryQueryFilters = {}
): Promise<{
  job: {
    id: string;
    title: string;
    complexId: string;
    complexName: string;
    unitId: string;
    unitName: string;
    isActive: boolean;
    mergedIntoJobId: string | null;
    currentVersion: number;
  };
  mergedSourceJobs: Array<{ id: string; title: string; unitName: string }>;
  totalCount: number;
  items: JobHistoryItemDto[];
  facets: {
    eventTypes: Array<{ value: string; label: string }>;
    entityTypes: Array<{ value: string; label: string }>;
    actors: string[];
    sources: Array<{ value: string; label: string }>;
  };
}> {
  const [jobMeta] = await executeSql<{
    id: string;
    title: string;
    complex_id: string;
    complex_name: string | null;
    unit_id: string;
    unit_name: string | null;
    is_active: boolean;
    merged_into_job_id: string | null;
  }>(
    `
    SELECT
      j.id, j.title, j.complex_id, c.name AS complex_name,
      j.unit_id, u.name AS unit_name, j.is_active, j.merged_into_job_id
    FROM exposure_jobs j
    LEFT JOIN exposure_complexes c ON c.id = j.complex_id
    LEFT JOIN exposure_units u ON u.id = j.unit_id
    WHERE j.id = $1
    LIMIT 1;
    `,
    [jobId]
  );

  if (!jobMeta) {
    throw new Error('JOB_NOT_FOUND');
  }

  // Recursively discover all source jobs merged into this job
  const mergedRows = await executeSql<{
    id: string;
    title: string;
    unit_name: string | null;
  }>(
    `
    WITH RECURSIVE merged_tree AS (
      SELECT id, title, unit_id, 1 AS depth
      FROM exposure_jobs
      WHERE merged_into_job_id = $1
      UNION ALL
      SELECT j.id, j.title, j.unit_id, mt.depth + 1
      FROM exposure_jobs j
      INNER JOIN merged_tree mt ON j.merged_into_job_id = mt.id
      WHERE mt.depth < 10
    )
    SELECT mt.id, mt.title, u.name AS unit_name
    FROM merged_tree mt
    LEFT JOIN exposure_units u ON u.id = mt.unit_id
    ORDER BY mt.id ASC;
    `,
    [jobId]
  );

  const mergedSourceMap = new Map<string, { id: string; title: string; unitName: string }>();
  for (const mr of mergedRows) {
    mergedSourceMap.set(String(mr.id), {
      id: String(mr.id),
      title: String(mr.title),
      unitName: String(mr.unit_name || ''),
    });
  }

  const allJobIds = [jobId, ...Array.from(mergedSourceMap.keys())];

  const rawAllRows = await executeSql<JobHistoryDbRow>(
    `
    SELECT
      id, job_id, version_no, batch_id, event_type, entity_type, entity_id,
      field_name, old_value, new_value, summary_fa, reason, source,
      origin_job_id, origin_job_title,
      actor_user_id, actor_username, actor_role, created_at
    FROM job_change_history
    WHERE job_id = ANY($1::text[])
    ORDER BY
      CASE WHEN job_id = $2 THEN 0 ELSE 1 END ASC,
      created_at DESC,
      version_no DESC,
      id DESC;
    `,
    [allJobIds, jobId] as unknown as SqlParam[]
  );

  // Current version strictly of the target job itself
  let currentVersion = 0;
  for (const r of rawAllRows) {
    if (r.job_id === jobId && Number(r.version_no) > currentVersion) {
      currentVersion = Number(r.version_no);
    }
  }

  const resolveFieldLabel = (entityType: string, fieldName: string | null): string | null => {
    if (!fieldName) return null;
    if (entityType === 'job') return JOB_FIELD_LABELS_FA[fieldName] || fieldName;
    if (entityType === 'activity') return ACTIVITY_FIELD_LABELS_FA[fieldName] || fieldName;
    if (entityType === 'exposure') return EXPOSURE_FIELD_LABELS_FA[fieldName] || fieldName;
    return fieldName;
  };

  const mappedAll: JobHistoryItemDto[] = rawAllRows
    .map((r) => {
      const isFromSource = r.job_id !== jobId;
      const mergedSrcMeta = isFromSource ? mergedSourceMap.get(r.job_id) : undefined;
      const originJobId = r.origin_job_id || (isFromSource ? r.job_id : null);
      const originJobTitle =
        r.origin_job_title || (mergedSrcMeta ? mergedSrcMeta.title : isFromSource ? r.job_id : null);
      const createdAtIso =
        r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at);

      return {
        id: Number(r.id),
        jobId: String(r.job_id),
        versionNo: Number(r.version_no),
        batchId: r.batch_id ? String(r.batch_id) : null,
        eventType: String(r.event_type),
        eventTypeLabelFa:
          JOB_CHANGE_EVENT_LABELS_FA[r.event_type as JobChangeEventType] || String(r.event_type),
        entityType: String(r.entity_type),
        entityTypeLabelFa:
          JOB_CHANGE_ENTITY_LABELS_FA[r.entity_type as JobChangeEntityType] || String(r.entity_type),
        entityId: r.entity_id ? String(r.entity_id) : null,
        fieldName: r.field_name ? String(r.field_name) : null,
        fieldLabelFa: resolveFieldLabel(String(r.entity_type), r.field_name ? String(r.field_name) : null),
        oldValue: r.old_value === null ? null : String(r.old_value),
        newValue: r.new_value === null ? null : String(r.new_value),
        summaryFa: String(r.summary_fa),
        reason: r.reason ? String(r.reason) : null,
        source: String(r.source),
        sourceLabelFa:
          JOB_CHANGE_SOURCE_LABELS_FA[r.source as JobChangeSource] || String(r.source),
        originJobId,
        originJobTitle,
        isFromMergedSourceJob: Boolean(isFromSource || r.origin_job_id),
        actorUserId: r.actor_user_id === null ? null : Number(r.actor_user_id),
        actorUsername: r.actor_username ? String(r.actor_username) : null,
        actorRole: String(r.actor_role || 'system'),
        createdAt: createdAtIso,
      };
    })
    .sort((a, b) => {
      const ta = new Date(a.createdAt).getTime();
      const tb = new Date(b.createdAt).getTime();
      if (tb !== ta) return tb - ta;
      if (a.jobId === jobId && b.jobId !== jobId) return -1;
      if (b.jobId === jobId && a.jobId !== jobId) return 1;
      if (b.versionNo !== a.versionNo) return b.versionNo - a.versionNo;
      return b.id - a.id;
    });

  // Facets from unfiltered list for clean dropdowns
  const eventTypesSet = new Set<string>();
  const entityTypesSet = new Set<string>();
  const actorsSet = new Set<string>();
  const sourcesSet = new Set<string>();
  for (const item of mappedAll) {
    eventTypesSet.add(item.eventType);
    entityTypesSet.add(item.entityType);
    actorsSet.add(item.actorUsername || item.actorRole);
    sourcesSet.add(item.source);
  }

  // Apply filters
  const dateFromMs = filters.dateFrom ? new Date(filters.dateFrom).getTime() : null;
  const dateToMs = filters.dateTo
    ? new Date(
        filters.dateTo.length === 10 ? `${filters.dateTo}T23:59:59.999Z` : filters.dateTo
      ).getTime()
    : null;
  const searchNorm = (filters.search || '').trim().toLowerCase();
  const actorNorm = (filters.actor || '').trim().toLowerCase();

  const filtered = mappedAll.filter((item) => {
    if (filters.eventType && item.eventType !== filters.eventType) return false;
    if (filters.entityType && item.entityType !== filters.entityType) return false;
    if (filters.source && item.source !== filters.source) return false;
    if (actorNorm) {
      const actorStr = `${item.actorUsername || ''} ${item.actorRole || ''}`.toLowerCase();
      if (!actorStr.includes(actorNorm)) return false;
    }
    if (dateFromMs !== null && !Number.isNaN(dateFromMs)) {
      if (new Date(item.createdAt).getTime() < dateFromMs) return false;
    }
    if (dateToMs !== null && !Number.isNaN(dateToMs)) {
      if (new Date(item.createdAt).getTime() > dateToMs) return false;
    }
    if (searchNorm) {
      const hay = [
        item.summaryFa,
        item.reason || '',
        item.oldValue || '',
        item.newValue || '',
        item.fieldLabelFa || '',
        item.originJobTitle || '',
        item.batchId || '',
        item.actorUsername || '',
        item.actorRole || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(searchNorm)) return false;
    }
    return true;
  });

  return {
    job: {
      id: jobMeta.id,
      title: jobMeta.title,
      complexId: jobMeta.complex_id,
      complexName: jobMeta.complex_name || jobMeta.complex_id,
      unitId: jobMeta.unit_id,
      unitName: jobMeta.unit_name || jobMeta.unit_id,
      isActive: Boolean(jobMeta.is_active),
      mergedIntoJobId: jobMeta.merged_into_job_id,
      currentVersion,
    },
    mergedSourceJobs: Array.from(mergedSourceMap.values()),
    totalCount: filtered.length,
    items: filtered,
    facets: {
      eventTypes: Array.from(eventTypesSet).map((v) => ({
        value: v,
        label: JOB_CHANGE_EVENT_LABELS_FA[v as JobChangeEventType] || v,
      })),
      entityTypes: Array.from(entityTypesSet).map((v) => ({
        value: v,
        label: JOB_CHANGE_ENTITY_LABELS_FA[v as JobChangeEntityType] || v,
      })),
      actors: Array.from(actorsSet).filter(Boolean).sort(),
      sources: Array.from(sourcesSet).map((v) => ({
        value: v,
        label: JOB_CHANGE_SOURCE_LABELS_FA[v as JobChangeSource] || v,
      })),
    },
  };
}

export interface JobHistorySummaryMapEntry {
  currentVersion: number;
  lastChangedAt: string;
  lastEventType: string;
  totalEvents: number;
  hasRealChanges: boolean;
}

/**
 * Lightweight summary map per job_id for displaying "تغییر یافته" badge and last-changed date in the jobs list.
 */
export async function getJobHistorySummaries(
  allowedComplexIds: string[] | null = null
): Promise<Record<string, JobHistorySummaryMapEntry>> {
  const rows = await executeSql<{
    job_id: string;
    current_version: number;
    total_events: number;
    real_events: number;
    last_changed_at: string | Date;
    last_event_type: string;
  }>(
    allowedComplexIds === null
      ? `
        WITH stats AS (
          SELECT
            h.job_id,
            MAX(h.version_no)::int AS current_version,
            COUNT(*)::int AS total_events,
            SUM(CASE WHEN h.event_type <> 'baseline_snapshot' AND h.source <> 'initial_migration' THEN 1 ELSE 0 END)::int AS real_events,
            MAX(h.created_at) AS last_changed_at
          FROM job_change_history h
          GROUP BY h.job_id
        ),
        latest AS (
          SELECT DISTINCT ON (h.job_id) h.job_id, h.event_type
          FROM job_change_history h
          ORDER BY h.job_id, h.created_at DESC, h.id DESC
        )
        SELECT s.job_id, s.current_version, s.total_events, s.real_events, s.last_changed_at, l.event_type AS last_event_type
        FROM stats s
        INNER JOIN latest l ON l.job_id = s.job_id;
      `
      : `
        WITH stats AS (
          SELECT
            h.job_id,
            MAX(h.version_no)::int AS current_version,
            COUNT(*)::int AS total_events,
            SUM(CASE WHEN h.event_type <> 'baseline_snapshot' AND h.source <> 'initial_migration' THEN 1 ELSE 0 END)::int AS real_events,
            MAX(h.created_at) AS last_changed_at
          FROM job_change_history h
          INNER JOIN exposure_jobs j ON j.id = h.job_id
          WHERE j.complex_id = ANY($1::text[])
          GROUP BY h.job_id
        ),
        latest AS (
          SELECT DISTINCT ON (h.job_id) h.job_id, h.event_type
          FROM job_change_history h
          INNER JOIN exposure_jobs j ON j.id = h.job_id
          WHERE j.complex_id = ANY($1::text[])
          ORDER BY h.job_id, h.created_at DESC, h.id DESC
        )
        SELECT s.job_id, s.current_version, s.total_events, s.real_events, s.last_changed_at, l.event_type AS last_event_type
        FROM stats s
        INNER JOIN latest l ON l.job_id = s.job_id;
      `,
    allowedComplexIds === null ? [] : ([allowedComplexIds] as unknown as SqlParam[])
  );

  const out: Record<string, JobHistorySummaryMapEntry> = {};
  for (const r of rows) {
    out[String(r.job_id)] = {
      currentVersion: Number(r.current_version || 1),
      totalEvents: Number(r.total_events || 0),
      hasRealChanges: Number(r.real_events || 0) > 0,
      lastChangedAt:
        r.last_changed_at instanceof Date ? r.last_changed_at.toISOString() : String(r.last_changed_at),
      lastEventType: String(r.last_event_type || ''),
    };
  }
  return out;
}

/**
 * Sanitizes job_change_history rows ONLY for distributable data/seed export:
 * drops any non-job/security rows (defensive) and blanks actor_user_id / actor_username while preserving actor_role.
 */
export function sanitizeJobChangeHistoryRowsForSeed(
  rows: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  const allowedEntities = new Set(['job', 'activity', 'exposure', 'risk_result']);
  return rows
    .filter((row) => allowedEntities.has(String(row.entity_type || '').toLowerCase()))
    .map((row) => ({
      ...row,
      actor_user_id: null,
      actor_username: null,
    }));
}
