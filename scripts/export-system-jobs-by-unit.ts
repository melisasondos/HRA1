import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as XLSX from 'xlsx';
import { APP_ROOT_DIR, closeDbConnections, executeSql } from '../src/db/index.ts';

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

/**
 * Normalize Persian/Arabic job title for duplicate detection:
 * Arabic ی/ک -> Persian ی/ک, strip ZWNJ, collapse whitespace, trim.
 */
function normalizeJobTitleKey(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/\u064a|\u0649|\u0626/g, '\u06cc') // ي / ى / ئ -> ی
    .replace(/\u0643/g, '\u06a9') // ك -> ک
    .replace(/\u200c/g, '') // remove ZWNJ
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function sanitizeSheetName(raw: string): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'بدون نام').slice(0, 31);
}

function formatDateYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function formatIsoDate(val: unknown): string {
  if (!val) return '';
  const d = val instanceof Date ? val : new Date(String(val));
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function mapOriginLabel(source: string | null, mergedIntoJobId: string | null): string {
  if (mergedIntoJobId) return 'انتقال/ادغام';
  const s = String(source ?? '').trim();
  if (s === 'فهرست رسمی' || s === 'رسمی') return 'فایل مشاغل رسمی';
  if (s === 'شناسنامه') return 'شناسنامه';
  if (/دستی|manual/i.test(s)) return 'ورود دستی';
  if (/انتقال|ادغام|merge/i.test(s)) return 'انتقال/ادغام';
  return 'نامشخص';
}

function setWorksheetRtl(ws: XLSX.WorkSheet, colWidths: number[]): void {
  // SheetJS RTL sheet view metadata
  (ws as Record<string, unknown>)['!views'] = [{ RTL: true, rightToLeft: true }];
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
}

interface RawJobRow extends Record<string, unknown> {
  id: string;
  complex_id: string | null;
  complex_name: string | null;
  unit_id: string | null;
  unit_name: string | null;
  title: string;
  official_workers: number | null;
  contractor_workers: number | null;
  subcontractor_workers: number | null;
  worker_count: number | null;
  profile_headcount: number | null;
  daily_hours_source: string | null;
  is_active: boolean;
  is_official: boolean;
  merged_into_job_id: string | null;
  source: string | null;
  created_at: string | Date | null;
}

interface RiskAggRow extends Record<string, unknown> {
  job_id: string;
  total: number;
  negligible: number;
  low: number;
  moderate: number;
  high: number;
  very_high: number;
  unranked: number;
}

interface EnrichedJob {
  jobId: string;
  complexId: string | null;
  complexName: string;
  unitId: string | null;
  unitName: string;
  title: string;
  normalizedKey: string;
  officialWorkers: number | '';
  contractorWorkers: number | '';
  totalWorkers: number | '';
  riskTotal: number;
  riskNegligible: number;
  riskLow: number;
  riskModerate: number;
  riskHigh: number;
  riskVeryHigh: number;
  riskUnranked: number;
  origin: string;
  batchId: string;
  createdAt: string;
  inOfficialSummary: boolean;
  activitiesCount: number;
  hasPassport: boolean;
  dailyHoursSource: string;
  isActive: boolean;
  isMerged: boolean;
  isDuplicate: boolean;
  statusLabel: string;
}

const JOB_SHEET_HEADERS = [
  'نام واحد',
  'عنوان شغل',
  'شناسه شغل (job_id)',
  'تعداد رسمی',
  'تعداد پیمانکار',
  'جمع نفرات',
  'تعداد ریسک ارزیابی‌شده',
  'قابل قبول (ناچیز)',
  'اهمیت کم (پایین)',
  'متوسط',
  'زیاد (بالا)',
  'خیلی زیاد (خیلی بالا)',
  'بدون رتبه',
  'منشأ ردیف',
  'batch_id',
  'تاریخ ایجاد',
  'در فهرست رسمی (دید رسمی)؟',
  'تعداد فعالیت‌ها',
  'دارای شناسنامه؟',
  'daily_hours_source',
  'وضعیت',
  'کلید یکسان‌سازی',
];

const JOB_COL_WIDTHS = [
  24, 34, 16, 11, 13, 11, 16, 14, 14, 10, 12, 16, 10, 18, 28, 12, 18, 13, 14, 16, 20, 30,
];

function jobToRowArray(j: EnrichedJob): Array<string | number> {
  return [
    j.unitName,
    j.title,
    j.jobId,
    j.officialWorkers,
    j.contractorWorkers,
    j.totalWorkers,
    j.riskTotal,
    j.riskNegligible,
    j.riskLow,
    j.riskModerate,
    j.riskHigh,
    j.riskVeryHigh,
    j.riskUnranked,
    j.origin,
    j.batchId,
    j.createdAt,
    j.inOfficialSummary ? 'بله' : 'خیر',
    j.activitiesCount,
    j.hasPassport ? 'بله' : 'خیر',
    j.dailyHoursSource,
    j.statusLabel,
    j.normalizedKey,
  ];
}

/**
 * Pure-Node patcher to guarantee OOXML `<sheetView rightToLeft="1">` on every worksheet
 * inside the generated .xlsx (works around SheetJS CE omitting `!views` RTL flag).
 */
function patchXlsxRightToLeft(xlsxPath: string): void {
  const buf = fs.readFileSync(xlsxPath);
  // Find EOCD
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return;

  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const cdCount = buf.readUInt16LE(eocdOffset + 10);

  interface ZipEntry {
    name: string;
    method: number;
    flags: number;
    modTime: number;
    modDate: number;
    extAttr: number;
    intAttr: number;
    uncompressed: Buffer;
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (data: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const entries: ZipEntry[] = [];
  let ptr = cdOffset;
  for (let i = 0; i < cdCount; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const modTime = buf.readUInt16LE(ptr + 12);
    const modDate = buf.readUInt16LE(ptr + 14);
    const flags = buf.readUInt16LE(ptr + 8);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const intAttr = buf.readUInt16LE(ptr + 36);
    const extAttr = buf.readUInt32LE(ptr + 38);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);

    const lhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    let uncompressed =
      method === 0 ? Buffer.from(compData) : zlib.inflateRawSync(compData);

    if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) {
      let xml = uncompressed.toString('utf8');
      if (xml.includes('<sheetView ') && !xml.includes('rightToLeft="1"')) {
        xml = xml.replace(/<sheetView\s+([^>]*?)(\/?>)/, (_m, attrs: string, end: string) => {
          const cleaned = attrs.replace(/\s*rightToLeft="[^"]*"/g, '');
          return `<sheetView rightToLeft="1" ${cleaned.trim()}${end}`;
        });
      } else if (!xml.includes('<sheetViews>')) {
        xml = xml.replace(
          /<dimension[^>]*\/>|<sheetData/,
          (match) =>
            match.startsWith('<dimension')
              ? `${match}<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>`
              : `<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>${match}`
        );
      }
      uncompressed = Buffer.from(xml, 'utf8');
    }

    entries.push({
      name,
      method: 8,
      flags: flags & ~0x08, // clear data descriptor bit
      modTime,
      modDate,
      extAttr,
      intAttr,
      uncompressed,
    });

    ptr += 46 + nameLen + extraLen + commentLen;
  }

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const compBuf = zlib.deflateRawSync(e.uncompressed);
    const crc = crc32(e.uncompressed);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(e.flags, 6);
    lh.writeUInt16LE(e.method, 8);
    lh.writeUInt16LE(e.modTime, 10);
    lh.writeUInt16LE(e.modDate, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(e.uncompressed.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(e.flags, 8);
    cd.writeUInt16LE(e.method, 10);
    cd.writeUInt16LE(e.modTime, 12);
    cd.writeUInt16LE(e.modDate, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(e.uncompressed.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(e.intAttr, 36);
    cd.writeUInt32LE(e.extAttr, 38);
    cd.writeUInt32LE(offset, 42);

    localParts.push(lh, nameBuf, compBuf);
    centralParts.push(cd, nameBuf);
    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(xlsxPath, Buffer.concat([...localParts, cdBuf, eocd]));
}

async function main() {
  const outArg = getArg('out');
  const today = formatDateYmd(new Date());
  const exportsDir = path.join(APP_ROOT_DIR, 'exports');
  fs.mkdirSync(exportsDir, { recursive: true });
  const outputPath = outArg
    ? path.resolve(outArg)
    : path.join(exportsDir, `system-jobs-by-unit-${today}.xlsx`);

  // Read-only queries (zero writes)
  const rawJobs = await executeSql<RawJobRow>(`
    SELECT
      j.id,
      j.complex_id,
      c.name AS complex_name,
      j.unit_id,
      u.name AS unit_name,
      j.title,
      j.official_workers,
      j.contractor_workers,
      j.subcontractor_workers,
      j.worker_count,
      j.profile_headcount,
      j.daily_hours_source,
      j.is_active,
      j.is_official,
      j.merged_into_job_id,
      j.source,
      j.created_at
    FROM exposure_jobs j
    LEFT JOIN exposure_complexes c ON c.id = j.complex_id
    LEFT JOIN exposure_units u ON u.id = j.unit_id
    ORDER BY COALESCE(c.name, '~~~') ASC, COALESCE(u.name, '~~~') ASC, j.title ASC, j.id ASC;
  `);

  // Active (non-superseded) risk assessments — latest assessment version per job
  const riskAggRows = await executeSql<RiskAggRow>(`
    WITH latest_ra AS (
      SELECT DISTINCT ON (job_id) id, job_id
      FROM risk_assessments
      WHERE is_demo = FALSE
      ORDER BY job_id, version DESC, id DESC
    )
    SELECT
      ra.job_id,
      COUNT(r.id)::int AS total,
      COUNT(r.id) FILTER (WHERE r.initial_level_rank = 1)::int AS negligible,
      COUNT(r.id) FILTER (WHERE r.initial_level_rank = 2)::int AS low,
      COUNT(r.id) FILTER (WHERE r.initial_level_rank = 3)::int AS moderate,
      COUNT(r.id) FILTER (WHERE r.initial_level_rank = 4)::int AS high,
      COUNT(r.id) FILTER (WHERE r.initial_level_rank = 5)::int AS very_high,
      COUNT(r.id) FILTER (WHERE r.initial_level_rank IS NULL)::int AS unranked
    FROM latest_ra ra
    JOIN risk_factor_results r ON r.assessment_id = ra.id
    WHERE r.is_superseded = FALSE AND r.is_demo = FALSE
    GROUP BY ra.job_id;
  `);
  const riskByJob = new Map(riskAggRows.map((r) => [r.job_id, r]));

  // Official summary job IDs (org_summary_assessment)
  const officialRows = await executeSql<{ matched_job_id: string }>(`
    SELECT DISTINCT matched_job_id
    FROM org_summary_assessment
    WHERE matched_job_id IS NOT NULL;
  `);
  const officialJobIds = new Set(officialRows.map((r) => r.matched_job_id));

  // Activities count per job
  const activityRows = await executeSql<{ job_id: string; cnt: number }>(`
    SELECT job_id, COUNT(*)::int AS cnt
    FROM exposure_job_activities
    GROUP BY job_id;
  `);
  const activitiesByJob = new Map(activityRows.map((r) => [r.job_id, Number(r.cnt)]));

  // Batch IDs from audit_log (most recent batch per job)
  const batchRows = await executeSql<{ entity_id: string; batch_id: string | null }>(`
    SELECT DISTINCT ON (entity_id) entity_id, batch_id
    FROM audit_log
    WHERE entity = 'exposure_jobs' AND batch_id IS NOT NULL AND BTRIM(batch_id) <> ''
    ORDER BY entity_id, created_at ASC, id ASC;
  `);
  const batchByJob = new Map<string, string>();
  for (const r of batchRows) {
    if (r.batch_id) batchByJob.set(r.entity_id, r.batch_id);
  }

  // Fallback batch_id from job_change_history
  const jchBatchRows = await executeSql<{ job_id: string; batch_id: string | null }>(`
    SELECT DISTINCT ON (job_id) job_id, batch_id
    FROM job_change_history
    WHERE batch_id IS NOT NULL AND BTRIM(batch_id) <> ''
    ORDER BY job_id, id ASC;
  `);
  for (const r of jchBatchRows) {
    if (r.batch_id && !batchByJob.has(r.job_id)) {
      batchByJob.set(r.job_id, r.batch_id);
    }
  }

  // Duplicate detection key: (complex_id || '__NONE__') + '::' + (unit_id || '__NONE__') + '::' + normalizedKey
  const keyCounts = new Map<string, number>();
  for (const r of rawJobs) {
    const nKey = normalizeJobTitleKey(r.title);
    const fullKey = `${r.complex_id || '__NONE__'}::${r.unit_id || '__NONE__'}::${nKey}`;
    keyCounts.set(fullKey, (keyCounts.get(fullKey) || 0) + 1);
  }

  const enrichedJobs: EnrichedJob[] = rawJobs.map((r) => {
    const nKey = normalizeJobTitleKey(r.title);
    const fullKey = `${r.complex_id || '__NONE__'}::${r.unit_id || '__NONE__'}::${nKey}`;
    const isDuplicate = (keyCounts.get(fullKey) || 0) > 1;
    const isMerged = Boolean(r.merged_into_job_id);
    const activitiesCount = activitiesByJob.get(r.id) || 0;
    const hasPassport = activitiesCount > 0 || String(r.source ?? '').trim() === 'شناسنامه';
    const inOfficialSummary = officialJobIds.has(r.id);

    const parts: string[] = [];
    parts.push(r.is_active ? 'فعال' : 'غیرفعال');
    if (isMerged) parts.push('ادغام‌شده');
    if (isDuplicate) parts.push('تکراری');

    const offW = r.official_workers;
    const conW = r.contractor_workers;
    const subW = r.subcontractor_workers;
    const computedTotal =
      offW !== null || conW !== null || subW !== null
        ? (offW || 0) + (conW || 0) + (subW || 0)
        : r.worker_count !== null
          ? r.worker_count
          : r.profile_headcount !== null
            ? r.profile_headcount
            : '';

    const ra = riskByJob.get(r.id);

    return {
      jobId: r.id,
      complexId: r.complex_id,
      complexName: r.complex_name || 'بدون مجتمع',
      unitId: r.unit_id,
      unitName: r.unit_name || 'بدون واحد',
      title: r.title,
      normalizedKey: nKey,
      officialWorkers: offW !== null ? offW : '',
      contractorWorkers: conW !== null ? conW : '',
      totalWorkers: computedTotal,
      riskTotal: ra?.total || 0,
      riskNegligible: ra?.negligible || 0,
      riskLow: ra?.low || 0,
      riskModerate: ra?.moderate || 0,
      riskHigh: ra?.high || 0,
      riskVeryHigh: ra?.very_high || 0,
      riskUnranked: ra?.unranked || 0,
      origin: mapOriginLabel(r.source, r.merged_into_job_id),
      batchId: batchByJob.get(r.id) || '',
      createdAt: formatIsoDate(r.created_at),
      inOfficialSummary,
      activitiesCount,
      hasPassport,
      dailyHoursSource: r.daily_hours_source || '',
      isActive: Boolean(r.is_active),
      isMerged,
      isDuplicate,
      statusLabel: parts.join(' / '),
    };
  });

  // Build workbook
  const wb = XLSX.utils.book_new();

  // Group by complex
  const complexOrderPreferred = [
    'ادارات ستادی',
    'آب نیرو',
    'بسپاران',
    'فرآورش ۱',
    'فرآورش ۲',
    'پشتیبانی خدمات',
    'پشتیبانی تعمیرات',
    'کیمیا',
  ];
  const byComplex = new Map<string, EnrichedJob[]>();
  for (const j of enrichedJobs) {
    let arr = byComplex.get(j.complexName);
    if (!arr) {
      arr = [];
      byComplex.set(j.complexName, arr);
    }
    arr.push(j);
  }
  const complexNames = [
    ...complexOrderPreferred.filter((n) => byComplex.has(n)),
    ...[...byComplex.keys()].filter((n) => !complexOrderPreferred.includes(n)).sort(),
  ];

  // 1. Helper sheet: خلاصه مجتمع
  const complexSummaryRows: Array<Array<string | number>> = [
    ['مجتمع', 'کل ردیف شغل در سامانه', 'رسمی (دید رسمی)', 'غیررسمی', 'تکراری', 'غیرفعال', 'بدون واحد', 'بدون مجتمع'],
  ];
  const complexStatsReport: Array<{
    complex: string;
    total: number;
    official: number;
    unofficial: number;
    duplicate: number;
    inactive: number;
    missingUnit: number;
    missingComplex: number;
  }> = [];

  for (const cName of complexNames) {
    const list = byComplex.get(cName) || [];
    const stat = {
      complex: cName,
      total: list.length,
      official: list.filter((j) => j.inOfficialSummary).length,
      unofficial: list.filter((j) => !j.inOfficialSummary).length,
      duplicate: list.filter((j) => j.isDuplicate).length,
      inactive: list.filter((j) => !j.isActive).length,
      missingUnit: list.filter((j) => !j.unitId).length,
      missingComplex: list.filter((j) => !j.complexId).length,
    };
    complexStatsReport.push(stat);
    complexSummaryRows.push([
      stat.complex,
      stat.total,
      stat.official,
      stat.unofficial,
      stat.duplicate,
      stat.inactive,
      stat.missingUnit,
      stat.missingComplex,
    ]);
  }
  const grandTotal = {
    total: enrichedJobs.length,
    official: enrichedJobs.filter((j) => j.inOfficialSummary).length,
    unofficial: enrichedJobs.filter((j) => !j.inOfficialSummary).length,
    duplicate: enrichedJobs.filter((j) => j.isDuplicate).length,
    inactive: enrichedJobs.filter((j) => !j.isActive).length,
    missingUnit: enrichedJobs.filter((j) => !j.unitId).length,
    missingComplex: enrichedJobs.filter((j) => !j.complexId).length,
  };
  complexSummaryRows.push([
    'جمع کل',
    grandTotal.total,
    grandTotal.official,
    grandTotal.unofficial,
    grandTotal.duplicate,
    grandTotal.inactive,
    grandTotal.missingUnit,
    grandTotal.missingComplex,
  ]);
  const wsComplexSum = XLSX.utils.aoa_to_sheet(complexSummaryRows);
  setWorksheetRtl(wsComplexSum, [24, 22, 18, 12, 12, 12, 12, 12]);
  XLSX.utils.book_append_sheet(wb, wsComplexSum, 'خلاصه مجتمع');

  // 2. Helper sheet: خلاصه واحد
  const unitSummaryRows: Array<Array<string | number>> = [
    [
      'مجتمع',
      'واحد',
      'تعداد شغل ثبت‌شده در سامانه',
      'تعداد شغل رسمی (دید رسمی)',
      'تعداد غیررسمی',
      'تعداد تکراری',
      'تعداد غیرفعال',
    ],
  ];
  for (const cName of complexNames) {
    const list = byComplex.get(cName) || [];
    const byUnit = new Map<string, EnrichedJob[]>();
    for (const j of list) {
      let arr = byUnit.get(j.unitName);
      if (!arr) {
        arr = [];
        byUnit.set(j.unitName, arr);
      }
      arr.push(j);
    }
    const unitNames = [...byUnit.keys()].sort((a, b) => a.localeCompare(b, 'fa'));
    for (const uName of unitNames) {
      const uList = byUnit.get(uName) || [];
      unitSummaryRows.push([
        cName,
        uName,
        uList.length,
        uList.filter((j) => j.inOfficialSummary).length,
        uList.filter((j) => !j.inOfficialSummary).length,
        uList.filter((j) => j.isDuplicate).length,
        uList.filter((j) => !j.isActive).length,
      ]);
    }
  }
  const wsUnitSum = XLSX.utils.aoa_to_sheet(unitSummaryRows);
  setWorksheetRtl(wsUnitSum, [22, 30, 24, 22, 14, 12, 14]);
  XLSX.utils.book_append_sheet(wb, wsUnitSum, 'خلاصه واحد');

  // 3. Helper sheet: تکراری‌ها
  const dupJobs = enrichedJobs.filter((j) => j.isDuplicate);
  const dupRows: Array<Array<string | number>> = [
    ['مجتمع', ...JOB_SHEET_HEADERS],
    ...dupJobs.map((j) => [j.complexName, ...jobToRowArray(j)]),
  ];
  const wsDup = XLSX.utils.aoa_to_sheet(dupRows);
  setWorksheetRtl(wsDup, [20, ...JOB_COL_WIDTHS]);
  XLSX.utils.book_append_sheet(wb, wsDup, 'تکراری‌ها');

  // 4. Helper sheet: بدون واحد یا مجتمع
  const orphanJobs = enrichedJobs.filter((j) => !j.complexId || !j.unitId);
  const orphanRows: Array<Array<string | number>> = [
    ['مجتمع', ...JOB_SHEET_HEADERS],
    ...orphanJobs.map((j) => [j.complexName, ...jobToRowArray(j)]),
  ];
  const wsOrphan = XLSX.utils.aoa_to_sheet(orphanRows);
  setWorksheetRtl(wsOrphan, [20, ...JOB_COL_WIDTHS]);
  XLSX.utils.book_append_sheet(wb, wsOrphan, 'بدون واحد یا مجتمع');

  // 5. Helper sheet: راهنما
  const guideRows: Array<Array<string>> = [
    ['ستون / مفهوم', 'منبع جدول / فرمول محاسبه'],
    ['هر ردیف در شیت مجتمع', 'یک شغل از جدول exposure_jobs (شامل همه ردیف‌های فعال، غیرفعال و ادغام‌شده)'],
    ['شناسه شغل (job_id)', 'exposure_jobs.id'],
    ['تعداد رسمی / پیمانکار / جمع نفرات', 'exposure_jobs.official_workers و contractor_workers؛ جمع نفرات = مجموع رسمی+پیمانکار+پیمانکار فرعی در صورت ثبت، در غیر این صورت worker_count یا profile_headcount'],
    ['ریسک‌های ارزیابی‌شده', 'آخرین نسخه risk_assessments (با is_demo=false) و شمارش ردیف‌های risk_factor_results با is_superseded=false و is_demo=false'],
    ['قابل قبول (ناچیز)', 'risk_factor_results.initial_level_rank = 1'],
    ['اهمیت کم (پایین)', 'risk_factor_results.initial_level_rank = 2'],
    ['متوسط', 'risk_factor_results.initial_level_rank = 3'],
    ['زیاد (بالا)', 'risk_factor_results.initial_level_rank = 4'],
    ['خیلی زیاد (خیلی بالا)', 'risk_factor_results.initial_level_rank = 5'],
    ['بدون رتبه', 'risk_factor_results.initial_level_rank IS NULL (ثبت‌شده ولی بدون رتبه اولیه محاسبه‌شده)'],
    ['منشأ ردیف', 'اگر merged_into_job_id پر باشد: انتقال/ادغام؛ در غیر این صورت بر اساس exposure_jobs.source (فهرست رسمی/شناسنامه/ورود دستی/نامشخص)'],
    ['batch_id', 'اولین batch_id ثبت‌شده در audit_log (یا job_change_history) برای آن شغل'],
    ['در فهرست رسمی (دید رسمی)؟', 'بررسی وجود exposure_jobs.id در org_summary_assessment.matched_job_id (بله/خیر)'],
    ['تعداد فعالیت‌ها', 'شمارش ردیف‌های exposure_job_activities برای هر job_id'],
    ['دارای شناسنامه؟', 'اگر تعداد فعالیت‌ها > 0 یا source = «شناسنامه» باشد: بله'],
    ['daily_hours_source', 'exposure_jobs.daily_hours_source (profile | weekly_only | missing)'],
    ['وضعیت', 'ترکیبی از is_active (فعال/غیرفعال)، merged_into_job_id (ادغام‌شده) و کلید یکسان‌سازی تکراری در همان مجتمع و واحد (تکراری)'],
    ['کلید یکسان‌سازی', 'عنوان شغل پس از تبدیل ی/ک عربی به فارسی، حذف نیم‌فاصله (ZWNJ)، ادغام فاصله‌های اضافی و کوچک‌سازی حروف انگلیسی'],
  ];
  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  setWorksheetRtl(wsGuide, [32, 90]);
  XLSX.utils.book_append_sheet(wb, wsGuide, 'راهنما');

  // 6. Per-complex sheets (grouped by unit with a unit header row between units)
  for (const cName of complexNames) {
    const list = byComplex.get(cName) || [];
    const byUnit = new Map<string, EnrichedJob[]>();
    for (const j of list) {
      let arr = byUnit.get(j.unitName);
      if (!arr) {
        arr = [];
        byUnit.set(j.unitName, arr);
      }
      arr.push(j);
    }
    const unitNames = [...byUnit.keys()].sort((a, b) => a.localeCompare(b, 'fa'));
    const aoa: Array<Array<string | number>> = [JOB_SHEET_HEADERS];
    for (const uName of unitNames) {
      const uList = byUnit.get(uName) || [];
      aoa.push([`واحد: ${uName} (${uList.length} ردیف شغل)`]);
      for (const j of uList) {
        aoa.push(jobToRowArray(j));
      }
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    setWorksheetRtl(ws, JOB_COL_WIDTHS);
    XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(cName));
  }

  XLSX.writeFile(wb, outputPath, { bookType: 'xlsx', compression: true });
  patchXlsxRightToLeft(outputPath);

  console.log(
    JSON.stringify(
      {
        outputPath,
        grandTotal,
        complexes: complexStatsReport,
        sheetsCount: wb.SheetNames.length,
        sheetNames: wb.SheetNames,
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('[export-system-jobs-by-unit ERROR]:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
