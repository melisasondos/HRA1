import path from 'path';
import { fileURLToPath } from 'url';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { localDb } from '../src/db/localDb.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';
import { syncPostgresHierarchySnapshotToLocalJson } from '../src/server/orgDeduplicationService.ts';
import {
  BARGH_TAHVIE_JOBS,
  TARGET_COMPLEX_ID,
  TARGET_COMPLEX_NAME,
  TARGET_UNIT_NAME,
  TARGET_UNIT_PREFERRED_ID,
  buildOsaNormalizedKey,
} from './add-unit-bargh-tahvie.ts';

export const FIX_BARGH_TAHVIE_BATCH_ID = 'fix-bargh-tahvie-jobs-20261229';

export interface FixBarghTahvieReport {
  batchId: string;
  unitId: string;
  jobsRestored: number;
  jobsUpdated: number;
  jobsUnchanged: number;
  osaRelinked: number;
  osaUnchanged: number;
  auditEntriesCreated: number;
  snapshotSynced: boolean;
}

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

export async function applyFixBarghTahvieJobs(options?: {
  batchId?: string;
  actor?: AuditActor;
}): Promise<FixBarghTahvieReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || FIX_BARGH_TAHVIE_BATCH_ID;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-fix-bargh-tahvie-jobs',
  };

  // Ensure unit UNT-SPT-021 exists and is active/official (no duplicate creation).
  const unitRows = await executeSql<{ id: string; is_active: boolean; is_official: boolean }>(
    `SELECT id, is_active, is_official FROM exposure_units WHERE id = $1 LIMIT 1;`,
    [TARGET_UNIT_PREFERRED_ID]
  );
  if (unitRows.length === 0) {
    throw new Error(`واحد ${TARGET_UNIT_PREFERRED_ID} («${TARGET_UNIT_NAME}») در پایگاه‌داده یافت نشد.`);
  }
  const unitId = unitRows[0].id;

  let jobsRestored = 0;
  let jobsUpdated = 0;
  let jobsUnchanged = 0;
  let osaRelinked = 0;
  let osaUnchanged = 0;
  let auditEntriesCreated = 0;

  for (const spec of BARGH_TAHVIE_JOBS) {
    const totalWorkers = spec.officialWorkers + spec.contractorWorkers;
    const jobNote = `افزوده‌شده از فایل اصلاح‌شدهٔ انواع مشاغل به تفکیک واحدها (تأیید کارشناس) — batch: add-unit-bargh-tahvie-20261229 / fix: ${batchId}`;

    const existing = await executeSql<{
      id: string;
      complex_id: string;
      unit_id: string;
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
    }>(
      `
      SELECT id, complex_id, unit_id, title, role_type, work_type, worker_count,
             official_workers, contractor_workers, is_active, is_official, merged_into_job_id, source
      FROM exposure_jobs
      WHERE id = $1
      LIMIT 1;
      `,
      [spec.preferredId]
    );

    if (existing.length === 0) {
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
          spec.preferredId,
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
        entityId: spec.preferredId,
        action: 'insert_restore',
        actor,
        beforeJson: null,
        afterJson: {
          id: spec.preferredId,
          complex_id: TARGET_COMPLEX_ID,
          unit_id: unitId,
          title: spec.title,
          role_type: spec.roleType,
          work_type: spec.workType,
          worker_count: totalWorkers,
          official_workers: spec.officialWorkers,
          contractor_workers: spec.contractorWorkers,
          is_active: true,
          is_official: true,
          source: 'فهرست رسمی',
        },
        reason: `بازیابی شغل رسمی «${spec.title}» در واحد «${TARGET_UNIT_NAME}» پس از رفع باگ همگام‌سازی syncPostgresHierarchySnapshotToLocalJson`,
        origin: 'system',
        batchId,
      });
      jobsRestored++;
      auditEntriesCreated++;
    } else {
      const cur = existing[0];
      const unchanged =
        cur.complex_id === TARGET_COMPLEX_ID &&
        cur.unit_id === unitId &&
        cur.title === spec.title &&
        cur.role_type === spec.roleType &&
        cur.work_type === spec.workType &&
        Number(cur.worker_count) === totalWorkers &&
        cur.official_workers === spec.officialWorkers &&
        cur.contractor_workers === spec.contractorWorkers &&
        cur.is_active === true &&
        cur.is_official === true &&
        cur.merged_into_job_id === null &&
        cur.source === 'فهرست رسمی';

      if (unchanged) {
        jobsUnchanged++;
      } else {
        await executeSql(
          `
          UPDATE exposure_jobs
          SET
            complex_id = $2,
            unit_id = $3,
            title = $4,
            role_type = $5,
            work_type = $6,
            worker_count = $7,
            official_workers = $8,
            contractor_workers = $9,
            is_active = true,
            is_official = true,
            merged_into_job_id = NULL,
            source = 'فهرست رسمی',
            exposure_notes = $10,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            spec.preferredId,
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
          entityId: spec.preferredId,
          action: 'update',
          actor,
          beforeJson: {
            complex_id: cur.complex_id,
            unit_id: cur.unit_id,
            title: cur.title,
            worker_count: cur.worker_count,
            official_workers: cur.official_workers,
            contractor_workers: cur.contractor_workers,
            is_active: cur.is_active,
            is_official: cur.is_official,
            merged_into_job_id: cur.merged_into_job_id,
            source: cur.source,
          },
          afterJson: {
            complex_id: TARGET_COMPLEX_ID,
            unit_id: unitId,
            title: spec.title,
            worker_count: totalWorkers,
            official_workers: spec.officialWorkers,
            contractor_workers: spec.contractorWorkers,
            is_active: true,
            is_official: true,
            merged_into_job_id: null,
            source: 'فهرست رسمی',
          },
          reason: `هم‌راستاسازی ستون‌های شغل رسمی «${spec.title}» در واحد «${TARGET_UNIT_NAME}»`,
          origin: 'system',
          batchId,
        });
        jobsUpdated++;
        auditEntriesCreated++;
      }
    }

    // Re-link corresponding org_summary_assessment row if matched_job_id became NULL or differs.
    const normKey = buildOsaNormalizedKey(TARGET_COMPLEX_NAME, TARGET_UNIT_NAME, spec.title);
    const osaRows = await executeSql<{
      id: number;
      matched_complex_id: string | null;
      matched_unit_id: string | null;
      matched_job_id: string | null;
      match_status: string;
    }>(
      `
      SELECT id, matched_complex_id, matched_unit_id, matched_job_id, match_status
      FROM org_summary_assessment
      WHERE normalized_key = $1
      LIMIT 1;
      `,
      [normKey]
    );
    if (osaRows.length > 0) {
      const osa = osaRows[0];
      if (
        osa.matched_complex_id === TARGET_COMPLEX_ID &&
        osa.matched_unit_id === unitId &&
        osa.matched_job_id === spec.preferredId &&
        osa.match_status === 'exact'
      ) {
        osaUnchanged++;
      } else {
        await executeSql(
          `
          UPDATE org_summary_assessment
          SET
            matched_complex_id = $2,
            matched_unit_id = $3,
            matched_job_id = $4,
            match_status = 'exact',
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [osa.id, TARGET_COMPLEX_ID, unitId, spec.preferredId]
        );
        await recordAuditEvent({
          entity: 'org_summary_assessment',
          entityId: String(osa.id),
          action: 'relink_job',
          fieldName: 'matched_job_id',
          actor,
          beforeJson: {
            matched_complex_id: osa.matched_complex_id,
            matched_unit_id: osa.matched_unit_id,
            matched_job_id: osa.matched_job_id,
            match_status: osa.match_status,
          },
          afterJson: {
            matched_complex_id: TARGET_COMPLEX_ID,
            matched_unit_id: unitId,
            matched_job_id: spec.preferredId,
            match_status: 'exact',
          },
          reason: `بازپیوند ردیف org_summary_assessment به شغل بازیابی‌شده ${spec.preferredId}`,
          origin: 'system',
          batchId,
        });
        osaRelinked++;
        auditEntriesCreated++;
      }
    }
  }

  let snapshotSynced = false;
  if (localDb.isInitialized()) {
    await syncPostgresHierarchySnapshotToLocalJson();
    snapshotSynced = true;
  }

  return {
    batchId,
    unitId,
    jobsRestored,
    jobsUpdated,
    jobsUnchanged,
    osaRelinked,
    osaUnchanged,
    auditEntriesCreated,
    snapshotSynced,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'fix-bargh-tahvie-jobs.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || FIX_BARGH_TAHVIE_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-fix-bargh-tahvie-jobs';
  applyFixBarghTahvieJobs({
    batchId,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((report) => {
      console.log(JSON.stringify({ report }, null, 2));
    })
    .catch((err) => {
      console.error('[fix-bargh-tahvie-jobs ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
