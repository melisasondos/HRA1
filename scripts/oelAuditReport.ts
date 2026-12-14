import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import { DATA_DIR, POSTGRES_LOCAL_DIR } from '../src/db/index.ts';
import {
  buildOelAuditStage2And3Report,
  type ExposureAuditInputRow,
  type OfficialOelRow,
} from '../src/services/oelAuditReportService.ts';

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

  const tmpSnapshot = path.join(os.tmpdir(), `petrohra_oel_audit_ro_${process.pid}_${Date.now()}`);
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
  const { report, nonPhysChemWithOel } = await withReadOnlySnapshot(async (query) => {
    const officialDbRows = await query<{
      substance_name: string;
      original_name: string | null;
      aliases: string[] | null;
      cas_number: string | null;
      twa: number | null;
      stel: number | null;
      ceiling: number | null;
      unit: string | null;
      edition_year: string | null;
      notes: string | null;
    }>(`
      SELECT substance_name, original_name, aliases, cas_number, twa, stel, ceiling, unit, edition_year, notes
      FROM oel_official
      ORDER BY id;
    `);

    const exposureDbRows = await query<{
      id: string;
      category: string;
      catalog_key: string | null;
      agent_name: string;
      normalized_agent_name: string;
      exposure_amount: string | null;
      oel_limit: string | null;
      unit_of_measure: string | null;
      exposure_duration_text: string | null;
      complex_name: string;
      unit_name: string;
      job_title: string;
    }>(`
      SELECT
        e.id,
        e.category,
        e.catalog_key,
        e.agent_name,
        e.normalized_agent_name,
        e.exposure_amount,
        e.oel_limit,
        e.unit_of_measure,
        e.exposure_duration_text,
        c.name AS complex_name,
        u.name AS unit_name,
        j.title AS job_title
      FROM exposure_activity_exposures e
      JOIN exposure_jobs j ON j.id = e.job_id
      JOIN exposure_complexes c ON c.id = j.complex_id
      JOIN exposure_units u ON u.id = j.unit_id
      ORDER BY c.name, u.name, j.title, e.id;
    `);

    const nonPhysChemWithOelRows = await query<{ cnt: number }>(`
      SELECT COUNT(*)::int AS cnt
      FROM exposure_activity_exposures
      WHERE category NOT IN ('physical', 'chemical')
        AND COALESCE(TRIM(oel_limit), '') <> '';
    `);

    const officialRows: OfficialOelRow[] = officialDbRows.map((r) => ({
      substanceName: r.substance_name,
      originalName: r.original_name,
      aliases: Array.isArray(r.aliases) ? r.aliases : [],
      casNumber: r.cas_number,
      twa: r.twa !== null ? Number(r.twa) : null,
      stel: r.stel !== null ? Number(r.stel) : null,
      ceiling: r.ceiling !== null ? Number(r.ceiling) : null,
      unit: r.unit,
      editionYear: r.edition_year,
      notes: r.notes,
    }));

    const exposures: ExposureAuditInputRow[] = exposureDbRows.map((r) => ({
      id: r.id,
      category: r.category,
      catalogKey: r.catalog_key,
      agentName: r.agent_name,
      normalizedAgentName: r.normalized_agent_name,
      exposureAmount: r.exposure_amount,
      oelLimit: r.oel_limit,
      unitOfMeasure: r.unit_of_measure,
      exposureDurationText: r.exposure_duration_text,
      complexName: r.complex_name,
      unitName: r.unit_name,
      jobTitle: r.job_title,
    }));

    return {
      report: buildOelAuditStage2And3Report({ exposures, officialRows }),
      nonPhysChemWithOel: Number(nonPhysChemWithOelRows[0]?.cnt ?? 0),
    };
  });

  const reportsDir = path.join(DATA_DIR, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const csvPath = path.join(reportsDir, 'phase3-oel-audit-report.csv');
  fs.writeFileSync(csvPath, report.csv, 'utf-8');

  console.log('\n================ STAGE 1: OFFICIAL OEL TABLE STATUS ================');
  console.log(`oel_official rowCount: ${report.oelOfficialRowCount} | Status: ${report.oelOfficialStatusMessage}`);

  console.log('\n================ STAGE 2: SUBSTANCE-LEVEL OEL DIAGNOSTICS ================');
  console.log(
    `Physical/Chemical rows: ${report.totalPhysicalChemicalRows} | Distinct substances: ${report.substanceCount} | Non-phys/chem with OEL: ${nonPhysChemWithOel}`
  );
  for (const s of report.substanceSummary) {
    const oelsStr =
      s.oelVariants
        .map((v) => `${v.oelRawLabel}${v.unit ? ` ${v.unit}` : ' [no-unit]'}×${v.count}`)
        .join(' | ') || '—';
    const unitsStr =
      [
        ...s.oelUnits.map((u) => `OEL:${u.unit}×${u.count}`),
        ...s.measuredUnits.map((u) => `MEAS:${u.unit}×${u.count}`),
      ].join(' , ') || 'no_unit';
    const conflictTag = s.hasValueConflict ? 'VALUE_CONFLICT' : s.variableOelNotConflict ? 'VAR_OK' : 'SINGLE_OEL';
    console.log(
      `${s.substanceName} [${s.category}${s.fixedPhysicalUnit ? `/${s.fixedPhysicalUnit}` : ''}] | rows=${s.totalRows} | unit=${s.unitUniqueness} | ${conflictTag} | missing(meas=${s.measuredMissingUnitRows},oel=${s.oelMissingUnitRows},any=${s.eitherMissingUnitRows}) | aliases=${s.aliasesFound.length} [${s.aliasesFound.join(' / ')}] | OELs=[${oelsStr}] | units=[${unitsStr}]${s.notes.length ? ` | notes=${s.notes.join(' ; ')}` : ''}`
    );
  }

  console.log('\n================ STAGE 3A: SUSPICIOUS ITEMS REPORT ================');
  for (const f of report.suspiciousFindings) {
    console.log(`\n[${f.issueCode}] ${f.titleFa} -> count=${f.rowCount}`);
    console.log(`  Note: ${f.recommendationNote}`);
    for (const samp of f.samples) {
      console.log(
        `  - ${samp.complexName} / ${samp.unitName} / ${samp.jobTitle} | agent=${samp.agentName} | measured=${samp.measuredRaw ?? '—'} | oel=${samp.oelRaw ?? '—'} | unitCol=${samp.unitCol ?? 'NULL'}`
      );
    }
  }

  console.log('\n================ STAGE 3B: UNITLESS ROWS CLASSIFICATION (الف / ب / ج) ================');
  console.log(
    `Totals -> eitherMissing=${report.unitlessTotals.totalEitherMissingUnitRows} (measMissing=${report.unitlessTotals.totalMissingMeasuredUnitRows}, oelMissing=${report.unitlessTotals.totalMissingOelUnitRows}) | الف=${report.unitlessTotals.groupA} | ب=${report.unitlessTotals.groupB} | ج=${report.unitlessTotals.groupC}`
  );
  for (const u of report.unitlessBySubstance) {
    console.log(
      `[گروه ${u.group}] ${u.substanceName} (${u.category}) | missingAny=${u.eitherMissingUnitRows} (meas=${u.missingMeasuredUnitRows}, oel=${u.missingOelUnitRows}, totalRows=${u.totalRows}) | observedUnits=[${u.observedUnits.join(', ') || 'none'}] | proposed=${u.proposedUnitForReview ?? '—'} | reason=${u.reason}`
    );
  }

  console.log(`\nCSV written to: ${csvPath}`);
}

main().catch((err) => {
  console.error('OEL audit report failed:', err);
  process.exitCode = 1;
});
