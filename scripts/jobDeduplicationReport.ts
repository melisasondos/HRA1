import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import { DATA_DIR, POSTGRES_LOCAL_DIR } from '../src/db/index.ts';
import {
  buildJobDeduplicationPlan,
  type DedupeComplexRecord,
  type DedupeJobRecord,
  type DedupeUnitRecord,
} from '../src/services/jobDeduplicationMatcher.ts';

dotenv.config();

type QueryFn = <T extends Record<string, unknown>>(sql: string) => Promise<T[]>;

async function withReadOnlySnapshot<T>(fn: (query: QueryFn) => Promise<T>): Promise<T> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    const pool = new Pool({ connectionString: databaseUrl, max: 3 });
    try {
      return await fn(async <R extends Record<string, unknown>>(sql: string) => {
        const res = await pool.query<R>(sql);
        return res.rows;
      });
    } finally {
      await pool.end();
    }
  }

  if (!fs.existsSync(POSTGRES_LOCAL_DIR)) {
    throw new Error(`Local PGlite directory not found: ${POSTGRES_LOCAL_DIR}`);
  }

  const tmpSnapshot = path.join(os.tmpdir(), `petrohra_dedupe_ro_${process.pid}_${Date.now()}`);
  fs.cpSync(POSTGRES_LOCAL_DIR, tmpSnapshot, { recursive: true });
  const pidFile = path.join(tmpSnapshot, 'postmaster.pid');
  if (fs.existsSync(pidFile)) {
    fs.unlinkSync(pidFile);
  }

  const pg = new PGlite(tmpSnapshot);
  try {
    await pg.waitReady;
    return await fn(async <R extends Record<string, unknown>>(sql: string) => {
      const res = await pg.query<R>(sql);
      return res.rows;
    });
  } finally {
    await pg.close().catch(() => undefined);
    fs.rmSync(tmpSnapshot, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const report = await withReadOnlySnapshot(async (query) => {
    const complexes = await query<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes ORDER BY id;`
    );
    const units = await query<{ id: string; complex_id: string; name: string }>(
      `SELECT id, complex_id, name FROM exposure_units ORDER BY complex_id, id;`
    );
    const jobsRaw = await query<{
      id: string;
      complex_id: string;
      complex_name: string;
      unit_id: string;
      unit_name: string;
      title: string;
      worker_count: number;
      created_at: string;
    }>(`
      SELECT
        j.id,
        j.complex_id,
        c.name AS complex_name,
        j.unit_id,
        u.name AS unit_name,
        j.title,
        j.worker_count,
        j.created_at::text AS created_at
      FROM exposure_jobs j
      JOIN exposure_complexes c ON c.id = j.complex_id
      JOIN exposure_units u ON u.id = j.unit_id
      ORDER BY j.complex_id, j.unit_id, j.id;
    `);

    const orgSummaryRows = await query<{
      id: number;
      complex: string;
      unit: string | null;
      job: string;
      employees_official: number;
      employees_contract: number;
      risks_total: number;
      matched_job_id: string | null;
      match_status: string;
    }>(`
      SELECT id, complex, unit, job, employees_official, employees_contract, risks_total, matched_job_id, match_status
      FROM org_summary_assessment
      ORDER BY id;
    `);

    const orgComplexRows = await query<{
      complex: string;
      matched_complex_id: string | null;
      jobs_updated: number;
    }>(`
      SELECT complex, matched_complex_id, jobs_updated
      FROM org_summary_complex
      ORDER BY id;
    `);

    const activityCounts = await query<{ job_id: string; cnt: number }>(`
      SELECT job_id, COUNT(*)::int AS cnt FROM exposure_job_activities GROUP BY job_id;
    `);
    const exposureCounts = await query<{ job_id: string; cnt: number }>(`
      SELECT job_id, COUNT(*)::int AS cnt FROM exposure_activity_exposures GROUP BY job_id;
    `);
    const rfrCounts = await query<{ job_id: string; cnt: number }>(`
      SELECT ra.job_id, COUNT(rfr.id)::int AS cnt
      FROM risk_assessments ra
      JOIN risk_factor_results rfr ON rfr.assessment_id = ra.id
      GROUP BY ra.job_id;
    `);
    const caCounts = await query<{ job_id: string; cnt: number }>(`
      SELECT job_id, COUNT(DISTINCT action_id)::int AS cnt
      FROM (
        SELECT id AS action_id, job_id FROM corrective_actions WHERE job_id IS NOT NULL
        UNION ALL
        SELECT id AS action_id, scope_id AS job_id FROM corrective_actions WHERE scope_type = 'job' AND scope_id IS NOT NULL
        UNION ALL
        SELECT ca.id AS action_id, ra.job_id
        FROM corrective_actions ca
        JOIN risk_factor_results rfr ON rfr.id = ca.factor_result_id
        JOIN risk_assessments ra ON ra.id = rfr.assessment_id
        UNION ALL
        SELECT action_id, job_id FROM action_risk_link WHERE job_id IS NOT NULL
        UNION ALL
        SELECT arl.action_id, ra.job_id
        FROM action_risk_link arl
        JOIN risk_factor_results rfr ON rfr.id = arl.factor_result_id
        JOIN risk_assessments ra ON ra.id = rfr.assessment_id
      ) t
      GROUP BY job_id;
    `);

    const actMap = new Map(activityCounts.map((r) => [r.job_id, Number(r.cnt)]));
    const expMap = new Map(exposureCounts.map((r) => [r.job_id, Number(r.cnt)]));
    const rfrMap = new Map(rfrCounts.map((r) => [r.job_id, Number(r.cnt)]));
    const caMap = new Map(caCounts.map((r) => [r.job_id, Number(r.cnt)]));

    const officialJobMap = new Map<string, number>();
    const unmatchedOrgRows: typeof orgSummaryRows = [];
    for (const row of orgSummaryRows) {
      if (row.matched_job_id) {
        officialJobMap.set(
          row.matched_job_id,
          Number(row.employees_official || 0) + Number(row.employees_contract || 0)
        );
      } else {
        unmatchedOrgRows.push(row);
      }
    }

    const targetsByComplex = new Map<string, number>();
    for (const oc of orgComplexRows) {
      if (oc.matched_complex_id) {
        targetsByComplex.set(oc.matched_complex_id, Number(oc.jobs_updated));
      }
    }

    const complexRecords: DedupeComplexRecord[] = complexes.map((c) => ({
      id: c.id,
      name: c.name,
    }));
    const unitRecords: DedupeUnitRecord[] = units.map((u) => ({
      id: u.id,
      complexId: u.complex_id,
      name: u.name,
    }));
    const jobRecords: DedupeJobRecord[] = jobsRaw.map((j) => ({
      id: j.id,
      complexId: j.complex_id,
      complexName: j.complex_name,
      unitId: j.unit_id,
      unitName: j.unit_name,
      title: j.title,
      workerCount: Number(j.worker_count),
      officialHeadcount: officialJobMap.get(j.id) ?? null,
      source: officialJobMap.has(j.id) ? 'فهرست رسمی' : 'شناسنامه',
      activityCount: actMap.get(j.id) ?? 0,
      exposureCount: expMap.get(j.id) ?? 0,
      riskFactorCount: rfrMap.get(j.id) ?? 0,
      correctiveActionCount: caMap.get(j.id) ?? 0,
      createdAt: j.created_at,
    }));

    const unmatchedNote =
      unmatchedOrgRows.length > 0
        ? unmatchedOrgRows
            .map(
              (r) =>
                `${r.complex} / ${r.unit ?? '—'} / ${r.job} (رسمی: ${r.employees_official}, پیمانکار: ${r.employees_contract}, ریسک: ${r.risks_total})`
            )
            .join(' | ')
        : 'بدون ردیف بی‌تطبیق';

    const plan = buildJobDeduplicationPlan({
      complexes: complexRecords,
      units: unitRecords,
      jobs: jobRecords,
      officialTargetsByComplexId: targetsByComplex,
      unmatchedOrgSummaryNote: unmatchedNote,
    });

    return {
      plan,
      jobRecords,
      unmatchedOrgRows,
      orgComplexRows,
      totalRfrInDb: rfrCounts.reduce((acc, r) => acc + Number(r.cnt), 0),
    };
  });

  const reportsDir = path.join(DATA_DIR, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const csvPath = path.join(reportsDir, 'phase3-job-merge-report.csv');
  fs.writeFileSync(csvPath, report.plan.csv, 'utf-8');

  const { plan, jobRecords, unmatchedOrgRows } = report;

  console.log('\n================ PHASE 1: SOURCE & DUPLICATE DIAGNOSTICS ================');
  const officialJobs = jobRecords.filter((j) => j.source === 'فهرست رسمی');
  const passportJobs = jobRecords.filter((j) => j.source === 'شناسنامه');
  console.log(
    `Total jobs: ${plan.totalJobs} | Official (فهرست رسمی): ${plan.officialJobsCount} | Passport (شناسنامه): ${plan.passportJobsCount}`
  );
  console.log(
    `Official with activities: ${officialJobs.filter((j) => j.activityCount > 0).length} | Passport with activities: ${passportJobs.filter((j) => j.activityCount > 0).length}`
  );
  console.log(
    `Total risk_factor_results in DB: ${report.totalRfrInDb} | Official RFR: ${officialJobs.reduce((a, j) => a + j.riskFactorCount, 0)} | Passport RFR: ${passportJobs.reduce((a, j) => a + j.riskFactorCount, 0)}`
  );
  console.log(
    `Total units: ${plan.totalUnits} | Duplicate units detected: ${plan.duplicateUnitsCount} | Duplicate complexes: ${plan.duplicateComplexesCount}`
  );
  console.log(`Unmatched org_summary_assessment rows (${unmatchedOrgRows.length}): ${plan.unmatchedOrgSummaryRowNote}`);

  console.log('\n================ PHASE 3: DRY-RUN MERGE REPORT ================');
  console.log(`CSV written to: ${csvPath}`);
  console.log(
    `Category الف (Auto >=0.9): ${plan.categoryACount} | Category ب (Review): ${plan.categoryBCount} | Category ج (New/Unmatched): ${plan.categoryCCount}`
  );
  console.log(`Official jobs WITHOUT passport: ${plan.officialWithoutPassportCount}`);
  console.log(`Headcount mismatches in matched pairs (الف+ب): ${plan.headcountMismatchCount}`);

  console.log('\n--- COMPLEX SUMMARY ---');
  for (const c of plan.complexSummary) {
    console.log(
      `${c.complexName.padEnd(22)} | target=${String(c.officialTargetCount ?? '—').padStart(3)} | dbNow=${String(c.currentTotalJobs).padStart(3)} | official=${String(c.officialDbJobs).padStart(3)} | passport=${String(c.passportJobs).padStart(3)} | الف=${String(c.categoryA).padStart(3)} | ب=${String(c.categoryB).padStart(2)} | ج=${String(c.categoryC).padStart(2)} | afterAuto=${c.projectedActiveAfterAutoMerge} | afterAB=${c.projectedActiveAfterABMerge}`
    );
  }

  console.log('\n--- CATEGORY ب (REVIEW NEEDED) ALL ROWS ---');
  for (const r of plan.rows.filter((x) => x.category === 'ب')) {
    console.log(
      `[ب ${r.score.toFixed(2)}] ${r.complexName} | ${r.unitName} | رسمی="${r.officialTitle}" (${r.officialHeadcount}) <-> شناسنامه="${r.passportTitle}" (${r.passportHeadcount}) | ${r.matchReason}`
    );
  }

  console.log('\n--- CATEGORY ج (NEW / UNMATCHED PASSPORTS) ALL ROWS ---');
  for (const r of plan.rows.filter((x) => x.category === 'ج')) {
    console.log(
      `[ج] ${r.complexName} | ${r.unitName} | شناسنامه="${r.passportTitle}" (${r.passportHeadcount}) [${r.passportJobId}] | rfr=${r.riskFactorCount} | ${r.matchReason}`
    );
  }

  console.log('\n--- SAMPLE CATEGORY الف (FIRST 25) ---');
  for (const r of plan.rows.filter((x) => x.category === 'الف').slice(0, 25)) {
    console.log(
      `[الف ${r.score.toFixed(2)}] ${r.complexName} | ${r.unitName} | رسمی="${r.officialTitle}" (${r.officialHeadcount}) <-> شناسنامه="${r.passportTitle}" (${r.passportHeadcount}) | ${r.matchReason}`
    );
  }

  console.log('\n--- HEADCOUNT MISMATCHES (ALL) ---');
  for (const m of plan.headcountMismatches) {
    console.log(
      `[${m.category} ${m.score.toFixed(2)}] ${m.complexName} / ${m.unitName} | رسمی="${m.officialTitle}" (${m.officialHeadcount}) != شناسنامه="${m.passportTitle}" (${m.passportHeadcount})`
    );
  }
}

main().catch((err) => {
  console.error('Phase 3 dry-run failed:', err);
  process.exitCode = 1;
});
