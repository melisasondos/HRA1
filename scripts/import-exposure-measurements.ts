import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent } from '../src/server/auditLogService.ts';
import {
  OEL_ED6_BATCH_ID,
  normalizeOelUnit,
  type MeasurementMetric,
  type MeasurementYear,
} from '../src/server/oelEd6Service.ts';

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

function parseCensoredOrNumber(raw: unknown): {
  value: number | null;
  censoredFlag: boolean;
  censoredBelow: number | null;
  invalid: boolean;
} {
  const s = String(raw ?? '')
    .trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/٫/g, '.')
    .replace(/,/g, '.');

  if (!s) return { value: null, censoredFlag: false, censoredBelow: null, invalid: true };

  // Detect "< X", "ND", "تشخیص داده نشد", "کمتر از X"
  if (/^(nd|n\.?d\.?|تشخیص\s*داده\s*نشد|غیرقابل\s*تشخیص)$/i.test(s)) {
    return { value: null, censoredFlag: true, censoredBelow: null, invalid: false };
  }
  const lessMatch = s.match(/^(?:<|کمتر\s*از)\s*(\d+(?:\.\d+)?)/i);
  if (lessMatch) {
    return {
      value: null,
      censoredFlag: true,
      censoredBelow: Number(lessMatch[1]),
      invalid: false,
    };
  }
  const numMatch = s.match(/^(\d+(?:\.\d+)?)$/);
  if (numMatch) {
    return {
      value: Number(numMatch[1]),
      censoredFlag: false,
      censoredBelow: null,
      invalid: false,
    };
  }
  return { value: null, censoredFlag: false, censoredBelow: null, invalid: true };
}

const VALID_METRICS = new Set<MeasurementMetric>(['TWA', 'STEL', 'ceiling', 'Leq', 'WBGT', 'other']);
const VALID_YEARS = new Set<MeasurementYear>([1403, 1401, 1396]);

async function main() {
  const filePath = getArg('file');
  const yearArg = Number(getArg('year'));
  const commit = process.argv.includes('--commit');
  const dryRun = !commit;
  const batchId = getArg('batch-id') || `${OEL_ED6_BATCH_ID}-meas-${yearArg || 'unknown'}`;

  if (!filePath || !fs.existsSync(filePath)) {
    console.error('فایل CSV اندازه‌گیری یافت نشد یا مسیر مشخص نشده است.');
    console.error('نحوه اجرا: npx tsx scripts/import-exposure-measurements.ts --file="path.csv" --year=1403 [--commit]');
    process.exitCode = 1;
    return;
  }
  if (!VALID_YEARS.has(yearArg as MeasurementYear)) {
    console.error('سال اندازه‌گیری نامعتبر است؛ فقط 1403، 1401 یا 1396 مجاز است.');
    process.exitCode = 1;
    return;
  }

  const wb = XLSX.readFile(filePath, { raw: true });
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], {
    defval: '',
  });

  await initLocalPostgresDatabase();

  let inserted = 0;
  let skippedDuplicate = 0;
  let rejected = 0;
  const errors: Array<{ rowNum: number; reason: string }> = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = i + 2;
    const agentId = String(r.agent_id ?? '').trim();
    const complexId = String(r.complex_id ?? '').trim();
    const unitId = String(r.unit_id ?? '').trim() || null;
    const jobGroup = String(r.job_group ?? '').trim();
    const metricRaw = String(r.metric ?? 'TWA').trim() as MeasurementMetric;
    const metric: MeasurementMetric = VALID_METRICS.has(metricRaw) ? metricRaw : 'other';
    const rawValue = r.censored_flag === true || String(r.censored_flag).toLowerCase() === 'true'
      ? `ND`
      : r.value;
    const parsedVal = parseCensoredOrNumber(rawValue);
    const censoredFlag =
      Boolean(parsedVal.censoredFlag) ||
      r.censored_flag === true ||
      String(r.censored_flag).toLowerCase() === 'true';
    const censoredBelow =
      r.censored_below !== '' && r.censored_below !== null && r.censored_below !== undefined
        ? Number(r.censored_below)
        : parsedVal.censoredBelow;

    if (!agentId || !complexId) {
      rejected++;
      errors.push({ rowNum, reason: 'agent_id یا complex_id خالی است' });
      continue;
    }
    if (!censoredFlag && parsedVal.invalid) {
      rejected++;
      errors.push({ rowNum, reason: `مقدار عددی نامعتبر: ${String(r.value)}` });
      continue;
    }

    const valueUnit = normalizeOelUnit(String(r.value_unit ?? '')).unit || String(r.value_unit ?? '').trim() || null;
    const shiftHours = r.shift_hours !== '' && r.shift_hours !== null && r.shift_hours !== undefined ? Number(r.shift_hours) : null;
    const limitUsed = r.limit_used_in_report !== '' && r.limit_used_in_report !== null && r.limit_used_in_report !== undefined ? Number(r.limit_used_in_report) : null;
    const limitUnit = String(r.limit_unit_in_report ?? '').trim() || null;
    const evalInReport = String(r.evaluation_in_report ?? '').trim() || null;
    const sourceFile = String(r.source_file ?? filePath).trim();
    const sourceRef = String(r.source_ref ?? `row:${rowNum}`).trim();
    const notes = String(r.notes ?? '').trim() || null;

    if (dryRun) {
      const dup = await executeSql<{ id: number }>(
        `
        SELECT id FROM exposure_measurement
        WHERE source_file = $1 AND source_ref = $2 AND agent_id = $3
          AND metric = $4 AND job_group = $5 AND measurement_year = $6 AND complex_id = $7
        LIMIT 1;
        `,
        [sourceFile, sourceRef, agentId, metric, jobGroup, yearArg, complexId]
      );
      if (dup.length) skippedDuplicate++;
      else inserted++;
      continue;
    }

    const res = await executeSql<{ id: number }>(
      `
      INSERT INTO exposure_measurement (
        agent_id, complex_id, unit_id, job_group, measurement_year, metric,
        value, censored_flag, censored_below, value_unit, shift_hours,
        limit_used_in_report, limit_unit_in_report, evaluation_in_report,
        source_file, source_ref, notes, import_batch_id
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14,
        $15, $16, $17, $18
      )
      ON CONFLICT (source_file, source_ref, agent_id, metric, job_group, measurement_year, complex_id)
      DO NOTHING
      RETURNING id;
      `,
      [
        agentId,
        complexId,
        unitId,
        jobGroup,
        yearArg,
        metric,
        censoredFlag ? null : parsedVal.value,
        censoredFlag,
        censoredFlag ? (Number.isFinite(censoredBelow) ? censoredBelow : null) : null,
        valueUnit,
        shiftHours !== null && Number.isFinite(shiftHours) ? shiftHours : null,
        limitUsed !== null && Number.isFinite(limitUsed) ? limitUsed : null,
        limitUnit,
        evalInReport,
        sourceFile,
        sourceRef,
        notes,
        batchId,
      ]
    );
    if (res.length) {
      inserted++;
      await recordAuditEvent({
        entity: 'exposure_measurement',
        entityId: String(res[0].id),
        action: 'csv_import_insert',
        actor: { roleKey: 'system', username: 'import-exposure-measurements' },
        afterJson: { agentId, complexId, unitId, year: yearArg, metric, censoredFlag },
        origin: 'system',
        batchId,
      });
    } else {
      skippedDuplicate++;
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: dryRun ? 'dry-run' : 'commit',
        filePath,
        year: yearArg,
        batchId,
        totalRows: rows.length,
        inserted,
        skippedDuplicate,
        rejected,
        errors: errors.slice(0, 30),
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('[import-exposure-measurements ERROR]:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
