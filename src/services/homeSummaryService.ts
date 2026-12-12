import { apiFetch } from './authService';
import type { HomeSummaryDto } from '../types';

export async function fetchHomeSummary(options?: {
  refresh?: boolean;
}): Promise<HomeSummaryDto> {
  const qs = options?.refresh ? '?refresh=1' : '';
  const response = await apiFetch(`/api/home-summary${qs}`);
  if (!response.ok) {
    let message = 'خطا در دریافت وضعیت ریسک‌های بهداشت حرفه‌ای';
    try {
      const errBody = await response.json();
      if (errBody?.error) message = String(errBody.error);
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await response.json()) as HomeSummaryDto;
}
