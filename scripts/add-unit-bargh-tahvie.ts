import path from 'path';
import { fileURLToPath } from 'url';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';
import { syncPostgresHierarchySnapshotToLocalJson } from '../src/server/orgDeduplicationService.ts';

export const ADD_UNIT_BARGH_TAHVIE_BATCH_ID = 'add-unit-bargh-tahvie-20261229';
export const TARGET_COMPLEX_ID = 'CMP-SPT';
export const TARGET_COMPLEX_NAME = 'پشتیبانی تعمیرات';
export const TARGET_UNIT_NAME = 'برق و تهویه';
export const TARGET_UNIT_PREFERRED_ID = 'UNT-SPT-021';

export interface BarghTahvieJobSpec {
  preferredId: string;
  title: string;
  roleType: string;
  workType: string;
  officialWorkers: number;
  contractorWorkers: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  high: number;
  veryHigh: number;
}

// Totals: official=22, contractor=39, total=61 | risks=37 (acceptable=32, low=5, medium=0, high=0, veryHigh=0)
export const BARGH_TAHVIE_JOBS: ReadonlyArray<BarghTahvieJobSpec> = [
  {
    preferredId: 'EXP-JOB-0808',
    title: 'سرپرست اداره',
    roleType: 'مدیریت/سرپرستی',
    workType: 'اداری',
    officialWorkers: 3,
    contractorWorkers: 0,
    risksTotal: 5,
    acceptable: 4,
    low: 1,
    medium: 0,
    high: 0,
    veryHigh: 0,
  },
  {
    preferredId: 'EXP-JOB-0809',
    title: 'معاونت اداره',
    roleType: 'مدیریت/سرپرستی',
    workType: 'اداری',
    officialWorkers: 3,
    contractorWorkers: 0,
    risksTotal: 5,
    acceptable: 5,
    low: 0,
    medium: 0,
    high: 0,
    veryHigh: 0,
  },
  {
    preferredId: 'EXP-JOB-0810',
    title: 'برنامه ریز',
    roleType: 'کارشناس/مهندس',
    workType: 'اداری',
    officialWorkers: 0,
    contractorWorkers: 2,
    risksTotal: 5,
    acceptable: 4,
    low: 1,
    medium: 0,
    high: 0,
    veryHigh: 0,
  },
  {
    preferredId: 'EXP-JOB-0811',
    title: 'استادکار',
    roleType: 'تکنسین/استادکار',
    workType: 'عملیاتی',
    officialWorkers: 5,
    contractorWorkers: 25,
    risksTotal: 6,
    acceptable: 6,
    low: 0,
    medium: 0,
    high: 0,
    veryHigh: 0,
  },
  {
    preferredId: 'EXP-JOB-0812',
    title: 'تهویه کار',
    roleType: 'تکنسین/استادکار',
    workType: 'عملیاتی',
    officialWorkers: 5,
    contractorWorkers: 3,
    risksTotal: 6,
    acceptable: 5,
    low: 1,
    medium: 0,
    high: 0,
    veryHigh: 0,
  },
  {
    preferredId: 'EXP-JOB-0813',
    title: 'انبار دار',
    roleType: 'سایر',
    workType: 'عملیاتی',
    officialWorkers: 1,
    contractorWorkers: 2,
    risksTotal: 4,
    acceptable: 3,
    low: 1,
    medium: 0,
    high: 0,
    veryHigh: 0,
  },
  {
    preferredId: 'EXP-JOB-0814',
    title: 'برق کار',
    roleType: 'تکنسین/استادکار',
    workType: 'عملیاتی',
    officialWorkers: 5,
    contractorWorkers: 7,
    risksTotal: 6,
    acceptable: 5,
    low: 1,
    medium: 0,
    high: 0,
    veryHigh: 0,
  },
];

export function normalizeFaKey(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
}

export function buildOsaNormalizedKey(complex: string, unit: string, job: string): string {
  return `${normalizeFaKey(complex)}::${normalizeFaKey(unit)}::${normalizeFaKey(job)}`;
}

export interface AddUnitBarghTahvieReport {
  batchId: string;
  unitId: string;
  unitAction: 'inserted' | 'reactivated' | 'reused';
  jobsInserted: number;
  jobsUpdated: number;
  jobsUnchanged: number;
  osaInserted: number;
  osaUpdated: number;
  osaUnchanged: number;
  auditEntriesCreated: number;
  totalsBefore: {
    allOfficialJobs: number;
    sptOfficialJobs: number;
    sptOfficialUnits: number;
    sptOsaRisksTotal: number;
    hqOfficialJobs: number;
  };
  totalsAfter: {
    allOfficialJobs: number;
    sptOfficialJobs: number;
    sptOfficialUnits: number;
    sptOsaRisksTotal: number;
    hqOfficialJobs: number;
  };
}

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

async function readCounts() {
  const [counts] = await executeSql<{
    all_official_jobs: string;
    spt_official_jobs: string;
    spt_official_units: string;
    spt_osa_risks_total: string;
    hq_official_jobs: string;
  }>(`
    SELECT
      (SELECT COUNT(*) FROM exposure_jobs WHERE is_official = true AND is_active = true)::text AS all_official_jobs,
      (SELECT COUNT(*) FROM exposure_jobs WHERE complex_id = 'CMP-SPT' AND is_official = true AND is_active = true)::text AS spt_official_jobs,
      (SELECT COUNT(*) FROM exposure_units WHERE complex_id = 'CMP-SPT' AND is_official = true AND is_active = true)::text AS spt_official_units,
      (SELECT COALESCE(SUM(risks_total), 0) FROM org_summary_assessment WHERE matched_complex_id = 'CMP-SPT')::text AS spt_osa_risks_total,
      (SELECT COUNT(*) FROM exposure_jobs WHERE complex_id = 'CMP-HQ' AND is_official = true AND is_active = true)::text AS hq_official_jobs;
  `);
  return {
    allOfficialJobs: Number(counts?.all_official_jobs || 0),
    sptOfficialJobs: Number(counts?.spt_official_jobs || 0),
    sptOfficialUnits: Number(counts?.spt_official_units || 0),
    sptOsaRisksTotal: Number(counts?.spt_osa_risks_total || 0),
    hqOfficialJobs: Number(counts?.hq_official_jobs || 0),
  };
}

async function nextAvailableJobId(preferredId: string): Promise<string> {
  const existing = await executeSql<{ id: string }>(
    `SELECT id FROM exposure_jobs WHERE id = $1 LIMIT 1;`,
    [preferredId]
  );
  if (existing.length === 0) return preferredId;

  const maxRows = await executeSql<{ max_num: string }>(`
    SELECT COALESCE(MAX(CAST(SUBSTRING(id FROM '^EXP-JOB-([0-9]+)$') AS INTEGER)), 0)::text AS max_num
    FROM exposure_jobs
    WHERE id ~ '^EXP-JOB-[0-9]+$';
  `);
  const nextNum = Number(maxRows[0]?.max_num || 0) + 1;
  return `EXP-JOB-${String(nextNum).padStart(4, '0')}`;
}

export async function applyAddUnitBarghTahvie(options?: {
  batchId?: string;
  actor?: AuditActor;
}): Promise<AddUnitBarghTahvieReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || ADD_UNIT_BARGH_TAHVIE_BATCH_ID;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-add-unit-bargh-tahvie',
  };

  const complexRows = await executeSql<{ id: string; name: string }>(
    `SELECT id, name FROM exposure_complexes WHERE id = $1 LIMIT 1;`,
    [TARGET_COMPLEX_ID]
  );
  if (complexRows.length === 0) {
    throw new Error(`مجتمع پشتیبانی تعمیرات (${TARGET_COMPLEX_ID}) یافت نشد.`);
  }

  const totalsBefore = await readCounts();

  let unitAction: 'inserted' | 'reactivated' | 'reused' = 'reused';
  let jobsInserted = 0;
  let jobsUpdated = 0;
  let jobsUnchanged = 0;
  let osaInserted = 0;
  let osaUpdated = 0;
  let osaUnchanged = 0;
  let auditEntriesCreated = 0;

  // 1) Find or create/reactivate unit «برق و تهویه» under CMP-SPT (strictly normalized check).
  const sptUnits = await executeSql<{
    id: string;
    name: string;
    is_active: boolean;
    is_official: boolean;
    merged_into_unit_id: string | null;
    source: string;
  }>(`
    SELECT id, name, is_active, is_official, merged_into_unit_id, source
    FROM exposure_units
    WHERE complex_id = $1
    ORDER BY id ASC;
  `, [TARGET_COMPLEX_ID]);

  const targetUnitKey = normalizeFaKey(TARGET_UNIT_NAME);
  const existingUnit = sptUnits.find((u) => normalizeFaKey(u.name) === targetUnitKey);

  let unitId = TARGET_UNIT_PREFERRED_ID;

  if (existingUnit) {
    unitId = existingUnit.id;
    if (!existingUnit.is_active || !existingUnit.is_official || existingUnit.merged_into_unit_id !== null) {
      const beforeUnit = {
        is_active: existingUnit.is_active,
        is_official: existingUnit.is_official,
        merged_into_unit_id: existingUnit.merged_into_unit_id,
      };
      const afterUnit = {
        is_active: true,
        is_official: true,
        merged_into_unit_id: null,
      };
      await executeSql(
        `
        UPDATE exposure_units
        SET is_active = true, is_official = true, merged_into_unit_id = NULL
        WHERE id = $1;
        `,
        [unitId]
      );
      await recordAuditEvent({
        entity: 'exposure_units',
        entityId: unitId,
        action: 'update',
        fieldName: 'is_active,is_official,merged_into_unit_id',
        actor,
        beforeJson: beforeUnit,
        afterJson: afterUnit,
        reason: 'فعال‌سازی مجدد واحد رسمی «برق و تهویه» در مجتمع پشتیبانی تعمیرات',
        origin: 'system',
        batchId,
      });
      unitAction = 'reactivated';
      auditEntriesCreated++;
    } else {
      unitAction = 'reused';
    }
  } else {
    const idClash = await executeSql<{ id: string }>(
      `SELECT id FROM exposure_units WHERE id = $1 LIMIT 1;`,
      [TARGET_UNIT_PREFERRED_ID]
    );
    if (idClash.length > 0) {
      const maxUnit = await executeSql<{ max_num: string }>(`
        SELECT COALESCE(MAX(CAST(SUBSTRING(id FROM '^UNT-SPT-([0-9]+)$') AS INTEGER)), 0)::text AS max_num
        FROM exposure_units
        WHERE id ~ '^UNT-SPT-[0-9]+$';
      `);
      unitId = `UNT-SPT-${String(Number(maxUnit[0]?.max_num || 0) + 1).padStart(3, '0')}`;
    }

    await executeSql(
      `
      INSERT INTO exposure_units (id, complex_id, name, is_active, merged_into_unit_id, is_official, source)
      VALUES ($1, $2, $3, true, NULL, true, 'رسمی');
      `,
      [unitId, TARGET_COMPLEX_ID, TARGET_UNIT_NAME]
    );
    await recordAuditEvent({
      entity: 'exposure_units',
      entityId: unitId,
      action: 'insert',
      actor,
      beforeJson: null,
      afterJson: {
        id: unitId,
        complex_id: TARGET_COMPLEX_ID,
        name: TARGET_UNIT_NAME,
        is_active: true,
        merged_into_unit_id: null,
        is_official: true,
        source: 'رسمی',
      },
      reason: 'افزودن واحد رسمی «برق و تهویه» به مجتمع پشتیبانی تعمیرات (تأیید کارشناس)',
      origin: 'system',
      batchId,
    });
    unitAction = 'inserted';
    auditEntriesCreated++;
  }

  // 2) Add or update the 7 approved official jobs (idempotent by normalized job title in this unit).
  const existingJobsInUnit = await executeSql<{
    id: string;
    title: string;
    role_type: string;
    work_type: string;
    worker_count: number;
    official_workers: number | null;
    contractor_workers: number | null;
    is_active: boolean;
    is_official: boolean;
    merged_into_job_id: string | null;
    source: string;
    exposure_notes: string;
  }>(
    `
    SELECT id, title, role_type, work_type, worker_count, official_workers, contractor_workers,
           is_active, is_official, merged_into_job_id, source, exposure_notes
    FROM exposure_jobs
    WHERE unit_id = $1
    ORDER BY id ASC;
    `,
    [unitId]
  );

  for (const spec of BARGH_TAHVIE_JOBS) {
    const totalWorkers = spec.officialWorkers + spec.contractorWorkers;
    const jobNote = `افزوده‌شده از فایل اصلاح‌شدهٔ انواع مشاغل به تفکیک واحدها (تأیید کارشناس) — batch: ${batchId}`;
    const targetJobKey = normalizeFaKey(spec.title);
    const existingJob = existingJobsInUnit.find((j) => normalizeFaKey(j.title) === targetJobKey);

    let jobId: string;

    if (existingJob) {
      jobId = existingJob.id;
      const unchanged =
        existingJob.title === spec.title &&
        existingJob.role_type === spec.roleType &&
        existingJob.work_type === spec.workType &&
        Number(existingJob.worker_count) === totalWorkers &&
        existingJob.official_workers === spec.officialWorkers &&
        existingJob.contractor_workers === spec.contractorWorkers &&
        existingJob.is_active === true &&
        existingJob.is_official === true &&
        existingJob.merged_into_job_id === null &&
        existingJob.source === 'فهرست رسمی';

      if (unchanged) {
        jobsUnchanged++;
      } else {
        const beforeJob = {
          title: existingJob.title,
          role_type: existingJob.role_type,
          work_type: existingJob.work_type,
          worker_count: Number(existingJob.worker_count),
          official_workers: existingJob.official_workers,
          contractor_workers: existingJob.contractor_workers,
          is_active: existingJob.is_active,
          is_official: existingJob.is_official,
          merged_into_job_id: existingJob.merged_into_job_id,
          source: existingJob.source,
          exposure_notes: existingJob.exposure_notes,
        };
        const afterJob = {
          title: spec.title,
          role_type: spec.roleType,
          work_type: spec.workType,
          worker_count: totalWorkers,
          official_workers: spec.officialWorkers,
          contractor_workers: spec.contractorWorkers,
          is_active: true,
          is_official: true,
          merged_into_job_id: null,
          source: 'فهرست رسمی',
          exposure_notes: jobNote,
        };

        await executeSql(
          `
          UPDATE exposure_jobs
          SET
            title = $2,
            role_type = $3,
            work_type = $4,
            worker_count = $5,
            official_workers = $6,
            contractor_workers = $7,
            is_active = true,
            is_official = true,
            merged_into_job_id = NULL,
            source = 'فهرست رسمی',
            exposure_notes = $8,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            jobId,
            spec.title,
            spec.roleType,
            spec.workType,
            totalWorkers,
            spec.officialWorkers,
            spec.contractorWorkers,
            jobNote,
          ]
        );

        await recordAuditEvent({
          entity: 'exposure_jobs',
          entityId: jobId,
          action: 'update',
          actor,
          beforeJson: beforeJob,
          afterJson: afterJob,
          reason: `به‌روزرسانی شغل رسمی «${spec.title}» در واحد «${TARGET_UNIT_NAME}» (تأیید کارشناس)`,
          origin: 'system',
          batchId,
        });
        jobsUpdated++;
        auditEntriesCreated++;
      }
    } else {
      jobId = await nextAvailableJobId(spec.preferredId);
      await executeSql(
        `
        INSERT INTO exposure_jobs (
          id, complex_id, unit_id, title, role_type, work_type,
          worker_count, official_workers, contractor_workers,
          seg_group, exposure_duration_hours, existing_controls, exposure_notes,
          is_active, merged_into_job_id, is_official, source, daily_hours_source
        )
        VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9,
          '', '', '', $10,
          true, NULL, true, 'فهرست رسمی', 'missing'
        );
        `,
        [
          jobId,
          TARGET_COMPLEX_ID,
          unitId,
          spec.title,
          spec.roleType,
          spec.workType,
          totalWorkers,
          spec.officialWorkers,
          spec.contractorWorkers,
          jobNote,
        ]
      );

      await recordAuditEvent({
        entity: 'exposure_jobs',
        entityId: jobId,
        action: 'insert',
        actor,
        beforeJson: null,
        afterJson: {
          id: jobId,
          complex_id: TARGET_COMPLEX_ID,
          unit_id: unitId,
          title: spec.title,
          official_workers: spec.officialWorkers,
          contractor_workers: spec.contractorWorkers,
          worker_count: totalWorkers,
          is_active: true,
          is_official: true,
          source: 'فهرست رسمی',
        },
        reason: `افزودن شغل رسمی «${spec.title}» به واحد «${TARGET_UNIT_NAME}» (تأیید کارشناس)`,
        origin: 'system',
        batchId,
      });
      jobsInserted++;
      auditEntriesCreated++;
    }

    // 3) Upsert official risk counts in org_summary_assessment (no fabricated activities/risks!).
    const normKey = buildOsaNormalizedKey(TARGET_COMPLEX_NAME, TARGET_UNIT_NAME, spec.title);
    const osaExisting = await executeSql<{
      id: number;
      complex: string;
      unit: string | null;
      job: string;
      employees_official: number;
      employees_contract: number;
      risks_total: number;
      acceptable: number;
      low: number;
      medium: number;
      source: string;
      matched_complex_id: string | null;
      matched_unit_id: string | null;
      matched_job_id: string | null;
      match_status: string;
      match_reason: string;
    }>(
      `
      SELECT id, complex, unit, job, employees_official, employees_contract,
             risks_total, acceptable, low, medium, source,
             matched_complex_id, matched_unit_id, matched_job_id,
             match_status, match_reason
      FROM org_summary_assessment
      WHERE normalized_key = $1
      LIMIT 1;
      `,
      [normKey]
    );

    const osaSource = 'فایل مشاغل رسمی (تأیید کارشناس)';
    if (osaExisting.length > 0) {
      const cur = osaExisting[0];
      const unchanged =
        cur.employees_official === spec.officialWorkers &&
        cur.employees_contract === spec.contractorWorkers &&
        cur.risks_total === spec.risksTotal &&
        cur.acceptable === spec.acceptable &&
        cur.low === spec.low &&
        cur.medium === spec.medium &&
        cur.matched_complex_id === TARGET_COMPLEX_ID &&
        cur.matched_unit_id === unitId &&
        cur.matched_job_id === jobId &&
        cur.match_status === 'exact';

      if (unchanged) {
        osaUnchanged++;
      } else {
        await executeSql(
          `
          UPDATE org_summary_assessment
          SET
            employees_official = $2,
            employees_contract = $3,
            risks_total = $4,
            acceptable = $5,
            low = $6,
            medium = $7,
            source = $8,
            matched_complex_id = $9,
            matched_unit_id = $10,
            matched_job_id = $11,
            match_status = 'exact',
            match_reason = 'expert_approved_official_file',
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            cur.id,
            spec.officialWorkers,
            spec.contractorWorkers,
            spec.risksTotal,
            spec.acceptable,
            spec.low,
            spec.medium,
            osaSource,
            TARGET_COMPLEX_ID,
            unitId,
            jobId,
          ]
        );
        await recordAuditEvent({
          entity: 'org_summary_assessment',
          entityId: String(cur.id),
          action: 'update',
          actor,
          beforeJson: {
            employees_official: cur.employees_official,
            employees_contract: cur.employees_contract,
            risks_total: cur.risks_total,
            acceptable: cur.acceptable,
            low: cur.low,
            medium: cur.medium,
            source: cur.source,
            matched_complex_id: cur.matched_complex_id,
            matched_unit_id: cur.matched_unit_id,
            matched_job_id: cur.matched_job_id,
            match_status: cur.match_status,
            match_reason: cur.match_reason,
          },
          afterJson: {
            employees_official: spec.officialWorkers,
            employees_contract: spec.contractorWorkers,
            risks_total: spec.risksTotal,
            acceptable: spec.acceptable,
            low: spec.low,
            medium: spec.medium,
            source: osaSource,
            matched_complex_id: TARGET_COMPLEX_ID,
            matched_unit_id: unitId,
            matched_job_id: jobId,
            match_status: 'exact',
            match_reason: 'expert_approved_official_file',
          },
          reason: `به‌روزرسانی شمار نفرات و ریسک دید رسمی «${spec.title}» در واحد «${TARGET_UNIT_NAME}»`,
          origin: 'system',
          batchId,
        });
        osaUpdated++;
        auditEntriesCreated++;
      }
    } else {
      const inserted = await executeSql<{ id: number }>(
        `
        INSERT INTO org_summary_assessment (
          complex, unit, job,
          employees_official, employees_contract,
          risks_total, acceptable, low, medium,
          source, matched_complex_id, matched_unit_id, matched_job_id,
          match_status, match_reason, normalized_key
        )
        VALUES (
          $1, $2, $3,
          $4, $5,
          $6, $7, $8, $9,
          $10, $11, $12, $13,
          'exact', 'expert_approved_official_file', $14
        )
        RETURNING id;
        `,
        [
          TARGET_COMPLEX_NAME,
          TARGET_UNIT_NAME,
          spec.title,
          spec.officialWorkers,
          spec.contractorWorkers,
          spec.risksTotal,
          spec.acceptable,
          spec.low,
          spec.medium,
          osaSource,
          TARGET_COMPLEX_ID,
          unitId,
          jobId,
          normKey,
        ]
      );
      await recordAuditEvent({
        entity: 'org_summary_assessment',
        entityId: String(inserted[0].id),
        action: 'insert',
        actor,
        beforeJson: null,
        afterJson: {
          id: inserted[0].id,
          complex: TARGET_COMPLEX_NAME,
          unit: TARGET_UNIT_NAME,
          job: spec.title,
          employees_official: spec.officialWorkers,
          employees_contract: spec.contractorWorkers,
          risks_total: spec.risksTotal,
          acceptable: spec.acceptable,
          low: spec.low,
          medium: spec.medium,
          matched_complex_id: TARGET_COMPLEX_ID,
          matched_unit_id: unitId,
          matched_job_id: jobId,
          normalized_key: normKey,
        },
        reason: `ثبت شمار نفرات و ریسک دید رسمی «${spec.title}» در واحد «${TARGET_UNIT_NAME}» (تأیید کارشناس)`,
        origin: 'system',
        batchId,
      });
      osaInserted++;
      auditEntriesCreated++;
    }
  }

  if (localDb.isInitialized()) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }

  const totalsAfter = await readCounts();

  return {
    batchId,
    unitId,
    unitAction,
    jobsInserted,
    jobsUpdated,
    jobsUnchanged,
    osaInserted,
    osaUpdated,
    osaUnchanged,
    auditEntriesCreated,
    totalsBefore,
    totalsAfter,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'add-unit-bargh-tahvie.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || ADD_UNIT_BARGH_TAHVIE_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-add-unit-bargh-tahvie';
  applyAddUnitBarghTahvie({
    batchId,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((report) => {
      console.log(JSON.stringify({ report }, null, 2));
    })
    .catch((err) => {
      console.error('[add-unit-bargh-tahvie ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
