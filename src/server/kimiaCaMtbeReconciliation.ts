import fs from 'node:fs';
import path from 'node:path';
import { withDbTransaction, type SqlParam, type SqlRow } from '../db/index.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { syncPostgresHierarchySnapshotToLocalJson } from './orgDeduplicationService.ts';

export const KIMIA_CA_MTBE_BATCH_ID = 'org-dedup-kimia-ca-mtbe';
export const KIMIA_QUEUE_DECISION_STATUS = 'تصمیم کارشناس: فهرست رسمی کیمیا';

const KIMIA_COMPLEX_ID = 'CMP-KIM';
const CA_UNIT_ID = 'UNT-KIM-001';
const MTBE_UNIT_ID = 'UNT-KIM-003';

export interface KimiaSheetMappingEntry {
  unitId: string;
  unitName: 'CA' | 'MTBE';
  sheetNormalized: string;
  officialTitle: string;
}

export const KIMIA_CA_OFFICIAL_MAP: ReadonlyArray<readonly [string, string]> = [
  ['بردمن', 'بردمن'],
  ['سایتمن', 'سایتمن'],
  ['رئیس واحد', 'رئیس واحد'],
  ['معاون واحد', 'معاون واحد'],
  ['رئیس نوبتکاری', 'رئیس نوبتکاری'],
  ['کارگرسایت', 'کارگر سایت'],
  ['نمونه گیرآزمایشگاه', 'نمونه گیر آزمایشگاه'],
  ['تعمیرات ابزاردقیق', 'تعمیرات ابزاردقیق'],
  ['تکنسین برق', 'تکنسین برق'],
  ['مهندس برق', 'مهندس برق'],
  ['مکانیک', 'مکانیک'],
  ['بازرس فنی', 'بازرس فنی'],
  ['مهندسی فرآیند', 'مهندسی فرآیند'],
  ['مهندسی عمومی', 'مهندسی عمومی'],
  ['تکنسین آزمایشگاه', 'تکنسین آزمایشگاه'],
  ['شیمیست آزمایشگاه', 'شیمیست آزمایشگاه'],
];

export const KIMIA_MTBE_OFFICIAL_MAP: ReadonlyArray<readonly [string, string]> = [
  ['بردمن', 'بردمن'],
  ['سایتمن', 'سایتمن'],
  ['رئیس واحد', 'رئیس واحد'],
  ['معاون واحد', 'معاون واحد'],
  ['رئیس نوبتکاری', 'رئیس نوبتکاری'],
  ['سرپرست شیفت نوبتکاری', 'رئیس نوبتکاری'],
  ['کارگرسایت', 'کارگر سایت'],
  ['بازرس فنی', 'بازرس فنی'],
  ['مهندسی فرآیند', 'مهندسی فرآیند'],
  ['مهندسی عمومی', 'مهندسی عمومی'],
];

export const KIMIA_MTBE_EXTRA_NON_OFFICIAL: ReadonlyArray<{
  normalizedTitle: string;
  cleanTitle: string;
  expectedHeadcount: number;
}> = [
  { normalizedTitle: 'تعمیرات ابزاردقیق', cleanTitle: 'تعمیرات ابزاردقیق', expectedHeadcount: 12 },
  { normalizedTitle: 'تکنسین برق', cleanTitle: 'تکنسین برق', expectedHeadcount: 8 },
  { normalizedTitle: 'مهندس برق', cleanTitle: 'مهندس برق', expectedHeadcount: 4 },
  { normalizedTitle: 'مکانیک', cleanTitle: 'مکانیک', expectedHeadcount: 18 },
];

export function normalizeKimiaSheetTitle(raw: string): string {
  return String(raw || '')
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/شرکت\s+کیمیا\s+واحد\s*:?\s*(CA|MTBE)?/gi, ' ')
    .replace(/\b(CA|MTBE)\b/gi, ' ')
    .replace(/[:;؛،,.()\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/برد\s+من/g, 'بردمن')
    .replace(/بازرسی\s+فنی/g, 'بازرس فنی')
    .replace(/رییس/g, 'رئیس')
    .replace(/ریئس/g, 'رئیس')
    .replace(/کارگر\s+سایت/g, 'کارگرسایت')
    .replace(/نمونه\s+گیر\s+آزمایشگاه/g, 'نمونه گیرآزمایشگاه')
    .replace(/نمونه\s+گیرآزمایشگاه/g, 'نمونه گیرآزمایشگاه')
    .replace(/ابزار\s+دقیق/g, 'ابزاردقیق')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface KimiaHeadcountDiffRow {
  unitName: string;
  jobId: string;
  title: string;
  isOfficial: boolean;
  officialHeadcount: number;
  profileHeadcount: number | null;
  diff: number | null;
  headcountSource: string | null;
}

export interface KimiaReconciliationReport {
  batchId: string;
  executedAt: string;
  auditRowsWritten: number;
  totalRfrBefore: number;
  totalRfrAfter: number;
  kimiaRfrBefore: number;
  kimiaRfrAfter: number;
  movedRfrCount: number;
  movedActivitiesCount: number;
  mergedJobs: Array<{
    unitName: string;
    sourceJobId: string;
    sourceTitle: string;
    targetJobId: string;
    targetTitle: string;
    movedRfr: number;
    movedActivities: number;
    sourceHeadcount: number;
  }>;
  deactivatedIndexSheets: Array<{ unitName: string; jobId: string; title: string }>;
  normalizedMtbeNonOfficialJobs: Array<{
    jobId: string;
    previousTitle: string;
    cleanTitle: string;
    workerCount: number;
    profileHeadcount: number;
    rfrCount: number;
  }>;
  closedQueueRows: Array<{ id: number; profileJobId: string; previousStatus: string; newStatus: string }>;
  kimiaOfficialJobsAfter: number;
  kimiaNonOfficialMtbeJobsAfter: number;
  kimiaActiveJobsByUnit: Array<{ unitName: string; officialCount: number; nonOfficialCount: number }>;
  headcountDiffCsvPath: string;
  headcountDiffRows: KimiaHeadcountDiffRow[];
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

type JobDbRow = SqlRow & {
  id: string;
  unit_id: string;
  unit_name: string;
  title: string;
  is_official: boolean;
  source: string | null;
  worker_count: number;
  profile_headcount: number | null;
  headcount_source: string | null;
  is_active: boolean;
  rfr_count: number;
  act_count: number;
};

export async function runKimiaCaMtbeReconciliation(options?: {
  syncLocalDb?: boolean;
  writeCsv?: boolean;
  reportPath?: string;
}): Promise<KimiaReconciliationReport> {
  const syncLocalDb = options?.syncLocalDb !== false;
  const writeCsv = options?.writeCsv !== false;
  const reportPath = options?.reportPath || path.join(process.cwd(), 'data', 'reports', 'kimia-headcount-diff.csv');

  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const batchId = KIMIA_CA_MTBE_BATCH_ID;
  const executedAt = new Date().toISOString();
  let report!: KimiaReconciliationReport;

  await withDbTransaction(async (run) => {
    const existingBatch = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM audit_log WHERE batch_id = $1;`,
      [batchId]
    );
    if (Number(existingBatch[0]?.cnt ?? 0) > 0) {
      throw new Error(
        `بسته‌ی تطبیق کیمیا (${batchId}) قبلاً اجرا شده است. برای اجرای مجدد ابتدا rollback کنید.`
      );
    }

    const [rfrBeforeRow] = await run<SqlRow & { total_rfr: number; kimia_rfr: number }>(`
      SELECT
        (SELECT COUNT(*)::int FROM risk_factor_results) AS total_rfr,
        (
          SELECT COUNT(*)::int
          FROM risk_factor_results rfr
          INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
          INNER JOIN exposure_jobs j ON j.id = ra.job_id
          WHERE j.complex_id = '${KIMIA_COMPLEX_ID}'
        ) AS kimia_rfr;
    `);
    const totalRfrBefore = Number(rfrBeforeRow?.total_rfr ?? 0);
    const kimiaRfrBefore = Number(rfrBeforeRow?.kimia_rfr ?? 0);

    let auditRowsWritten = 0;
    const writeAudit = async (entry: {
      entity: string;
      entityId: string;
      action: string;
      fieldName?: string | null;
      beforeJson?: unknown;
      afterJson?: unknown;
      reason: string;
    }) => {
      await run(
        `
        INSERT INTO audit_log (
          entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id
        ) VALUES ($1, $2, $3, $4, 'expert', $5::jsonb, $6::jsonb, $7, 'kimia_expert_decision', $8);
        `,
        [
          entry.entity,
          entry.entityId,
          entry.action,
          entry.fieldName ?? null,
          entry.beforeJson === undefined ? null : JSON.stringify(entry.beforeJson),
          entry.afterJson === undefined ? null : JSON.stringify(entry.afterJson),
          entry.reason,
          batchId,
        ]
      );
      auditRowsWritten += 1;
    };

    const caMtbeJobs = await run<JobDbRow>(
      `
      SELECT
        j.id, j.unit_id, u.name AS unit_name, j.title, j.is_official, j.source,
        j.worker_count, j.profile_headcount, j.headcount_source, j.is_active,
        (
          SELECT COUNT(*)::int
          FROM risk_factor_results rfr
          INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
          WHERE ra.job_id = j.id
        ) AS rfr_count,
        (
          SELECT COUNT(*)::int
          FROM exposure_job_activities a
          WHERE a.job_id = j.id
        ) AS act_count
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      WHERE j.complex_id = $1
        AND j.unit_id IN ($2, $3)
        AND j.is_active = TRUE
      ORDER BY u.name ASC, j.is_official DESC, j.title ASC;
      `,
      [KIMIA_COMPLEX_ID, CA_UNIT_ID, MTBE_UNIT_ID]
    );

    const officialByUnitAndTitle = new Map<string, JobDbRow>();
    for (const j of caMtbeJobs) {
      if (j.is_official) {
        officialByUnitAndTitle.set(`${j.unit_id}::${normalizeKimiaSheetTitle(j.title)}`, j);
      }
    }

    const mappingTable = new Map<string, string>();
    for (const [sheetNorm, officialTitle] of KIMIA_CA_OFFICIAL_MAP) {
      mappingTable.set(`${CA_UNIT_ID}::${sheetNorm}`, officialTitle);
    }
    for (const [sheetNorm, officialTitle] of KIMIA_MTBE_OFFICIAL_MAP) {
      mappingTable.set(`${MTBE_UNIT_ID}::${sheetNorm}`, officialTitle);
    }

    const mergedJobs: KimiaReconciliationReport['mergedJobs'] = [];
    const deactivatedIndexSheets: KimiaReconciliationReport['deactivatedIndexSheets'] = [];
    const normalizedMtbeNonOfficialJobs: KimiaReconciliationReport['normalizedMtbeNonOfficialJobs'] = [];
    let movedRfrCount = 0;
    let movedActivitiesCount = 0;

    for (const src of caMtbeJobs) {
      if (src.is_official) continue;

      const normTitle = normalizeKimiaSheetTitle(src.title);

      // Index/TOC sheet ("لیست مشاغل") with 0 RFR & 0 exposures: soft-deactivate cleanly
      if (normTitle === 'لیست مشاغل' && Number(src.rfr_count) === 0) {
        await run(
          `UPDATE exposure_jobs SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
          [src.id]
        );
        await writeAudit({
          entity: 'exposure_jobs',
          entityId: src.id,
          action: 'deactivate_index_sheet',
          fieldName: 'is_active',
          beforeJson: { is_active: true, title: src.title, unit_name: src.unit_name },
          afterJson: { is_active: false },
          reason: `غیرفعال‌سازی برگه‌ی فهرست «${src.title}» در واحد ${src.unit_name} (بدون مواجهه و بدون ردیف ریسک؛ شغل واقعی نیست).`,
        });
        deactivatedIndexSheets.push({ unitName: src.unit_name, jobId: src.id, title: src.title });
        continue;
      }

      // Check deterministic official mapping
      const officialTargetTitle = mappingTable.get(`${src.unit_id}::${normTitle}`);
      if (officialTargetTitle) {
        const target = officialByUnitAndTitle.get(
          `${src.unit_id}::${normalizeKimiaSheetTitle(officialTargetTitle)}`
        );
        if (!target || target.id === src.id) {
          throw new Error(`شغل رسمی مقصد برای «${src.title}» (${officialTargetTitle}) در ${src.unit_name} یافت نشد.`);
        }

        const reason = `تصمیم کارشناس کیمیا (${src.unit_name}): ادغام شناسنامه‌ی «${src.title}» در شغل رسمی «${target.title}» (${target.id}).`;

        const movedActs = await run<SqlRow & { id: string }>(
          `
          UPDATE exposure_job_activities
          SET job_id = $2, updated_at = CURRENT_TIMESTAMP
          WHERE job_id = $1
          RETURNING id;
          `,
          [src.id, target.id]
        );
        const movedExps = await run<SqlRow & { id: string }>(
          `
          UPDATE exposure_activity_exposures
          SET job_id = $2, updated_at = CURRENT_TIMESTAMP
          WHERE job_id = $1
          RETURNING id;
          `,
          [src.id, target.id]
        );
        const movedActivityIds = movedActs.map((r) => String(r.id));
        const movedExposureIds = movedExps.map((r) => String(r.id));

        const srcAssessments = await run<SqlRow & { id: number; version: number; merged_from_job_id: string | null }>(
          `SELECT id, version, merged_from_job_id FROM risk_assessments WHERE job_id = $1 ORDER BY version ASC, id ASC;`,
          [src.id]
        );
        const [maxVer] = await run<SqlRow & { max_ver: number }>(
          `SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM risk_assessments WHERE job_id = $1;`,
          [target.id]
        );
        let nextVer = Number(maxVer?.max_ver ?? 0) + 1;
        let jobMovedRfr = 0;
        for (let idx = 0; idx < srcAssessments.length; idx += 1) {
          const sa = srcAssessments[idx];
          const [cntRow] = await run<SqlRow & { cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE assessment_id = $1;`,
            [sa.id]
          );
          jobMovedRfr += Number(cntRow?.cnt ?? 0);
          await run(
            `
            UPDATE risk_assessments
            SET job_id = $2, version = $3, merged_from_job_id = COALESCE(merged_from_job_id, $4)
            WHERE id = $1;
            `,
            [sa.id, target.id, nextVer, src.id]
          );
          await writeAudit({
            entity: 'risk_assessments',
            entityId: String(sa.id),
            action: 'move_assessment_kimia_merge',
            fieldName: 'job_id',
            beforeJson: {
              job_id: src.id,
              version: Number(sa.version),
              merged_from_job_id: sa.merged_from_job_id,
            },
            afterJson: {
              job_id: target.id,
              version: nextVer,
              moved_from: src.id,
              moved_activity_ids: idx === 0 ? movedActivityIds : [],
              moved_exposure_ids: idx === 0 ? movedExposureIds : [],
            },
            reason,
          });
          nextVer += 1;
        }
        if (srcAssessments.length === 0 && (movedActivityIds.length > 0 || movedExposureIds.length > 0)) {
          await writeAudit({
            entity: 'exposure_job_activities',
            entityId: src.id,
            action: 'move_activities_kimia_merge',
            fieldName: 'job_id',
            beforeJson: { job_id: src.id },
            afterJson: {
              job_id: target.id,
              moved_activity_ids: movedActivityIds,
              moved_exposure_ids: movedExposureIds,
            },
            reason,
          });
        }

        // Preserve full original title in job_alias
        const [aliasRow] = await run<SqlRow & { id: number }>(
          `
          INSERT INTO job_alias (job_id, alias_title, source_unit_id, source, batch_id)
          SELECT $1, $2, $3, 'kimia_expert_decision', $4
          WHERE NOT EXISTS (
            SELECT 1 FROM job_alias WHERE job_id = $1 AND alias_title = $2
          )
          RETURNING id;
          `,
          [target.id, src.title, src.unit_id, batchId]
        );
        if (aliasRow) {
          await writeAudit({
            entity: 'job_alias',
            entityId: String(aliasRow.id),
            action: 'insert_job_alias',
            afterJson: { job_id: target.id, alias_title: src.title },
            reason,
          });
        }

        // Record profile headcount on official job; only replace worker_count if official was 0/null
        const srcHc = Number(src.worker_count ?? 0);
        const nextProfileHc = Number(target.profile_headcount ?? 0) > 0
          ? Number(target.profile_headcount) + srcHc
          : srcHc;
        const shouldBackfillOfficialWc = !target.worker_count || target.worker_count <= 0;

        await run(
          `
          UPDATE exposure_jobs
          SET profile_headcount = $2,
              worker_count = CASE WHEN COALESCE(worker_count, 0) <= 0 THEN $2 ELSE worker_count END,
              headcount_source = CASE WHEN COALESCE(worker_count, 0) <= 0 THEN 'شناسنامه' ELSE headcount_source END,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [target.id, nextProfileHc]
        );
        await writeAudit({
          entity: 'exposure_jobs',
          entityId: target.id,
          action: 'update_profile_headcount',
          fieldName: 'profile_headcount',
          beforeJson: {
            worker_count: target.worker_count,
            profile_headcount: target.profile_headcount,
            headcount_source: target.headcount_source,
          },
          afterJson: {
            worker_count: shouldBackfillOfficialWc ? nextProfileHc : target.worker_count,
            profile_headcount: nextProfileHc,
            headcount_source: shouldBackfillOfficialWc ? 'شناسنامه' : target.headcount_source,
          },
          reason,
        });
        target.profile_headcount = nextProfileHc;
        if (shouldBackfillOfficialWc) {
          target.worker_count = nextProfileHc;
          target.headcount_source = 'شناسنامه';
        }

        // Soft deactivate merged profile job (never delete physically)
        await run(
          `
          UPDATE exposure_jobs
          SET is_active = FALSE, merged_into_job_id = $2, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [src.id, target.id]
        );
        await writeAudit({
          entity: 'exposure_jobs',
          entityId: src.id,
          action: 'merge_job_deactivate',
          fieldName: 'merged_into_job_id',
          beforeJson: { is_active: true, merged_into_job_id: null },
          afterJson: { is_active: false, merged_into_job_id: target.id },
          reason,
        });

        movedActivitiesCount += movedActs.length;
        movedRfrCount += jobMovedRfr;
        mergedJobs.push({
          unitName: src.unit_name,
          sourceJobId: src.id,
          sourceTitle: src.title,
          targetJobId: target.id,
          targetTitle: target.title,
          movedRfr: jobMovedRfr,
          movedActivities: movedActs.length,
          sourceHeadcount: srcHc,
        });
        continue;
      }

      // Check 4 real extra MTBE jobs (keep active with is_official=false, source='شناسنامه', clean title, alias=original)
      if (src.unit_id === MTBE_UNIT_ID) {
        const extraSpec = KIMIA_MTBE_EXTRA_NON_OFFICIAL.find((e) => e.normalizedTitle === normTitle);
        if (extraSpec) {
          const prevTitle = src.title;
          const prevWc = Number(src.worker_count ?? 0);
          const nextHc = extraSpec.expectedHeadcount;

          if (prevTitle !== extraSpec.cleanTitle) {
            const [aliasRow] = await run<SqlRow & { id: number }>(
              `
              INSERT INTO job_alias (job_id, alias_title, source_unit_id, source, batch_id)
              SELECT $1, $2, $3, 'kimia_expert_decision', $4
              WHERE NOT EXISTS (
                SELECT 1 FROM job_alias WHERE job_id = $1 AND alias_title = $2
              )
              RETURNING id;
              `,
              [src.id, prevTitle, src.unit_id, batchId]
            );
            if (aliasRow) {
              await writeAudit({
                entity: 'job_alias',
                entityId: String(aliasRow.id),
                action: 'insert_job_alias',
                afterJson: { job_id: src.id, alias_title: prevTitle },
                reason: `نگهداری عنوان اصلی شناسنامه‌ی اضافی MTBE «${prevTitle}» در job_alias`,
              });
            }
          }

          await run(
            `
            UPDATE exposure_jobs
            SET title = $2,
                is_official = FALSE,
                source = 'شناسنامه',
                worker_count = $3,
                profile_headcount = $3,
                headcount_source = 'شناسنامه',
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [src.id, extraSpec.cleanTitle, nextHc]
          );
          await writeAudit({
            entity: 'exposure_jobs',
            entityId: src.id,
            action: 'normalize_extra_mtbe_job',
            fieldName: 'title',
            beforeJson: {
              title: prevTitle,
              is_official: src.is_official,
              source: src.source,
              worker_count: prevWc,
              profile_headcount: src.profile_headcount,
              headcount_source: src.headcount_source,
            },
            afterJson: {
              title: extraSpec.cleanTitle,
              is_official: false,
              source: 'شناسنامه',
              worker_count: nextHc,
              profile_headcount: nextHc,
              headcount_source: 'شناسنامه',
            },
            reason: `ثبت شغل واقعی اضافی MTBE خارج از فهرست رسمی با عنوان نرمال‌شده «${extraSpec.cleanTitle}» و نفرات شناسنامه (${nextHc}).`,
          });

          normalizedMtbeNonOfficialJobs.push({
            jobId: src.id,
            previousTitle: prevTitle,
            cleanTitle: extraSpec.cleanTitle,
            workerCount: nextHc,
            profileHeadcount: nextHc,
            rfrCount: Number(src.rfr_count),
          });
        }
      }
    }

    // Close all pending job_matching_review_queue rows for CA and MTBE
    const pendingQueueRows = await run<SqlRow & {
      id: number;
      unit_id: string;
      profile_job_id: string;
      status: string;
      resolved_job_id: string | null;
    }>(
      `
      SELECT id, unit_id, profile_job_id, status, resolved_job_id
      FROM job_matching_review_queue
      WHERE complex_id = $1
        AND unit_id IN ($2, $3)
        AND status = 'pending'
      ORDER BY id ASC;
      `,
      [KIMIA_COMPLEX_ID, CA_UNIT_ID, MTBE_UNIT_ID]
    );

    const closedQueueRows: KimiaReconciliationReport['closedQueueRows'] = [];
    for (const q of pendingQueueRows) {
      const mergedMatch = mergedJobs.find((m) => m.sourceJobId === q.profile_job_id);
      const resolvedId = mergedMatch ? mergedMatch.targetJobId : q.profile_job_id;
      await run(
        `
        UPDATE job_matching_review_queue
        SET status = $2,
            resolved_job_id = $3,
            resolved_by = 'expert',
            resolved_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [q.id, KIMIA_QUEUE_DECISION_STATUS, resolvedId]
      );
      await writeAudit({
        entity: 'job_matching_review_queue',
        entityId: String(q.id),
        action: 'close_kimia_queue_row',
        fieldName: 'status',
        beforeJson: { status: q.status, resolved_job_id: q.resolved_job_id },
        afterJson: { status: KIMIA_QUEUE_DECISION_STATUS, resolved_job_id: resolvedId },
        reason: `بستن ردیف صف بررسی کیمیا بر اساس فهرست رسمی کیمیا (id=${q.id}).`,
      });
      closedQueueRows.push({
        id: Number(q.id),
        profileJobId: q.profile_job_id,
        previousStatus: q.status,
        newStatus: KIMIA_QUEUE_DECISION_STATUS,
      });
    }

    // Verification after mutations
    const [rfrAfterRow] = await run<SqlRow & { total_rfr: number; kimia_rfr: number }>(`
      SELECT
        (SELECT COUNT(*)::int FROM risk_factor_results) AS total_rfr,
        (
          SELECT COUNT(*)::int
          FROM risk_factor_results rfr
          INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
          INNER JOIN exposure_jobs j ON j.id = ra.job_id
          WHERE j.complex_id = '${KIMIA_COMPLEX_ID}'
        ) AS kimia_rfr;
    `);
    const totalRfrAfter = Number(rfrAfterRow?.total_rfr ?? 0);
    const kimiaRfrAfter = Number(rfrAfterRow?.kimia_rfr ?? 0);

    if (totalRfrAfter !== totalRfrBefore || kimiaRfrAfter !== kimiaRfrBefore) {
      throw new Error(
        `عدم تطابق تعداد ردیف‌های ریسک! کل: ${totalRfrBefore} -> ${totalRfrAfter} | کیمیا: ${kimiaRfrBefore} -> ${kimiaRfrAfter}`
      );
    }

    const byUnit = await run<SqlRow & { unit_name: string; official_count: number; non_official_count: number }>(
      `
      SELECT
        u.name AS unit_name,
        COUNT(*) FILTER (WHERE j.is_official = TRUE)::int AS official_count,
        COUNT(*) FILTER (WHERE j.is_official = FALSE)::int AS non_official_count
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      WHERE j.complex_id = $1 AND j.is_active = TRUE AND u.is_active = TRUE
      GROUP BY u.name
      ORDER BY u.name ASC;
      `,
      [KIMIA_COMPLEX_ID]
    );

    const kimiaOfficialJobsAfter = byUnit.reduce((s, u) => s + Number(u.official_count), 0);
    const kimiaNonOfficialMtbeJobsAfter = Number(
      byUnit.find((u) => u.unit_name === 'MTBE')?.non_official_count ?? 0
    );

    // Build headcount diff report rows for CA & MTBE
    const hcRows = await run<SqlRow & {
      unit_name: string;
      job_id: string;
      title: string;
      is_official: boolean;
      worker_count: number;
      profile_headcount: number | null;
      headcount_source: string | null;
    }>(
      `
      SELECT
        u.name AS unit_name, j.id AS job_id, j.title, j.is_official,
        j.worker_count, j.profile_headcount, j.headcount_source
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      WHERE j.complex_id = $1 AND j.unit_id IN ($2, $3) AND j.is_active = TRUE
      ORDER BY u.name ASC, j.is_official DESC,
        ABS(COALESCE(j.profile_headcount, j.worker_count) - j.worker_count) DESC,
        j.title ASC;
      `,
      [KIMIA_COMPLEX_ID, CA_UNIT_ID, MTBE_UNIT_ID]
    );

    const headcountDiffRows: KimiaHeadcountDiffRow[] = hcRows.map((r) => {
      const off = r.is_official ? Number(r.worker_count ?? 0) : 0;
      const prof = r.profile_headcount === null ? null : Number(r.profile_headcount);
      const diff = prof === null ? null : prof - off;
      return {
        unitName: r.unit_name,
        jobId: r.job_id,
        title: r.title,
        isOfficial: Boolean(r.is_official),
        officialHeadcount: off,
        profileHeadcount: prof,
        diff,
        headcountSource: r.headcount_source,
      };
    });

    if (writeCsv) {
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      const diffLines = [
        ['واحد', 'شغل', 'رسمی', 'شناسنامه', 'اختلاف', 'وضعیت', 'شناسه شغل', 'منبع نفرات']
          .map(csvEscape)
          .join(','),
        ...headcountDiffRows
          .filter((r) => !r.isOfficial || (r.profileHeadcount !== null && r.diff !== 0))
          .map((r) =>
            [
              r.unitName,
              r.title,
              r.isOfficial ? r.officialHeadcount : 0,
              r.profileHeadcount ?? '',
              r.diff ?? '',
              r.isOfficial ? 'رسمی' : 'خارج از فهرست رسمی (شناسنامه)',
              r.jobId,
              r.headcountSource || '',
            ]
              .map(csvEscape)
              .join(',')
          ),
      ];
      fs.writeFileSync(reportPath, '\uFEFF' + diffLines.join('\r\n'), 'utf8');
    }

    report = {
      batchId,
      executedAt,
      auditRowsWritten,
      totalRfrBefore,
      totalRfrAfter,
      kimiaRfrBefore,
      kimiaRfrAfter,
      movedRfrCount,
      movedActivitiesCount,
      mergedJobs,
      deactivatedIndexSheets,
      normalizedMtbeNonOfficialJobs,
      closedQueueRows,
      kimiaOfficialJobsAfter,
      kimiaNonOfficialMtbeJobsAfter,
      kimiaActiveJobsByUnit: byUnit.map((u) => ({
        unitName: u.unit_name,
        officialCount: Number(u.official_count),
        nonOfficialCount: Number(u.non_official_count),
      })),
      headcountDiffCsvPath: reportPath,
      headcountDiffRows,
    };
  });

  if (syncLocalDb) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }

  return report;
}

export async function rollbackKimiaCaMtbeReconciliation(): Promise<{
  batchId: string;
  revertedRows: number;
}> {
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const batchId = KIMIA_CA_MTBE_BATCH_ID;
  let revertedRows = 0;

  await withDbTransaction(async (run) => {
    const entries = await run<SqlRow & {
      id: number;
      entity: string;
      entity_id: string;
      action: string;
      before_json: Record<string, unknown> | null;
      after_json: Record<string, unknown> | null;
    }>(
      `SELECT id, entity, entity_id, action, before_json, after_json FROM audit_log WHERE batch_id = $1 ORDER BY id DESC;`,
      [batchId]
    );

    for (const e of entries) {
      if (e.entity === 'job_matching_review_queue' && e.action === 'close_kimia_queue_row') {
        await run(
          `UPDATE job_matching_review_queue SET status = $2, resolved_job_id = $3, resolved_by = NULL, resolved_at = NULL WHERE id = $1;`,
          [Number(e.entity_id), String(e.before_json?.status ?? 'pending'), (e.before_json?.resolved_job_id as string) ?? null]
        );
      } else if (e.entity === 'exposure_jobs' && e.action === 'merge_job_deactivate') {
        await run(
          `UPDATE exposure_jobs SET is_active = TRUE, merged_into_job_id = NULL WHERE id = $1;`,
          [e.entity_id]
        );
      } else if (e.entity === 'exposure_jobs' && e.action === 'deactivate_index_sheet') {
        await run(`UPDATE exposure_jobs SET is_active = TRUE WHERE id = $1;`, [e.entity_id]);
      } else if (e.entity === 'exposure_jobs' && e.action === 'update_profile_headcount') {
        await run(
          `UPDATE exposure_jobs SET worker_count = $2, profile_headcount = $3, headcount_source = $4 WHERE id = $1;`,
          [
            e.entity_id,
            Number(e.before_json?.worker_count ?? 1),
            e.before_json?.profile_headcount === null ? null : Number(e.before_json?.profile_headcount),
            (e.before_json?.headcount_source as string | null) ?? null,
          ]
        );
      } else if (e.entity === 'exposure_jobs' && e.action === 'normalize_extra_mtbe_job') {
        await run(
          `UPDATE exposure_jobs SET title = $2, is_official = $3, source = $4, worker_count = $5, profile_headcount = $6, headcount_source = $7 WHERE id = $1;`,
          [
            e.entity_id,
            String(e.before_json?.title ?? ''),
            Boolean(e.before_json?.is_official ?? false),
            (e.before_json?.source as string | null) ?? null,
            Number(e.before_json?.worker_count ?? 1),
            e.before_json?.profile_headcount === null ? null : Number(e.before_json?.profile_headcount),
            (e.before_json?.headcount_source as string | null) ?? null,
          ]
        );
      } else if (e.entity === 'risk_assessments' && e.action === 'move_assessment_kimia_merge') {
        const prevJobId = String(e.before_json?.job_id ?? '');
        const prevVer = e.before_json?.version;
        const prevMergedFrom = (e.before_json?.merged_from_job_id as string | null) ?? null;
        if (prevVer !== undefined && prevVer !== null) {
          await run(
            `UPDATE risk_assessments SET job_id = $2, version = $3, merged_from_job_id = $4 WHERE id = $1;`,
            [Number(e.entity_id), prevJobId, Number(prevVer), prevMergedFrom]
          );
        } else {
          await run(`UPDATE risk_assessments SET job_id = $2, merged_from_job_id = $3 WHERE id = $1;`, [
            Number(e.entity_id),
            prevJobId,
            prevMergedFrom,
          ]);
        }
        const movedActivityIds = Array.isArray(e.after_json?.moved_activity_ids)
          ? (e.after_json?.moved_activity_ids as string[])
          : null;
        if (movedActivityIds && movedActivityIds.length > 0) {
          await run(`UPDATE exposure_job_activities SET job_id = $2 WHERE id = ANY($1::text[]);`, [
            movedActivityIds,
            prevJobId,
          ] as unknown as SqlParam[]);
        } else if (movedActivityIds === null) {
          await run(`UPDATE exposure_job_activities SET job_id = $2 WHERE job_id = $1;`, [
            String(e.after_json?.job_id ?? ''),
            prevJobId,
          ] as unknown as SqlParam[]);
        }
        const movedExposureIds = Array.isArray(e.after_json?.moved_exposure_ids)
          ? (e.after_json?.moved_exposure_ids as string[])
          : [];
        if (movedExposureIds.length > 0) {
          await run(`UPDATE exposure_activity_exposures SET job_id = $2 WHERE id = ANY($1::text[]);`, [
            movedExposureIds,
            prevJobId,
          ] as unknown as SqlParam[]);
        }
      } else if (e.entity === 'exposure_job_activities' && e.action === 'move_activities_kimia_merge') {
        const prevJobId = String(e.before_json?.job_id ?? '');
        const movedActivityIds = Array.isArray(e.after_json?.moved_activity_ids)
          ? (e.after_json?.moved_activity_ids as string[])
          : [];
        const movedExposureIds = Array.isArray(e.after_json?.moved_exposure_ids)
          ? (e.after_json?.moved_exposure_ids as string[])
          : [];
        if (movedActivityIds.length > 0) {
          await run(`UPDATE exposure_job_activities SET job_id = $2 WHERE id = ANY($1::text[]);`, [
            movedActivityIds,
            prevJobId,
          ] as unknown as SqlParam[]);
        }
        if (movedExposureIds.length > 0) {
          await run(`UPDATE exposure_activity_exposures SET job_id = $2 WHERE id = ANY($1::text[]);`, [
            movedExposureIds,
            prevJobId,
          ] as unknown as SqlParam[]);
        }
      } else if (e.entity === 'job_alias' && e.action === 'insert_job_alias') {
        await run(`DELETE FROM job_alias WHERE id = $1;`, [Number(e.entity_id)]);
      }
      revertedRows += 1;
    }

    await run(`DELETE FROM audit_log WHERE batch_id = $1;`, [batchId]);
  });

  await syncPostgresHierarchySnapshotToLocalJson();
  return { batchId, revertedRows };
}
