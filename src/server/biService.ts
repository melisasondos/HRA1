import { executeSql, type SqlParam, type SqlRow } from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import {
  normalizeDigitsToAscii,
  parseFlexibleDateToGregorianAndJalali,
} from '../db/jalaliDate.ts';

export type BiDatasetKey = 'dim-org' | 'fact-risk' | 'fact-actions' | 'dim-date' | 'oel-official';
export type BiOutputFormat = 'json' | 'csv';

export class BiQueryValidationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, code = 'INVALID_QUERY_PARAM', statusCode = 400) {
    super(message);
    this.name = 'BiQueryValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface BiViewDefinition {
  viewName: string;
  fileName: string;
  orderBy: string;
  columns: ReadonlyArray<string>;
  dateColumns: ReadonlySet<string>;
  timestampColumns: ReadonlySet<string>;
  numericColumns: ReadonlySet<string>;
  fromSql?: string;
  baseWhereSql?: string;
  selectExpressions?: ReadonlyArray<string>;
}

const BI_DATASET_DEFINITIONS: Record<BiDatasetKey, BiViewDefinition> = {
  'dim-org': {
    viewName: 'vw_dim_org',
    fileName: 'dim_org',
    orderBy: 'complex_name ASC, unit_name ASC, job_title ASC, job_id ASC',
    columns: [
      'job_id',
      'complex_id',
      'complex_name',
      'complex_theme_color',
      'unit_id',
      'unit_name',
      'job_title',
      'role_type',
      'work_type',
      'seg_code',
      'worker_count',
      'shift_pattern',
      'exposure_duration_hours',
      'existing_controls',
      'exposure_notes',
      'updated_at',
    ],
    dateColumns: new Set(),
    timestampColumns: new Set(['updated_at']),
    numericColumns: new Set(['worker_count']),
  },
  'fact-risk': {
    viewName: 'vw_fact_risk',
    fileName: 'fact_risk',
    orderBy: 'assessment_date DESC NULLS LAST, factor_result_id ASC',
    columns: [
      'factor_result_id',
      'assessment_id',
      'job_id',
      'complex_id',
      'complex_name',
      'complex_theme_color',
      'unit_id',
      'unit_name',
      'job_title',
      'assessment_version',
      'assessment_date',
      'assessment_date_jalali',
      'shift_hours',
      'seg_code',
      'worker_count',
      'assessment_status',
      'prepared_by',
      'reviewed_by',
      'approved_by',
      'category',
      'factor_key',
      'factor_name',
      'measured_value',
      'measured_text',
      'oel',
      'al',
      'unit_of_measure',
      'initial_er',
      'initial_hr',
      'initial_score',
      'initial_level_rank',
      'initial_level_fa',
      'initial_level_en',
      'initial_color_hex',
      'residual_er',
      'residual_hr',
      'residual_score',
      'residual_level_rank',
      'residual_level_fa',
      'residual_level_en',
      'residual_color_hex',
      'hazard_code',
      'hazard_group',
      'consequence',
      'recommended_controls',
      'exposure_to_oel_ratio',
      'risk_reduction_percent',
      'level_rank_reduction',
      'is_demo',
      'created_at',
      'updated_at',
    ],
    dateColumns: new Set(['assessment_date']),
    timestampColumns: new Set(['created_at', 'updated_at']),
    numericColumns: new Set([
      'factor_result_id',
      'assessment_id',
      'assessment_version',
      'worker_count',
      'measured_value',
      'oel',
      'al',
      'initial_er',
      'initial_hr',
      'initial_score',
      'initial_level_rank',
      'residual_er',
      'residual_hr',
      'residual_score',
      'residual_level_rank',
      'exposure_to_oel_ratio',
      'risk_reduction_percent',
      'level_rank_reduction',
    ]),
  },
  'fact-actions': {
    viewName: 'vw_fact_actions',
    fileName: 'fact_actions',
    orderBy: 'created_at DESC NULLS LAST, action_id ASC',
    columns: [
      'action_id',
      'company_id',
      'complex_id',
      'complex_name',
      'complex_theme_color',
      'unit_id',
      'unit_name',
      'job_id',
      'job_title',
      'factor_result_id',
      'factor_key',
      'factor_name',
      'chapter_number',
      'chapter_title',
      'hazard_category',
      'hazard_source',
      'control_level',
      'title',
      'description',
      'responsible_party',
      'target_timeline',
      'due_date',
      'completed_at',
      'estimated_cost',
      'risk_reduction_percent',
      'alarp_impact',
      'status',
      'status_label',
      'overdue_days',
      'is_overdue',
      'reference_standard',
      'initial_risk_score',
      'residual_risk_score',
      'disproportion_factor',
      'source_assessment_id',
      'is_demo',
      'created_at',
      'updated_at',
    ],
    dateColumns: new Set(['due_date']),
    timestampColumns: new Set(['completed_at', 'created_at', 'updated_at']),
    numericColumns: new Set([
      'factor_result_id',
      'chapter_number',
      'risk_reduction_percent',
      'overdue_days',
    ]),
  },
  'dim-date': {
    viewName: 'vw_dim_date',
    fileName: 'dim_date',
    orderBy: 'date_key ASC',
    columns: [
      'date_key',
      'gregorian_year',
      'gregorian_month',
      'gregorian_day',
      'jalali_date',
      'jalali_year',
      'jalali_month',
      'jalali_day',
      'jalali_month_name_fa',
      'jalali_season_number',
      'jalali_season_fa',
      'jalali_year_month',
      'updated_at',
    ],
    dateColumns: new Set(['date_key']),
    timestampColumns: new Set(['updated_at']),
    numericColumns: new Set([
      'gregorian_year',
      'gregorian_month',
      'gregorian_day',
      'jalali_year',
      'jalali_month',
      'jalali_day',
      'jalali_season_number',
    ]),
  },
  'oel-official': {
    viewName: 'oel_official',
    fileName: 'oel_official_ed6_verified',
    fromSql: 'oel_official',
    baseWhereSql: `edition = 6 AND status = 'expert_verified'`,
    orderBy: 'COALESCE(name_fa, substance_name) ASC, id ASC',
    columns: [
      'id',
      'agent_id',
      'oel_edition',
      'edition_year',
      'cas',
      'name_fa',
      'name_en',
      'twa_8h_value',
      'twa_8h_unit',
      'stel_value',
      'stel_unit',
      'ceiling_value',
      'ceiling_unit',
      'particulate_fraction',
      'skin',
      'notations',
      'mw',
      'status',
      'verified_at',
      'updated_at',
    ],
    selectExpressions: [
      'id',
      'agent_id',
      'edition AS oel_edition',
      'edition_year',
      'cas',
      'COALESCE(name_fa, substance_name) AS name_fa',
      'COALESCE(name_en, original_name) AS name_en',
      'twa_8h_value',
      'twa_8h_unit',
      'stel_value',
      'stel_unit',
      'ceiling_value',
      'ceiling_unit',
      'particulate_fraction',
      'skin',
      'notations',
      'mw',
      'status',
      'verified_at',
      'updated_at',
    ],
    dateColumns: new Set(),
    timestampColumns: new Set(['verified_at', 'updated_at']),
    numericColumns: new Set([
      'id',
      'oel_edition',
      'twa_8h_value',
      'stel_value',
      'ceiling_value',
      'mw',
    ]),
  },
};

export function resolveBiOutputFormat(
  rawFormat: unknown,
  acceptHeader: unknown
): BiOutputFormat {
  if (typeof rawFormat === 'string' && rawFormat.trim().length > 0) {
    const clean = rawFormat.trim().toLowerCase();
    if (clean === 'csv' || clean === 'json') return clean;
    throw new BiQueryValidationError(
      'مقدار پارامتر format نامعتبر است. فقط csv یا json پشتیبانی می‌شود.',
      'INVALID_FORMAT'
    );
  }

  if (typeof acceptHeader === 'string') {
    const lower = acceptHeader.toLowerCase();
    if (lower.includes('text/csv') && !lower.includes('application/json')) {
      return 'csv';
    }
  }

  return 'json';
}

export function parseUpdatedSinceParam(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    throw new BiQueryValidationError(
      'پارامتر updated_since باید رشته تاریخ/زمان معتبر باشد.',
      'INVALID_UPDATED_SINCE'
    );
  }
  const trimmed = normalizeDigitsToAscii(raw).trim();
  if (!trimmed) return null;
  if (trimmed.length > 64) {
    throw new BiQueryValidationError(
      'طول پارامتر updated_since بیش از حد مجاز است.',
      'INVALID_UPDATED_SINCE'
    );
  }

  // Try full ISO-8601 datetime first if time component is present
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed)) {
    const d = new Date(trimmed);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }

  // Fallback to flexible Gregorian or Jalali YYYY-MM-DD / YYYY/MM/DD
  const parsed = parseFlexibleDateToGregorianAndJalali(trimmed);
  if (parsed.gregorianDate) {
    return `${parsed.gregorianDate}T00:00:00.000Z`;
  }

  throw new BiQueryValidationError(
    'فرمت updated_since نامعتبر است. از ISO-8601 (مانند 2026-11-21T00:00:00Z) یا تاریخ شمسی/میلادی (1405/09/01) استفاده کنید.',
    'INVALID_UPDATED_SINCE'
  );
}

function normalizeCellValue(
  col: string,
  val: unknown,
  def: BiViewDefinition
): string | number | boolean | null {
  if (val === null || val === undefined) return null;

  if (def.dateColumns.has(col)) {
    if (val instanceof Date) {
      return Number.isNaN(val.getTime()) ? null : val.toISOString().slice(0, 10);
    }
    const str = String(val).trim();
    return str.length >= 10 ? str.slice(0, 10) : str || null;
  }

  if (def.timestampColumns.has(col)) {
    if (val instanceof Date) {
      return Number.isNaN(val.getTime()) ? null : val.toISOString();
    }
    const d = new Date(String(val));
    return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
  }

  if (def.numericColumns.has(col)) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (typeof val === 'string' && val.trim() !== '') {
      const n = Number(val);
      return Number.isFinite(n) ? n : val;
    }
    return null;
  }

  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  return String(val);
}

function escapeCsvCell(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  let safe = value;
  const isPureNumericString = /^-?\d+(?:\.\d+)?$/.test(safe);
  if (!isPureNumericString && /^[=+\-@\t\r]/.test(safe)) {
    safe = `'${safe}`;
  }
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializeRowsToUtf8BomCsv(
  columns: ReadonlyArray<string>,
  rows: ReadonlyArray<Record<string, string | number | boolean | null>>
): string {
  const headerLine = columns.map((col) => escapeCsvCell(col)).join(',');
  const dataLines = rows.map((row) =>
    columns.map((col) => escapeCsvCell(row[col] ?? null)).join(',')
  );
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export interface BiDatasetResult {
  dataset: BiDatasetKey;
  viewName: string;
  fileName: string;
  columns: ReadonlyArray<string>;
  rows: Array<Record<string, string | number | boolean | null>>;
  count: number;
  updatedSince: string | null;
  generatedAt: string;
}

export async function fetchBiDataset(
  dataset: BiDatasetKey,
  rawUpdatedSince?: unknown
): Promise<BiDatasetResult> {
  await initLocalPostgresDatabase();
  const def = BI_DATASET_DEFINITIONS[dataset];
  const updatedSince = parseUpdatedSinceParam(rawUpdatedSince);

  const selectCols = (def.selectExpressions || def.columns).join(', ');
  const params: SqlParam[] = [];
  const whereParts: string[] = [];
  if (def.baseWhereSql) {
    whereParts.push(`(${def.baseWhereSql})`);
  }
  if (updatedSince) {
    params.push(updatedSince);
    whereParts.push(`updated_at >= $${params.length}::timestamptz`);
  }
  const whereClause = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';

  const sql = `
    SELECT ${selectCols}
    FROM ${def.fromSql || def.viewName}
    ${whereClause}
    ORDER BY ${def.orderBy};
  `;

  const rawRows = await executeSql<SqlRow>(sql, params);
  const rows = rawRows.map((rawRow) => {
    const normalized: Record<string, string | number | boolean | null> = {};
    for (const col of def.columns) {
      normalized[col] = normalizeCellValue(col, rawRow[col], def);
    }
    return normalized;
  });

  return {
    dataset,
    viewName: def.viewName,
    fileName: def.fileName,
    columns: def.columns,
    rows,
    count: rows.length,
    updatedSince,
    generatedAt: new Date().toISOString(),
  };
}
