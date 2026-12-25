import 'dotenv/config';
import {
  closeDbConnections,
  executeSql,
  withDbTransaction,
  type SqlParam,
} from '../src/db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../src/db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../src/db/relationalCohraSync.ts';
import {
  formatRiskRankFa,
  recordJobChange,
  type JobChangeEventType,
  type JobChangeEntityType,
  type JobChangeSource,
} from '../src/server/jobChangeHistoryService.ts';

interface MigrationStats {
  activeJobsFound: number;
  baselineInserted: number;
  baselineSkippedExisting: number;
  reconstructedByBatch: Record<string, number>;
  reconstructedByEventType: Record<string, number>;
  totalReconstructedInserted: number;
  skippedNoJobId: number;
  alreadyReconstructedSkipped: boolean;
}

const MIGRATION_AUDIT_BATCH = 'job-change-history-initial-migration-v1';

async function runMigration(): Promise<MigrationStats> {
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const stats: MigrationStats = {
    activeJobsFound: 0,
    baselineInserted: 0,
    baselineSkippedExisting: 0,
    reconstructedByBatch: {},
    reconstructedByEventType: {},
    totalReconstructedInserted: 0,
    skippedNoJobId: 0,
    alreadyReconstructedSkipped: false,
  };

  await withDbTransaction(async (run) => {
    // Load lookup maps for job titles and RFR -> job_id
    const allJobs = await run<{
      id: string;
      title: string;
      complex_id: string;
      unit_id: string;
      is_active: boolean;
      is_official: boolean;
      worker_count: number | null;
      profile_headcount: number | null;
      merged_into_job_id: string | null;
    }>(`
      SELECT id, title, complex_id, unit_id, is_active, is_official, worker_count, profile_headcount, merged_into_job_id
      FROM exposure_jobs
      ORDER BY id ASC;
    `);
    const jobTitleById = new Map(allJobs.map((j) => [j.id, j.title]));
    const activeJobs = allJobs.filter((j) => j.is_active);
    stats.activeJobsFound = activeJobs.length;

    // 1. Existing baseline snapshots (for idempotency)
    const existingBaselines = await run<{ job_id: string }>(
      `SELECT DISTINCT job_id FROM job_change_history WHERE event_type = 'baseline_snapshot' AND source = 'initial_migration';`
    );
    const baselineExistsSet = new Set(existingBaselines.map((r) => String(r.job_id)));

    // 2. Gather per-job counts for baseline summaries
    const actCountsRows = await run<{ job_id: string; cnt: number }>(
      `SELECT job_id, COUNT(*)::int AS cnt FROM exposure_job_activities GROUP BY job_id;`
    );
    const actCountByJob = new Map(actCountsRows.map((r) => [String(r.job_id), Number(r.cnt)]));

    const expCountsRows = await run<{ job_id: string; cnt: number }>(
      `SELECT job_id, COUNT(*)::int AS cnt FROM exposure_activity_exposures GROUP BY job_id;`
    );
    const expCountByJob = new Map(expCountsRows.map((r) => [String(r.job_id), Number(r.cnt)]));

    const riskCountsRows = await run<{
      job_id: string;
      total: number;
      lvl1: number;
      lvl2: number;
      lvl3: number;
      lvl4: number;
      lvl5: number;
      unassessed: number;
    }>(`
      SELECT
        ra.job_id,
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE rfr.initial_level_rank = 1)::int AS lvl1,
        COUNT(*) FILTER (WHERE rfr.initial_level_rank = 2)::int AS lvl2,
        COUNT(*) FILTER (WHERE rfr.initial_level_rank = 3)::int AS lvl3,
        COUNT(*) FILTER (WHERE rfr.initial_level_rank = 4)::int AS lvl4,
        COUNT(*) FILTER (WHERE rfr.initial_level_rank = 5)::int AS lvl5,
        COUNT(*) FILTER (WHERE rfr.initial_level_rank IS NULL)::int AS unassessed
      FROM risk_factor_results rfr
      INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
      WHERE COALESCE(rfr.is_superseded, FALSE) = FALSE
      GROUP BY ra.job_id;
    `);
    const riskCountByJob = new Map(riskCountsRows.map((r) => [String(r.job_id), r]));

    for (const job of activeJobs) {
      if (baselineExistsSet.has(job.id)) {
        stats.baselineSkippedExisting += 1;
        continue;
      }
      const actCount = actCountByJob.get(job.id) ?? 0;
      const expCount = expCountByJob.get(job.id) ?? 0;
      const risk = riskCountByJob.get(job.id);
      const headcount = Number(job.worker_count ?? 0);
      const profHc = job.profile_headcount !== null ? Number(job.profile_headcount) : null;

      const riskParts: string[] = [];
      if (risk && risk.total > 0) {
        if (risk.lvl1 > 0) riskParts.push(`قابل قبول: ${risk.lvl1}`);
        if (risk.lvl2 > 0) riskParts.push(`کم‌اهمیت: ${risk.lvl2}`);
        if (risk.lvl3 > 0) riskParts.push(`اهمیت متوسط: ${risk.lvl3}`);
        if (risk.lvl4 > 0) riskParts.push(`مهم: ${risk.lvl4}`);
        if (risk.lvl5 > 0) riskParts.push(`بسیار مهم: ${risk.lvl5}`);
        if (risk.unassessed > 0) riskParts.push(`ارزیابی‌نشده: ${risk.unassessed}`);
      }
      const riskSummary = riskParts.length > 0 ? riskParts.join('، ') : 'بدون ردیف ریسک';
      const hcText =
        profHc !== null && profHc > 0 && profHc !== headcount
          ? `تعداد نفرات رسمی/کل: ${headcount} (شناسنامه: ${profHc})`
          : `تعداد نفرات: ${headcount}`;
      const statusText = job.is_official ? 'رسمی' : 'غیررسمی';

      await recordJobChange(run, {
        jobId: job.id,
        explicitVersionNo: 1,
        batchId: MIGRATION_AUDIT_BATCH,
        source: 'initial_migration',
        actorUserId: null,
        actorUsername: null,
        actorRole: 'migration',
        reason: 'ثبت وضعیت اولیه شناسنامه شغل هنگام راه‌اندازی قابلیت سوابق تغییرات',
        entries: [
          {
            eventType: 'baseline_snapshot',
            entityType: 'job',
            entityId: job.id,
            fieldName: null,
            oldValue: null,
            newValue: `فعال (${statusText}) | ${actCount} فعالیت | ${expCount} مواجهه | ${riskSummary}`,
            summaryFa: `وضعیت اولیه شناسنامه «${job.title}» — ${statusText}، ${hcText}، ${actCount} فعالیت، ${expCount} مواجهه، ریسک‌های فعال: ${riskSummary}`,
            requireDiff: false,
          },
        ],
      });
      stats.baselineInserted += 1;
    }

    // 3. Reconstruct REAL historical events from audit_log (idempotent check)
    const existingRecon = await run<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM job_change_history WHERE version_no = 0 AND actor_role = 'migration';`
    );
    if (Number(existingRecon[0]?.cnt ?? 0) > 0) {
      stats.alreadyReconstructedSkipped = true;
      return;
    }

    // Build RFR id -> { jobId, factorName } map for soft_supersede_duplicate_rfr reconstruction
    const rfrLookupRows = await run<{ id: number; job_id: string; factor_name: string }>(`
      SELECT rfr.id, ra.job_id, rfr.factor_name
      FROM risk_factor_results rfr
      INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id;
    `);
    const rfrLookup = new Map(
      rfrLookupRows.map((r) => [Number(r.id), { jobId: String(r.job_id), factorName: String(r.factor_name) }])
    );

    const auditRows = await run<{
      id: number;
      entity: string;
      entity_id: string;
      action: string;
      field_name: string | null;
      before_json: Record<string, unknown> | null;
      after_json: Record<string, unknown> | null;
      reason: string | null;
      batch_id: string | null;
      created_at: string | Date;
    }>(`
      SELECT id, entity, entity_id, action, field_name, before_json, after_json, reason, batch_id, created_at
      FROM audit_log
      WHERE entity IN ('exposure_jobs', 'risk_factor_results', 'exposure_activity_exposures')
        AND action IN (
          'set_merged_into_job',
          'merge_job_deactivate_queue_a',
          'record_profile_headcount',
          'record_headcount_source',
          'update_profile_headcount_queue_a',
          'backfill_zero_official_worker_count',
          'mark_passport_job',
          'mark_non_official',
          'mark_non_official_queue_b',
          'deactivate_index_sheet',
          'normalize_extra_mtbe_job',
          'soft_supersede_duplicate_rfr',
          'oel_phase4_group_a_inferred_unit',
          'oel_phase4_group_b_expert_unit_ppm',
          'oel_phase4_group_b_expert_unit_mgm3',
          'oel_phase4_group_b_expert_unit_degc',
          'oel_phase4_group_b_expert_unit_mt',
          'oel_phase4_group_b_emf_ut_to_mt',
          'oel_phase4_reclassify_emf_to_wbgt',
          'oel_phase4_reclassify_physical_to_chemical',
          'oel_phase4_fix_wbgt_30lx_typo',
          'oel_phase4_reclassify_factor_category'
        )
      ORDER BY created_at ASC, id ASC;
    `);

    const insertRecon = async (params: {
      jobId: string;
      batchId: string | null;
      eventType: JobChangeEventType;
      entityType: JobChangeEntityType;
      entityId: string | null;
      fieldName: string | null;
      oldValue: string | null;
      newValue: string | null;
      summaryFa: string;
      reason: string | null;
      source: JobChangeSource;
      originJobId?: string | null;
      originJobTitle?: string | null;
      createdAt: string | Date;
    }) => {
      await run(
        `
        INSERT INTO job_change_history (
          job_id, version_no, batch_id, event_type, entity_type, entity_id,
          field_name, old_value, new_value, summary_fa, reason, source,
          origin_job_id, origin_job_title,
          actor_user_id, actor_username, actor_role, created_at
        ) VALUES (
          $1, 0, $2, $3, $4, $5,
          $6, $7, $8, $9, $10, $11,
          $12, $13,
          NULL, NULL, 'migration', $14
        );
        `,
        [
          params.jobId,
          params.batchId,
          params.eventType,
          params.entityType,
          params.entityId,
          params.fieldName,
          params.oldValue,
          params.newValue,
          params.summaryFa,
          params.reason,
          params.source,
          params.originJobId ?? null,
          params.originJobTitle ?? null,
          params.createdAt instanceof Date ? params.createdAt.toISOString() : params.createdAt,
        ] as SqlParam[]
      );
      const bKey = params.batchId || 'no_batch';
      stats.reconstructedByBatch[bKey] = (stats.reconstructedByBatch[bKey] || 0) + 1;
      stats.reconstructedByEventType[params.eventType] =
        (stats.reconstructedByEventType[params.eventType] || 0) + 1;
      stats.totalReconstructedInserted += 1;
    };

    const strOrNull = (v: unknown): string | null => {
      if (v === null || v === undefined) return null;
      if (typeof v === 'object') return JSON.stringify(v);
      const s = String(v).trim();
      return s === '' ? null : s;
    };

    for (const a of auditRows) {
      const b = a.before_json || {};
      const af = a.after_json || {};
      const action = String(a.action);
      const batchId = a.batch_id ? String(a.batch_id) : null;
      const reason = a.reason ? String(a.reason) : null;

      if (a.entity === 'exposure_jobs') {
        const jobId = String(a.entity_id || '').trim();
        if (!jobId) {
          stats.skippedNoJobId += 1;
          continue;
        }
        const jobTitle = jobTitleById.get(jobId) || jobId;

        if (action === 'set_merged_into_job' || action === 'merge_job_deactivate_queue_a') {
          const targetId = strOrNull(af.merged_into_job_id ?? af.value);
          const targetTitle = targetId ? jobTitleById.get(targetId) || targetId : null;
          await insertRecon({
            jobId,
            batchId,
            eventType: 'job_merged',
            entityType: 'job',
            entityId: jobId,
            fieldName: 'merged_into_job_id',
            oldValue: strOrNull(b.merged_into_job_id ?? b.value) || 'فعال',
            newValue: targetId ? `${targetTitle} (${targetId})` : 'ادغام‌شده',
            summaryFa: targetId
              ? `ادغام شغل «${jobTitle}» در شغل «${targetTitle}»`
              : `ادغام شغل «${jobTitle}»`,
            reason,
            source: action === 'merge_job_deactivate_queue_a' ? 'review_queue' : 'job_merge',
            createdAt: a.created_at,
          });
          if (targetId && jobTitleById.has(targetId) && targetId !== jobId) {
            await insertRecon({
              jobId: targetId,
              batchId,
              eventType: 'job_merged',
              entityType: 'job',
              entityId: targetId,
              fieldName: 'merged_from_job_id',
              oldValue: null,
              newValue: `${jobTitle} (${jobId})`,
              summaryFa: `ادغام شغل «${jobTitle}» در این شغل`,
              reason,
              source: action === 'merge_job_deactivate_queue_a' ? 'review_queue' : 'job_merge',
              originJobId: jobId,
              originJobTitle: jobTitle,
              createdAt: a.created_at,
            });
          }
        } else if (
          action === 'record_profile_headcount' ||
          action === 'record_headcount_source' ||
          action === 'update_profile_headcount_queue_a' ||
          action === 'backfill_zero_official_worker_count'
        ) {
          const field =
            a.field_name ||
            (action === 'record_headcount_source'
              ? 'headcount_source'
              : action === 'backfill_zero_official_worker_count'
                ? 'worker_count'
                : 'profile_headcount');
          const oldVal = strOrNull(b[field] ?? b.value);
          const newVal = strOrNull(af[field] ?? af.value);
          if (oldVal === newVal && action !== 'backfill_zero_official_worker_count') continue;
          await insertRecon({
            jobId,
            batchId,
            eventType: 'job_headcount_changed',
            entityType: 'job',
            entityId: jobId,
            fieldName: field,
            oldValue: oldVal,
            newValue: newVal,
            summaryFa: `به‌روزرسانی ${field === 'headcount_source' ? 'منبع تعداد نفرات' : field === 'worker_count' ? 'تعداد نفرات کل' : 'تعداد نفرات شناسنامه'} شغل «${jobTitle}»: ${oldVal ?? '—'} → ${newVal ?? '—'}`,
            reason,
            source: action === 'update_profile_headcount_queue_a' ? 'review_queue' : 'job_merge',
            createdAt: a.created_at,
          });
        } else {
          // status/official updates
          const field = a.field_name || 'is_official';
          const oldVal = strOrNull(b[field] ?? b.is_official ?? b.is_active ?? b.value);
          const newVal = strOrNull(af[field] ?? af.is_official ?? af.is_active ?? af.value);
          await insertRecon({
            jobId,
            batchId,
            eventType: 'job_status_changed',
            entityType: 'job',
            entityId: jobId,
            fieldName: field,
            oldValue: oldVal,
            newValue: newVal,
            summaryFa:
              action === 'mark_non_official_queue_b'
                ? `رد پیشنهاد ادغام و ثبت وضعیت «غیررسمی» برای شغل «${jobTitle}»`
                : action === 'deactivate_index_sheet'
                  ? `غیرفعال‌سازی ردیف برگه فهرست برای شغل «${jobTitle}»`
                  : `تغییر وضعیت شغل «${jobTitle}» (${action})`,
            reason,
            source: action === 'mark_non_official_queue_b' ? 'review_queue' : 'job_merge',
            createdAt: a.created_at,
          });
        }
      } else if (a.entity === 'risk_factor_results') {
        if (action === 'soft_supersede_duplicate_rfr') {
          const rfrId = Number(a.entity_id);
          const meta = rfrLookup.get(rfrId);
          const jobId = meta?.jobId || (typeof b.job_id === 'string' ? b.job_id : '');
          if (!jobId) {
            stats.skippedNoJobId += 1;
            continue;
          }
          const supersededBy = af.superseded_by ?? null;
          await insertRecon({
            jobId,
            batchId,
            eventType: 'risk_superseded',
            entityType: 'risk_result',
            entityId: String(rfrId),
            fieldName: 'is_superseded',
            oldValue: 'فعال',
            newValue: supersededBy ? `جایگزین‌شده با #${String(supersededBy)}` : 'جایگزین‌شده',
            summaryFa: meta
              ? `جایگزینی ردیف تکراری عامل «${meta.factorName}» با نماینده #${String(supersededBy ?? '')}`
              : `جایگزینی ردیف تکراری ریسک #${rfrId}`,
            reason,
            source: 'risk_dedup',
            createdAt: a.created_at,
          });
        } else if (action === 'oel_phase4_reclassify_factor_category') {
          const jobId = strOrNull(b.job_id ?? af.job_id);
          if (!jobId) {
            stats.skippedNoJobId += 1;
            continue;
          }
          const factorName = strOrNull(b.factor_name ?? af.factor_name) || 'عامل ریسک';
          await insertRecon({
            jobId,
            batchId,
            eventType: 'risk_recalculated',
            entityType: 'risk_result',
            entityId: String(a.entity_id),
            fieldName: 'category',
            oldValue: strOrNull(b.category),
            newValue: strOrNull(af.category),
            summaryFa: `انتقال دسته‌بندی ردیف ریسک «${factorName}»: ${strOrNull(b.category) ?? '—'} → ${strOrNull(af.category) ?? '—'}`,
            reason: reason || 'اصلاح OEL',
            source: 'oel_fix',
            createdAt: a.created_at,
          });
        }
      } else if (a.entity === 'exposure_activity_exposures') {
        const jobId = strOrNull(b.job_id ?? af.job_id);
        if (!jobId) {
          stats.skippedNoJobId += 1;
          continue;
        }
        const agentName = strOrNull(b.agent_name ?? af.agent_name) || 'عامل مواجهه';
        let fieldName = 'unit_of_measure';
        let oldVal = strOrNull(b.unit_of_measure);
        let newVal = strOrNull(af.unit_of_measure);
        let summaryFa = `اصلاح واحد اندازه‌گیری «${agentName}»: ${oldVal ?? '—'} → ${newVal ?? '—'}`;

        if (action === 'oel_phase4_reclassify_emf_to_wbgt') {
          fieldName = 'agent_name';
          oldVal = strOrNull(b.agent_name);
          newVal = strOrNull(af.agent_name);
          summaryFa = `انتقال مواجهه از «${oldVal ?? ''}» به «${newVal ?? ''}» (اصلاح واحد °C)`;
        } else if (action === 'oel_phase4_reclassify_physical_to_chemical') {
          fieldName = 'category';
          oldVal = strOrNull(b.category);
          newVal = strOrNull(af.category);
          summaryFa = `انتقال گروه مواجهه «${agentName}» از فیزیکی به شیمیایی`;
        } else if (action === 'oel_phase4_fix_wbgt_30lx_typo') {
          fieldName = 'exposure_amount';
          oldVal = strOrNull(b.exposure_amount);
          newVal = strOrNull(af.exposure_amount);
          summaryFa = `اصلاح غلط تایپی مقدار مواجهه «${agentName}»: ${oldVal ?? '—'} → ${newVal ?? '—'}`;
        } else if (action === 'oel_phase4_group_b_emf_ut_to_mt') {
          fieldName = 'exposure_amount';
          oldVal = strOrNull(b.exposure_amount);
          newVal = strOrNull(af.exposure_amount);
          summaryFa = `تبدیل مقدار مواجهه «${agentName}» از µT به mT`;
        }

        await insertRecon({
          jobId,
          batchId,
          eventType: 'exposure_updated',
          entityType: 'exposure',
          entityId: String(a.entity_id),
          fieldName,
          oldValue: oldVal,
          newValue: newVal,
          summaryFa,
          reason: reason || 'اصلاح OEL',
          source: 'oel_fix',
          createdAt: a.created_at,
        });
      }
    }

    // Write audit_log entry for the migration run itself
    await run(
      `
      INSERT INTO audit_log (
        entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id
      ) VALUES (
        'job_change_history', 'INITIAL_MIGRATION', 'job_change_history_migrated', NULL,
        'migration', NULL, $1::jsonb,
        'ایجاد وضعیت اولیه شناسنامه برای مشاغل فعال و بازسازی سوابق واقعی از audit_log',
        'initial_migration', $2
      );
      `,
      [JSON.stringify(stats), MIGRATION_AUDIT_BATCH]
    );
  });

  return stats;
}

runMigration()
  .then(async (stats) => {
    const [totalRow] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM job_change_history;`
    );
    console.log(
      JSON.stringify(
        {
          ok: true,
          ...stats,
          totalJobChangeHistoryRows: Number(totalRow?.cnt ?? 0),
        },
        null,
        2
      )
    );
    await closeDbConnections();
  })
  .catch(async (err) => {
    console.error('[migrate-job-history ERROR]', err);
    await closeDbConnections();
    process.exitCode = 1;
  });
