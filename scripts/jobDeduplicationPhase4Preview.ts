import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import { DATA_DIR, POSTGRES_LOCAL_DIR } from '../src/db/index.ts';
import type {
  DedupeComplexRecord,
  DedupeJobRecord,
  DedupeUnitRecord,
} from '../src/services/jobDeduplicationMatcher.ts';
import { buildPhase4Band0Preview } from '../src/services/jobDeduplicationPhase4Preview.ts';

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

  const tmpSnapshot = path.join(os.tmpdir(), `petrohra_band0_ro_${process.pid}_${Date.now()}`);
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
  const preview = await withReadOnlySnapshot(async (query) => {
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
      matched_job_id: string | null;
      employees_official: number;
      employees_contract: number;
    }>(`
      SELECT matched_job_id, employees_official, employees_contract
      FROM org_summary_assessment
      WHERE matched_job_id IS NOT NULL;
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

    const officialJobMap = new Map(
      orgSummaryRows.map((r) => [
        r.matched_job_id!,
        Number(r.employees_official || 0) + Number(r.employees_contract || 0),
      ])
    );
    const actMap = new Map(activityCounts.map((r) => [r.job_id, Number(r.cnt)]));
    const expMap = new Map(exposureCounts.map((r) => [r.job_id, Number(r.cnt)]));
    const rfrMap = new Map(rfrCounts.map((r) => [r.job_id, Number(r.cnt)]));

    const complexRecords: DedupeComplexRecord[] = complexes.map((c) => ({ id: c.id, name: c.name }));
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
      correctiveActionCount: 0,
      createdAt: j.created_at,
    }));

    return buildPhase4Band0Preview({
      complexes: complexRecords,
      units: unitRecords,
      jobs: jobRecords,
    });
  });

  const reportsDir = path.join(DATA_DIR, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const csv1Path = path.join(reportsDir, 'phase4-sample-and-headcount-review.csv');
  const csv2Path = path.join(reportsDir, 'phase4-unit-mapping-100.csv');

  fs.writeFileSync(csv1Path, preview.sampleAndHeadcountCsv, 'utf-8');
  fs.writeFileSync(csv2Path, preview.unitMappingCsv, 'utf-8');

  console.log('\n================ BAND 0: SAMPLE & HEADCOUNT REVIEW ================');
  console.log(
    `Category الف total: ${preview.totalCategoryA} | Random sample: ${preview.randomSampleCount} | Headcount mismatches in الف: ${preview.headcountMismatchCategoryACount} | in ب: ${preview.headcountMismatchCategoryBCount} | Total mismatches (الف+ب): ${preview.headcountMismatchTotalCount}`
  );
  console.log(`CSV 1 written to: ${csv1Path}`);

  console.log('\n--- 30 RANDOM SAMPLES FROM CATEGORY الف ---');
  preview.sampleRows.forEach((r, idx) => {
    const diff = r.passportHeadcount - (r.officialHeadcount ?? 0);
    console.log(
      `${String(idx + 1).padStart(2)}. [${r.complexName}] ${r.unitName} | رسمی="${r.officialTitle}" (${r.officialHeadcount}) <-> شناسنامه="${r.passportTitle}" (${r.passportHeadcount}) | diff=${diff >= 0 ? `+${diff}` : diff} | score=${r.score.toFixed(2)}`
    );
  });

  console.log('\n--- TOP 15 LARGEST HEADCOUNT MISMATCHES IN CATEGORY الف ---');
  preview.mismatchRows
    .filter((m) => m.category === 'الف')
    .slice(0, 15)
    .forEach((m, idx) => {
      console.log(
        `${String(idx + 1).padStart(2)}. [${m.complexName}] ${m.unitName} | رسمی="${m.officialTitle}" (${m.officialHeadcount}) vs شناسنامه="${m.passportTitle}" (${m.passportHeadcount}) | diff=${m.headcountDiff >= 0 ? `+${m.headcountDiff}` : m.headcountDiff}`
      );
    });

  console.log('\n================ BAND 0: 100 UNIT MAPPINGS REVIEW ================');
  console.log(
    `Total unit mappings: ${preview.unitMappingCount} | Semantic (محتوایی): ${preview.semanticUnitMappingCount} (warehouses=${preview.featuredSemanticCount.warehouses}, contractorOffices=${preview.featuredSemanticCount.contractorOffices}, restaurant=${preview.featuredSemanticCount.restaurant}, otherSemantic=${preview.featuredSemanticCount.otherSemantic}) | Textual/Contained: ${preview.featuredSemanticCount.textualOrContained}`
  );
  console.log(`CSV 2 written to: ${csv2Path}`);

  console.log('\n--- FEATURED SEMANTIC UNIT MAPPINGS (انبارها / دفاتر پیمانکاران / رستوران) ---');
  preview.unitMappingRows
    .filter(
      (u) =>
        u.semanticTag.includes('انبار') ||
        u.semanticTag.includes('دفاتر پیمانکاران') ||
        u.semanticTag.includes('رستوران')
    )
    .forEach((u) => {
      console.log(
        `#${u.index} [${u.semanticTag}] ${u.sourceComplexName} / "${u.sourceUnitName}" -> ${u.targetComplexName} / "${u.targetUnitName}" (jobs=${u.jobCount})${u.alternativeCandidates ? ` | candidates: ${u.alternativeCandidates}` : ''}`
      );
    });
}

main().catch((err) => {
  console.error('Phase 4 Band 0 preview failed:', err);
  process.exitCode = 1;
});
