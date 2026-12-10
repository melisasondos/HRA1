export interface JalaliDateInfo {
  gregorianDate: string; // YYYY-MM-DD
  jalaliYear: number;
  jalaliMonth: number;
  jalaliDay: number;
  jalaliDate: string; // YYYY/MM/DD (ASCII digits)
  jalaliMonthNameFa: string;
  jalaliSeasonNumber: number; // 1..4
  jalaliSeasonFa: 'بهار' | 'تابستان' | 'پاییز' | 'زمستان';
  jalaliYearMonth: string; // YYYY/MM
}

export const PERSIAN_MONTH_NAMES: readonly string[] = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export function normalizeDigitsToAscii(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function div(a: number, b: number): number {
  return Math.trunc(a / b);
}

function mod(a: number, b: number): number {
  return a - div(a, b) * b;
}

function jalCal(jy: number): { leap: number; gy: number; march: number } {
  const breaks = [
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097,
    2192, 2262, 2324, 2394, 2456, 3178,
  ];
  const gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0];
  let jump = 0;

  for (let i = 1; i < breaks.length; i += 1) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }

  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) {
    leapJ += 1;
  }

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;

  if (jump - n < 6) {
    n = n - jump + div(jump + 4, 33) * 33;
  }
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) {
    leap = 4;
  }

  return { leap, gy, march };
}

function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn: number): { jy: number; jm: number; jd: number } {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) {
      const jm = 1 + div(k, 31);
      const jd = mod(k, 31) + 1;
      return { jy, jm, jd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  const jm = 7 + div(k, 30);
  const jd = mod(k, 30) + 1;
  return { jy, jm, jd };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function gregorianToJalaliInfo(dateInput: Date | string): JalaliDateInfo {
  let gy: number;
  let gm: number;
  let gd: number;

  if (dateInput instanceof Date) {
    gy = dateInput.getUTCFullYear();
    gm = dateInput.getUTCMonth() + 1;
    gd = dateInput.getUTCDate();
  } else {
    const clean = normalizeDigitsToAscii(dateInput).trim();
    const match = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) {
      gy = parseInt(match[1], 10);
      gm = parseInt(match[2], 10);
      gd = parseInt(match[3], 10);
    } else {
      const parsed = new Date(clean);
      const safe = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
      gy = safe.getUTCFullYear();
      gm = safe.getUTCMonth() + 1;
      gd = safe.getUTCDate();
    }
  }

  const j = d2j(g2d(gy, gm, gd));
  const seasonNumber = Math.ceil(j.jm / 3);
  const seasons: readonly ['بهار', 'تابستان', 'پاییز', 'زمستان'] = [
    'بهار',
    'تابستان',
    'پاییز',
    'زمستان',
  ];

  return {
    gregorianDate: `${gy}-${pad2(gm)}-${pad2(gd)}`,
    jalaliYear: j.jy,
    jalaliMonth: j.jm,
    jalaliDay: j.jd,
    jalaliDate: `${j.jy}/${pad2(j.jm)}/${pad2(j.jd)}`,
    jalaliMonthNameFa: PERSIAN_MONTH_NAMES[j.jm - 1] || 'نامشخص',
    jalaliSeasonNumber: seasonNumber,
    jalaliSeasonFa: seasons[Math.max(0, Math.min(3, seasonNumber - 1))],
    jalaliYearMonth: `${j.jy}/${pad2(j.jm)}`,
  };
}

/**
 * Converts a Jalali (1300-1599) or Gregorian (1900-2199) date string into
 * an ISO Gregorian date string (YYYY-MM-DD) plus canonical Jalali string.
 * Returns null for gregorianDate if unparseable.
 */
export function parseFlexibleDateToGregorianAndJalali(rawInput?: string | null): {
  gregorianDate: string | null;
  jalaliDate: string | null;
} {
  if (!rawInput || typeof rawInput !== 'string') {
    return { gregorianDate: null, jalaliDate: null };
  }

  const normalized = normalizeDigitsToAscii(rawInput).trim();
  if (!normalized) {
    return { gregorianDate: null, jalaliDate: null };
  }

  // Match YYYY/MM/DD or YYYY-MM-DD
  const ymdMatch = normalized.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymdMatch) {
    const y = parseInt(ymdMatch[1], 10);
    const m = parseInt(ymdMatch[2], 10);
    const d = parseInt(ymdMatch[3], 10);

    if (y >= 1300 && y <= 1599 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const g = d2g(j2d(y, m, d));
      return {
        gregorianDate: `${g.gy}-${pad2(g.gm)}-${pad2(g.gd)}`,
        jalaliDate: `${y}/${pad2(m)}/${pad2(d)}`,
      };
    }

    if (y >= 1900 && y <= 2199 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const iso = `${y}-${pad2(m)}-${pad2(d)}`;
      const info = gregorianToJalaliInfo(iso);
      return {
        gregorianDate: iso,
        jalaliDate: info.jalaliDate,
      };
    }
  }

  // Fallback: try ISO timestamp / native Date parsing
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) {
    const info = gregorianToJalaliInfo(parsed);
    return {
      gregorianDate: info.gregorianDate,
      jalaliDate: info.jalaliDate,
    };
  }

  return { gregorianDate: null, jalaliDate: normalized };
}
