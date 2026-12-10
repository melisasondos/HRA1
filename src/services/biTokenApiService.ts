import { apiFetch } from './authService';
import type { BiApiTokenSummary } from '../types';

export class BiTokenApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'BiTokenApiError';
    this.status = status;
    this.code = code;
  }
}

async function requestAdminBiTokens<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await apiFetch(url, { ...options, headers });
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new BiTokenApiError(
      body.message || body.error || 'خطا در مدیریت توکن‌های Power BI',
      res.status,
      body.error
    );
  }
  return body as T;
}

export async function fetchBiTokensApi(): Promise<BiApiTokenSummary[]> {
  const res = await requestAdminBiTokens<{ success: boolean; tokens: BiApiTokenSummary[] }>(
    '/api/admin/bi-tokens'
  );
  return res.tokens || [];
}

export async function createBiTokenApi(
  name: string
): Promise<{ token: string; record: BiApiTokenSummary }> {
  const res = await requestAdminBiTokens<{
    success: boolean;
    token: string;
    record: BiApiTokenSummary;
  }>('/api/admin/bi-tokens', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  return { token: res.token, record: res.record };
}

export async function revokeBiTokenApi(id: string): Promise<BiApiTokenSummary> {
  const res = await requestAdminBiTokens<{ success: boolean; record: BiApiTokenSummary }>(
    `/api/admin/bi-tokens/${encodeURIComponent(id)}/revoke`,
    { method: 'POST' }
  );
  return res.record;
}
