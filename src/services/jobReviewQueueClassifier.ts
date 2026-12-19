/**
 * Shared classifier for pending job_matching_review_queue items.
 * Used identically by CSV report generation, backend API filtering/bulk-approval, and UI display.
 */

export const JOB_QUEUE_REASON_LABELS = [
  'چندکاندیدایی',
  'اختلاف نفرات',
  'رده‌ی سرپرست-رئیس',
  'هدف اشغال‌شده',
  'امتیاز پایین / بررسی کارشناس',
] as const;

export type JobQueueReasonLabel = (typeof JOB_QUEUE_REASON_LABELS)[number];

export function classifyJobQueueReasonTags(
  matchReason: string | null | undefined,
  profileJobTitle: string | null | undefined,
  candidateJobTitle?: string | null | undefined
): JobQueueReasonLabel[] {
  const m = String(matchReason || '');
  const parts: JobQueueReasonLabel[] = [];

  const candCountMatch = m.match(/(\d+)\s*کاندیدا/);
  if (candCountMatch && Number(candCountMatch[1]) > 1) {
    parts.push('چندکاندیدایی');
  }

  if (m.includes('اختلاف تعداد') || m.includes('اختلاف نفرات')) {
    parts.push('اختلاف نفرات');
  }

  const headerPart = m.split('—')[0] || '';
  const titleHint = `${profileJobTitle || ''} ${candidateJobTitle || ''}`;
  if (
    /(?:^|[\s،؛:()\-])رده‌?ی?(?:$|[\s،؛:()\-])/.test(headerPart) ||
    /سرپرست|رئیس|رییس|ریئس|مدیر/.test(headerPart)
  ) {
    parts.push('رده‌ی سرپرست-رئیس');
  }

  if (
    m.includes('قبلاً') ||
    m.includes('تطبیق خورده') ||
    m.includes('تطبیق‌خورده') ||
    m.includes('اشغال')
  ) {
    parts.push('هدف اشغال‌شده');
  }

  if (parts.length === 0) {
    if (/سرپرست|رئیس|رییس|ریئس/.test(titleHint)) {
      parts.push('رده‌ی سرپرست-رئیس');
    } else {
      parts.push('امتیاز پایین / بررسی کارشناس');
    }
  }

  return parts;
}

export function formatJobQueueReasonLabel(
  matchReason: string | null | undefined,
  profileJobTitle: string | null | undefined,
  candidateJobTitle?: string | null | undefined
): string {
  return classifyJobQueueReasonTags(matchReason, profileJobTitle, candidateJobTitle).join('؛ ');
}
