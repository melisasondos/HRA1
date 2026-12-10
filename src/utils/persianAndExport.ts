import * as XLSX from 'xlsx';
import type { ComplexThemeColor } from '../types';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

export function toFaDigits(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return '';
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function formatFaNumber(value: number, fractionDigits = 0): string {
  if (!Number.isFinite(value)) return '۰';
  const formatted = value.toLocaleString('en-US', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  return toFaDigits(formatted).replace(/,/g, '،');
}

export interface ComplexVisualStyle {
  hex: string;
  softHex: string;
  labelFa: string;
  dotClass: string;
  badgeClass: string;
  borderAccentClass: string;
}

export const COMPLEX_THEME_PALETTE: Record<ComplexThemeColor, ComplexVisualStyle> = {
  crimson: {
    hex: '#9e1c43',
    softHex: '#fdf2f6',
    labelFa: 'زرشکی',
    dotClass: 'bg-[#9e1c43]',
    badgeClass: 'bg-[#9e1c43]/10 text-[#9e1c43] border-[#9e1c43]/25 dark:bg-[#9e1c43]/20 dark:text-rose-200',
    borderAccentClass: 'border-[#9e1c43]/40',
  },
  emerald: {
    hex: '#1b7a43',
    softHex: '#ecfdf3',
    labelFa: 'سبز زمردی',
    dotClass: 'bg-[#1b7a43]',
    badgeClass: 'bg-[#1b7a43]/10 text-[#1b7a43] border-[#1b7a43]/25 dark:bg-[#1b7a43]/20 dark:text-emerald-200',
    borderAccentClass: 'border-[#1b7a43]/40',
  },
  purple: {
    hex: '#7e22ce',
    softHex: '#f5f3ff',
    labelFa: 'بنفش',
    dotClass: 'bg-[#7e22ce]',
    badgeClass: 'bg-[#7e22ce]/10 text-[#7e22ce] border-[#7e22ce]/25 dark:bg-[#7e22ce]/20 dark:text-purple-200',
    borderAccentClass: 'border-[#7e22ce]/40',
  },
  amber: {
    hex: '#9a5b13',
    softHex: '#fffbeb',
    labelFa: 'کهربایی',
    dotClass: 'bg-[#9a5b13]',
    badgeClass: 'bg-[#9a5b13]/10 text-[#9a5b13] border-[#9a5b13]/25 dark:bg-[#9a5b13]/20 dark:text-amber-200',
    borderAccentClass: 'border-[#9a5b13]/40',
  },
  teal: {
    hex: '#0f766e',
    softHex: '#f0fdfa',
    labelFa: 'فیروزه‌ای تیره',
    dotClass: 'bg-[#0f766e]',
    badgeClass: 'bg-[#0f766e]/10 text-[#0f766e] border-[#0f766e]/25 dark:bg-[#0f766e]/20 dark:text-teal-200',
    borderAccentClass: 'border-[#0f766e]/40',
  },
  magenta: {
    hex: '#86198f',
    softHex: '#fdf4ff',
    labelFa: 'ارغوانی',
    dotClass: 'bg-[#86198f]',
    badgeClass: 'bg-[#86198f]/10 text-[#86198f] border-[#86198f]/25 dark:bg-[#86198f]/20 dark:text-fuchsia-200',
    borderAccentClass: 'border-[#86198f]/40',
  },
  blue: {
    hex: '#1d4ed8',
    softHex: '#eff6ff',
    labelFa: 'آبی لاجوردی',
    dotClass: 'bg-[#1d4ed8]',
    badgeClass: 'bg-[#1d4ed8]/10 text-[#1d4ed8] border-[#1d4ed8]/25 dark:bg-[#1d4ed8]/20 dark:text-sky-200',
    borderAccentClass: 'border-[#1d4ed8]/40',
  },
  slate: {
    hex: '#334155',
    softHex: '#f8fafc',
    labelFa: 'خاکستری',
    dotClass: 'bg-[#334155]',
    badgeClass: 'bg-slate-500/10 text-slate-700 border-slate-500/25 dark:bg-slate-600/30 dark:text-slate-200',
    borderAccentClass: 'border-slate-500/40',
  },
};

export function getComplexTheme(color?: ComplexThemeColor): ComplexVisualStyle {
  return COMPLEX_THEME_PALETTE[color || 'teal'] || COMPLEX_THEME_PALETTE.teal;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTableToCsv(
  fileBaseName: string,
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>
): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const utf8BomContent = `\uFEFF${csvLines.join('\r\n')}`;
  const blob = new Blob([utf8BomContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileBaseName}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportTableToExcel(
  fileBaseName: string,
  sheetName: string,
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>
): void {
  const worksheetData = [
    [...headers],
    ...rows.map((r) => r.map((cell) => (cell === null || cell === undefined ? '' : cell))),
  ];
  const ws = XLSX.utils.aoa_to_sheet(worksheetData);
  ws['!views'] = [{ rightToLeft: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31) || 'گزارش');
  XLSX.writeFile(wb, `${fileBaseName}.xlsx`);
}
