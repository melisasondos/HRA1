/**
 * Persian text normalization, digit conversion, and reversed section-path parsing
 * for Dr. Jahangiri's Occupational Health Risk Assessment book.
 */

const PERSIAN_TO_ASCII_DIGITS: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

const ASCII_TO_PERSIAN_DIGITS: Record<string, string> = {
  '0': '۰',
  '1': '۱',
  '2': '۲',
  '3': '۳',
  '4': '۴',
  '5': '۵',
  '6': '۶',
  '7': '۷',
  '8': '۸',
  '9': '۹',
};

const CHAPTER_ORDINAL_MAP: Record<string, number> = {
  اول: 1,
  یکم: 1,
  دوم: 2,
  سوم: 3,
  چهارم: 4,
  پنجم: 5,
  ششم: 6,
  هفتم: 7,
  هشتم: 8,
  نهم: 9,
  دهم: 10,
  یازدهم: 11,
  دوازدهم: 12,
  سیزدهم: 13,
  چهاردهم: 14,
  پانزدهم: 15,
  شانزدهم: 16,
};

export function toAsciiDigits(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (ch) => PERSIAN_TO_ASCII_DIGITS[ch] ?? ch);
}

export function toPersianDigits(input: string): string {
  return input.replace(/[0-9]/g, (ch) => ASCII_TO_PERSIAN_DIGITS[ch] ?? ch);
}

/**
 * Normalizes Persian/Arabic characters, diacritics, ZWNJ, and digits for full-text search.
 */
export function normalizePersianForSearch(input: string): string {
  let out = input
    .replace(/\u064A|\u0649/g, 'ی') // Arabic Yeh / Alef Maksura -> Persian Yeh
    .replace(/\u0643/g, 'ک') // Arabic Kaf -> Persian Kaf
    .replace(/\u0629/g, 'ه') // Teh Marbuta -> Heh
    .replace(/[\u0622\u0623\u0625\u0671]/g, 'ا') // Alef Madda / Hamza -> Alef
    .replace(/\u0624/g, 'و')
    .replace(/\u0626/g, 'ی')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Diacritics & Tatweel
    .replace(/[\u200C\u200D\u200E\u200F]/g, ' '); // ZWNJ / directional marks -> space

  out = toAsciiDigits(out).toLowerCase();
  out = out.replace(/\s+/g, ' ').trim();
  return out;
}

/**
 * Normalizes display text lightly (Arabic Yeh/Kaf -> Persian, collapse stray whitespace)
 * without destroying ZWNJ or Persian digits.
 */
export function normalizePersianDisplay(input: string): string {
  return input
    .replace(/\u064A|\u0649/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u200E\u200F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export interface ParsedChapterHeader {
  number: number;
  title: string;
}

export function parseChapterHeading(rawText: string): ParsedChapterHeader | null {
  const clean = normalizePersianDisplay(rawText);
  const m = clean.match(/^فصل\s+(\S+)\s*:\s*(.+)$/);
  if (!m) return null;

  const ordWord = toAsciiDigits(m[1].trim());
  let chapterNum = CHAPTER_ORDINAL_MAP[m[1].trim()];
  if (!chapterNum && /^\d+$/.test(ordWord)) {
    chapterNum = parseInt(ordWord, 10);
  }
  if (!chapterNum || chapterNum < 1 || chapterNum > 16) {
    return null;
  }

  return {
    number: chapterNum,
    title: m[2].replace(/\s+/g, ' ').trim(),
  };
}

/**
 * Reverses book section numbering where the last segment is the chapter number:
 * e.g., "۴-۲-۷" -> "7.2.4", "۱-۷-۲-۲-۲" -> "2.2.2.7.1", "۶-۱-" -> "1.6".
 */
export function reverseSectionLabelToPath(sectionLabel: string): string {
  const ascii = toAsciiDigits(sectionLabel)
    .replace(/[–—]/g, '-')
    .replace(/^-+|-+$/g, '')
    .trim();
  const parts = ascii
    .split(/[-.]/)
    .map((p) => p.trim())
    .filter((p) => /^\d+$/.test(p));
  if (parts.length < 2) return ascii;
  return [...parts].reverse().join('.');
}

export interface ExtractedSectionRef {
  sectionLabel: string;
  sectionPath: string;
  sectionTitle: string;
  chapterFromNumber: number;
}

/**
 * Detects single or compound section headings at the start of a paragraph.
 * Examples:
 * - "۱-۱- مقدمه"
 * - "۱-۷-۲-۲-۲- عنوان بخش"
 * - "۳-۲-۷ و ۴-۲-۷- عنوان ترکیبی" -> returns TWO ExtractedSectionRef items
 */
export function extractSectionHeadings(rawText: string): ExtractedSectionRef[] {
  const clean = normalizePersianDisplay(rawText);
  if (!clean) return [];

  // Exclude table/figure/formula captions and numbered bullet items inside lists
  if (/^(جدول|شکل|رابطه|نمودار)\b/.test(clean)) {
    return [];
  }

  // Compound heading: "<num>-<num>... و/تا <num>-<num>... [- ] <title>"
  const compoundMatch = clean.match(
    /^([۰-۹0-9]+(?:\s*[-–]\s*[۰-۹0-9]+)+)\s*[-–]?\s+(?:و|تا)\s+([۰-۹0-9]+(?:\s*[-–]\s*[۰-۹0-9]+)+)\s*[-–]\s*(.+)$/
  );
  if (compoundMatch) {
    const label1 = compoundMatch[1].replace(/\s+/g, '').trim();
    const label2 = compoundMatch[2].replace(/\s+/g, '').trim();
    const title = compoundMatch[3].trim();
    const path1 = reverseSectionLabelToPath(label1);
    const path2 = reverseSectionLabelToPath(label2);
    const ch1 = parseInt(path1.split('.')[0] || '0', 10);
    const ch2 = parseInt(path2.split('.')[0] || '0', 10);
    if (title.length >= 2) {
      return [
        { sectionLabel: label1, sectionPath: path1, sectionTitle: title, chapterFromNumber: ch1 },
        { sectionLabel: label2, sectionPath: path2, sectionTitle: title, chapterFromNumber: ch2 },
      ];
    }
  }

  // Standard section heading: "<num>-<num>(...)- <title>"
  // Require trailing hyphen not immediately followed by a digit (prevents splitting a longer section number like ۲-۳-۵).
  const singleMatch = clean.match(
    /^([۰-۹0-9]+(?:\s*[-–]\s*[۰-۹0-9]+)+)\s*[-–]\s*(?![۰-۹0-9])(.+)$/
  );
  if (singleMatch) {
    const label = singleMatch[1].replace(/\s+/g, '').trim();
    const rest = singleMatch[2].trim();
    // Avoid false positives like date ranges "1390-1395 ..." or years/measurements
    const parts = toAsciiDigits(label).split(/[-–]/);
    if (
      parts.length >= 2 &&
      parts.length <= 6 &&
      parts.every((p) => p.length <= 2 && parseInt(p, 10) >= 1 && parseInt(p, 10) <= 30)
    ) {
      const path = reverseSectionLabelToPath(label);
      const chapterFromNumber = parseInt(path.split('.')[0] || '0', 10);
      // Extract concise section title (if inline colon explanation exists, keep heading prefix up to colon if very long)
      let sectionTitle = rest;
      if (sectionTitle.length > 140 && sectionTitle.includes(':')) {
        const beforeColon = sectionTitle.split(':')[0].trim();
        if (beforeColon.length >= 3 && beforeColon.length <= 140) {
          sectionTitle = beforeColon;
        }
      }
      return [
        {
          sectionLabel: label,
          sectionPath: path,
          sectionTitle,
          chapterFromNumber,
        },
      ];
    }
  }

  return [];
}
