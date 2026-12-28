import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent } from '../src/server/auditLogService.ts';
import {
  OEL_ED6_BATCH_ID,
  normalizeOelUnit,
  type ParticulateFraction,
} from '../src/server/oelEd6Service.ts';

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

function parseNum(raw: unknown): { value: number | null; unit: string | null; fraction: ParticulateFraction | null; invalid: boolean } {
  if (raw === null || raw === undefined) return { value: null, unit: null, fraction: null, invalid: false };
  const s = String(raw).trim();
  if (!s || s === '-' || s === '—') return { value: null, unit: null, fraction: null, invalid: false };
  const ascii = s
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/٫/g, '.')
    .replace(/,/g, '.');
  const m = ascii.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if (!m) return { value: null, unit: null, fraction: null, invalid: true };
  const value = Number(m[1]);
  if (!Number.isFinite(value) || value < 0 || value > 100000) {
    return { value: null, unit: null, fraction: null, invalid: true };
  }
  const unitInfo = normalizeOelUnit(m[2]);
  return {
    value,
    unit: unitInfo.unit,
    fraction: unitInfo.particulateFraction,
    invalid: Boolean(m[2].trim() && !unitInfo.unit),
  };
}

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

async function main() {
  const filePath = getArg('file') || 'OEL-ed6-برای-عامل‌های-سامانه.xlsx';
  const commit = process.argv.includes('--commit');
  const dryRun = !commit;
  const batchId = getArg('batch-id') || `${OEL_ED6_BATCH_ID}-xlsx`;
  const rejectedPath = getArg('rejected-out') || 'oel-import-rejected.csv';

  if (!fs.existsSync(filePath)) {
    console.error(`فایل اکسل OEL ویرایش ششم یافت نشد: ${filePath}`);
    console.error('نحوه اجرا: npx tsx scripts/import-oel-ed6.ts --file="OEL-ed6-برای-عامل‌های-سامانه.xlsx" [--commit]');
    process.exitCode = 1;
    return;
  }

  const workbook = XLSX.readFile(filePath);
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  await initLocalPostgresDatabase();
  const agents = await executeSql<{ id: string; name_fa: string; name_en: string | null }>(
    `SELECT id, name_fa, name_en FROM agent_catalog;`
  );
  const agentByName = new Map<string, string>();
  for (const a of agents) {
    agentByName.set(a.id.toLowerCase(), a.id);
    agentByName.set(a.name_fa.trim().toLowerCase(), a.id);
    if (a.name_en) agentByName.set(a.name_en.trim().toLowerCase(), a.id);
  }

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const rejected: Array<{ rowNum: number; nameFa: string; cas: string; reason: string }> = [];
  const seenCas = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2;
    const systemAgent = String(row['عامل در سامانه'] ?? row['agent_id'] ?? '').trim();
    const nameFa = String(row['نام فارسی'] ?? row['name_fa'] ?? systemAgent).trim();
    const nameEn = String(row['نام انگلیسی'] ?? row['name_en'] ?? '').trim() || null;
    const cas = String(row['CAS'] ?? row['cas'] ?? '').trim() || null;
    const rawUnit = String(row['واحد'] ?? row['unit'] ?? '').trim();
    const expertOverride = String(row['تأیید/اصلاح کارشناس'] ?? row['expert_override'] ?? '').trim();
    const expertConfirmedRaw = String(row['تأیید کارشناس'] ?? row['expert_confirmed'] ?? '').trim().toLowerCase();
    const isExplicitlyVerified =
      Boolean(expertOverride) &&
      ['true', '1', 'yes', 'بله', 'تأیید', 'verified', '✓'].includes(expertConfirmedRaw);

    if (!nameFa) {
      rejected.push({ rowNum, nameFa: '', cas: cas || '', reason: 'نام فارسی خالی است' });
      continue;
    }

    if (cas) {
      if (seenCas.has(cas)) {
        rejected.push({ rowNum, nameFa, cas, reason: 'CAS تکراری در فایل ورودی' });
        continue;
      }
      seenCas.add(cas);
    }

    const twaParsed = parseNum(row['TWA'] ?? row['twa_8h_value']);
    const stelParsed = parseNum(row['STEL'] ?? row['stel_value']);
    const ceilParsed = parseNum(row['سقف'] ?? row['ceiling_value']);
    const defaultUnitInfo = normalizeOelUnit(rawUnit);

    if (twaParsed.invalid || stelParsed.invalid || ceilParsed.invalid) {
      rejected.push({ rowNum, nameFa, cas: cas || '', reason: 'عدد غیرمنطقی یا واحد ناشناس' });
      continue;
    }

    const twaUnit = twaParsed.unit || (twaParsed.value !== null ? defaultUnitInfo.unit : null);
    const stelUnit = stelParsed.unit || (stelParsed.value !== null ? defaultUnitInfo.unit : null);
    const ceilUnit = ceilParsed.unit || (ceilParsed.value !== null ? defaultUnitInfo.unit : null);
    const fraction = twaParsed.fraction || stelParsed.fraction || ceilParsed.fraction || defaultUnitInfo.particulateFraction;

    if (
      (twaParsed.value !== null && !twaUnit) ||
      (stelParsed.value !== null && !stelUnit) ||
      (ceilParsed.value !== null && !ceilUnit)
    ) {
      rejected.push({ rowNum, nameFa, cas: cas || '', reason: 'واحد ناشناس یا ناموجود' });
      continue;
    }

    if (twaParsed.value === null && stelParsed.value === null && ceilParsed.value === null) {
      rejected.push({ rowNum, nameFa, cas: cas || '', reason: 'هیچ‌یک از مقادیر TWA/STEL/سقف پر نیست' });
      continue;
    }

    const agentId =
      agentByName.get(systemAgent.toLowerCase()) ||
      agentByName.get(nameFa.toLowerCase()) ||
      (nameEn ? agentByName.get(nameEn.toLowerCase()) : undefined) ||
      null;

    const status = isExplicitlyVerified ? 'expert_verified' : 'draft';
    const note = String(row['متن خام'] ?? row['source_note'] ?? row['وضعیت خوانش'] ?? '').trim() || null;

    if (dryRun) {
      if (agentId) {
        const existing = await executeSql<{ id: number }>(
          `SELECT id FROM oel_official WHERE agent_id = $1 AND edition = 6 AND status <> 'rejected' LIMIT 1;`,
          [agentId]
        );
        if (existing.length) updated++;
        else inserted++;
      } else {
        inserted++;
      }
      continue;
    }

    const existing = agentId
      ? await executeSql<{ id: number }>(
          `SELECT id FROM oel_official WHERE agent_id = $1 AND edition = 6 AND status <> 'rejected' LIMIT 1;`,
          [agentId]
        )
      : await executeSql<{ id: number }>(
          `SELECT id FROM oel_official WHERE name_fa = $1 AND edition = 6 AND status <> 'rejected' LIMIT 1;`,
          [nameFa]
        );

    if (existing.length) {
      await executeSql(
        `
        UPDATE oel_official SET
          cas = COALESCE($2, cas),
          cas_number = COALESCE($2, cas_number),
          name_fa = $3,
          name_en = COALESCE($4, name_en),
          twa_8h_value = $5,
          twa = $5,
          twa_8h_unit = $6,
          stel_value = $7,
          stel = $7,
          stel_unit = $8,
          ceiling_value = $9,
          ceiling = $9,
          ceiling_unit = $10,
          particulate_fraction = $11,
          source_note = COALESCE($12, source_note),
          status = $13,
          import_batch_id = $14,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [
          existing[0].id,
          cas,
          nameFa,
          nameEn,
          twaParsed.value,
          twaUnit,
          stelParsed.value,
          stelUnit,
          ceilParsed.value,
          ceilUnit,
          fraction,
          note,
          status,
          batchId,
        ]
      );
      updated++;
      await recordAuditEvent({
        entity: 'oel_official',
        entityId: String(existing[0].id),
        action: 'xlsx_import_update',
        actor: { roleKey: 'system', username: 'import-oel-ed6' },
        afterJson: { agentId, nameFa, status, twa: twaParsed.value, stel: stelParsed.value, ceiling: ceilParsed.value },
        origin: 'system',
        batchId,
      });
    } else {
      const clash = await executeSql<{ id: number }>(
        `SELECT id FROM oel_official WHERE substance_name = $1 LIMIT 1;`,
        [nameFa]
      );
      const substanceName = clash.length ? `${nameFa} [ed6:${agentId || rowNum}]` : nameFa;
      const ins = await executeSql<{ id: number }>(
        `
        INSERT INTO oel_official (
          substance_name, original_name, cas_number, twa, stel, ceiling, unit,
          edition_year, source, notes,
          agent_id, edition, cas, name_fa, name_en,
          twa_8h_value, twa_8h_unit, stel_value, stel_unit,
          ceiling_value, ceiling_unit, particulate_fraction,
          source_note, status, import_batch_id
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          '1405', 'وزارت بهداشت - ویرایش ششم (۱۴۰۵)', $8,
          $9, 6, $3, $10, $2,
          $4, $11, $5, $12,
          $6, $13, $14,
          $8, $15, $16
        )
        RETURNING id;
        `,
        [
          substanceName,
          nameEn,
          cas,
          twaParsed.value,
          stelParsed.value,
          ceilParsed.value,
          twaUnit || stelUnit || ceilUnit,
          note,
          agentId,
          nameFa,
          twaUnit,
          stelUnit,
          ceilUnit,
          fraction,
          status,
          batchId,
        ]
      );
      inserted++;
      await recordAuditEvent({
        entity: 'oel_official',
        entityId: String(ins[0].id),
        action: 'xlsx_import_insert',
        actor: { roleKey: 'system', username: 'import-oel-ed6' },
        afterJson: { agentId, nameFa, status },
        origin: 'system',
        batchId,
      });
    }
  }

  const csvLines = [
    'row_num,name_fa,cas,reason',
    ...rejected.map((r) => [r.rowNum, r.nameFa, r.cas, r.reason].map(csvCell).join(',')),
  ];
  fs.writeFileSync(path.resolve(rejectedPath), `\uFEFF${csvLines.join('\r\n')}`, 'utf8');

  console.log(
    JSON.stringify(
      {
        mode: dryRun ? 'dry-run' : 'commit',
        filePath,
        batchId,
        totalRows: rows.length,
        inserted,
        updated,
        skipped,
        rejected: rejected.length,
        rejectedCsv: rejectedPath,
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('[import-oel-ed6 ERROR]:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
