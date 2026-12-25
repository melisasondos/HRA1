import type {
  AuditLogRecord,
  AuthUser,
  RoleDefinition,
  SetupStatusResponse,
  UserAccount,
} from '../types';

const SESSION_TOKEN_KEY = 'petrohra_session_token_v1';
const SESSION_USER_KEY = 'petrohra_session_user_v1';

let inMemoryAuthToken: string | null = null;

// Restore opaque session token from sessionStorage only (never localStorage)
function readSessionTokenFromStorage(): string | null {
  if (inMemoryAuthToken) return inMemoryAuthToken;
  try {
    const stored = sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (stored && stored.trim().length > 0) {
      inMemoryAuthToken = stored.trim();
      return inMemoryAuthToken;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writeSessionState(token: string, user: AuthUser): void {
  inMemoryAuthToken = token;
  try {
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage errors
  }
  // Remove any legacy localStorage auth keys
  try {
    localStorage.removeItem('petrohra_auth_session_v3');
  } catch {
    // Ignore
  }
}

function clearSessionState(): void {
  inMemoryAuthToken = null;
  try {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(SESSION_USER_KEY);
  } catch {
    // Ignore
  }
  try {
    localStorage.removeItem('petrohra_auth_session_v3');
  } catch {
    // Ignore
  }
}

type UnauthorizedListener = (reason?: string) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function subscribeUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(reason?: string): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener(reason);
    } catch {
      // Ignore listener errors
    }
  }
}

export function getInMemoryAuthToken(): string | null {
  return readSessionTokenFromStorage();
}

export function clearInMemoryAuthToken(): void {
  clearSessionState();
}

export class ClientAuthError extends Error {
  status: number;
  code?: string;
  remainingMinutes?: number;
  lockedUntil?: string;
  retryAfterSec?: number;

  constructor(
    message: string,
    status: number,
    extra?: { code?: string; remainingMinutes?: number; lockedUntil?: string; retryAfterSec?: number }
  ) {
    super(message);
    this.name = 'ClientAuthError';
    this.status = status;
    this.code = extra?.code;
    this.remainingMinutes = extra?.remainingMinutes;
    this.lockedUntil = extra?.lockedUntil;
    this.retryAfterSec = extra?.retryAfterSec;
  }
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = readSessionTokenFromStorage();
  const headers = new Headers(init.headers);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(input, { ...init, headers });

  const urlStr =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  const isAuthEntryRoute =
    urlStr.includes('/api/auth/login') ||
    urlStr.includes('/api/auth/bootstrap-admin') ||
    urlStr.includes('/api/auth/setup-status') ||
    urlStr.includes('/api/auth/logout');

  if (res.status === 401 && !isAuthEntryRoute) {
    clearSessionState();
    notifyUnauthorized('expired');
  }

  return res;
}

export async function fetchSetupStatus(): Promise<SetupStatusResponse> {
  const res = await fetch('/api/auth/setup-status', { cache: 'no-store' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'خطا در بررسی وضعیت راه‌اندازی سامانه');
  }
  return data as SetupStatusResponse;
}

export async function bootstrapAdminApi(payload: {
  username: string;
  password: string;
  fullName: string;
  email?: string;
  department?: string;
}): Promise<AuthUser> {
  const res = await fetch('/api/auth/bootstrap-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new ClientAuthError(data.message || 'خطا در ایجاد حساب مدیر ارشد اولیه', res.status, {
      code: data.error || data.code,
    });
  }
  if (typeof data.token === 'string' && data.token.length > 0) {
    writeSessionState(data.token, data.user);
  }
  return data.user as AuthUser;
}

export async function loginUser(username: string, password: string): Promise<AuthUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new ClientAuthError(data.message || 'خطا در ورود به سامانه', res.status, {
      code: data.error || data.code,
      remainingMinutes: typeof data.remainingMinutes === 'number' ? data.remainingMinutes : undefined,
      lockedUntil: typeof data.lockedUntil === 'string' ? data.lockedUntil : undefined,
      retryAfterSec: typeof data.retryAfterSec === 'number' ? data.retryAfterSec : undefined,
    });
  }

  if (typeof data.token === 'string' && data.token.length > 0) {
    writeSessionState(data.token, data.user);
  }

  return data.user as AuthUser;
}

export async function fetchCurrentUserApi(): Promise<AuthUser | null> {
  const token = readSessionTokenFromStorage();
  if (!token) return null;
  const res = await apiFetch('/api/auth/me', { cache: 'no-store' });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data?.success || !data.user) return null;
  const user: AuthUser = {
    ...data.user,
    id: data.user.id ?? data.user.userId,
  };
  writeSessionState(token, user);
  return user;
}

export function getStoredSession(): AuthUser | null {
  const token = readSessionTokenFromStorage();
  if (!token) {
    clearSessionState();
    return null;
  }
  try {
    const raw = sessionStorage.getItem(SESSION_USER_KEY);
    if (raw) {
      return JSON.parse(raw) as AuthUser;
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

export async function logoutUser(): Promise<void> {
  const token = readSessionTokenFromStorage();
  clearSessionState();
  if (token) {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Ignore network error during logout cleanup
    }
  }
}

export async function changePasswordApi(
  _userId: number,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const res = await apiFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در تغییر کلمه عبور');
  }
  // Update local cached mustChangePassword flag immediately
  const cached = getStoredSession();
  const token = readSessionTokenFromStorage();
  if (cached && token) {
    writeSessionState(token, { ...cached, mustChangePassword: false });
  }
}

// Roles & 11x5 Matrix API (6 fixed roles)
export async function fetchRolesApi(): Promise<RoleDefinition[]> {
  const res = await apiFetch('/api/roles');
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || 'خطا در بارگذاری نقش‌ها');
  return data as RoleDefinition[];
}

export async function updateRoleMatrixApi(
  key: string,
  updates: { title?: string; description?: string; modulePermissions: Record<string, number> }
): Promise<RoleDefinition> {
  const res = await apiFetch(`/api/roles/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در ویرایش ماتریس دسترسی نقش');
  }
  return data.role as RoleDefinition;
}

// Users API (NO physical delete — activate / deactivate / reset-password only)
export async function fetchUsersApi(): Promise<UserAccount[]> {
  const res = await apiFetch('/api/users');
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || 'خطا در بارگذاری کاربران');
  return data as UserAccount[];
}

export async function createUserApi(user: {
  username: string;
  password: string;
  fullName: string;
  email?: string;
  phone?: string;
  department?: string;
  roleKey: string;
  allComplexes: boolean;
  complexIds: string[];
}): Promise<UserAccount> {
  const res = await apiFetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(user),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در ایجاد کاربر');
  }
  return data.user as UserAccount;
}

export async function updateUserApi(
  id: number,
  updates: {
    fullName?: string;
    email?: string;
    phone?: string;
    department?: string;
    roleKey?: string;
    allComplexes?: boolean;
    complexIds?: string[];
  }
): Promise<UserAccount> {
  const res = await apiFetch(`/api/users/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در بروزرسانی کاربر');
  }
  return data.user as UserAccount;
}

export async function activateUserApi(id: number): Promise<UserAccount> {
  const res = await apiFetch(`/api/users/${id}/activate`, { method: 'POST' });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در فعال‌سازی کاربر');
  }
  return data.user as UserAccount;
}

export async function deactivateUserApi(id: number): Promise<UserAccount> {
  const res = await apiFetch(`/api/users/${id}/deactivate`, { method: 'POST' });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در غیرفعال‌سازی کاربر');
  }
  return data.user as UserAccount;
}

export async function resetUserPasswordApi(id: number, newPassword: string): Promise<string> {
  const res = await apiFetch(`/api/users/${id}/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newPassword }),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در بازنشانی کلمه عبور');
  }
  return data.message || 'رمز عبور موقت ثبت شد.';
}

// System Settings (Idle Timeout)
export async function fetchSystemSettingsApi(): Promise<{ sessionIdleTimeoutMinutes: number }> {
  const res = await apiFetch('/api/system/settings');
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در دریافت تنظیمات نشست');
  }
  return data.settings as { sessionIdleTimeoutMinutes: number };
}

export async function updateSystemSettingsApi(sessionIdleTimeoutMinutes: number): Promise<number> {
  const res = await apiFetch('/api/system/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionIdleTimeoutMinutes }),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در ذخیره تنظیمات نشست');
  }
  return Number(data.settings?.sessionIdleTimeoutMinutes ?? sessionIdleTimeoutMinutes);
}

// Audit Logs API
export async function fetchAuditLogsApi(params: {
  actor?: string;
  role?: string;
  action?: string;
  entity?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; limit: number; offset: number; logs: AuditLogRecord[] }> {
  const qs = new URLSearchParams();
  if (params.actor) qs.set('actor', params.actor);
  if (params.role) qs.set('role', params.role);
  if (params.action) qs.set('action', params.action);
  if (params.entity) qs.set('entity', params.entity);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.search) qs.set('search', params.search);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.offset !== undefined) qs.set('offset', String(params.offset));

  const res = await apiFetch(`/api/audit-logs?${qs.toString()}`);
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در دریافت گزارش فعالیت کاربران');
  }
  return {
    total: Number(data.total ?? 0),
    limit: Number(data.limit ?? 50),
    offset: Number(data.offset ?? 0),
    logs: Array.isArray(data.logs) ? (data.logs as AuditLogRecord[]) : [],
  };
}

export interface ComplexScopingOption {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
}

// Fetch active, non-merged complexes for user scoping selector (user_management >= 4)
export async function fetchComplexesForScopingApi(): Promise<ComplexScopingOption[]> {
  const res = await apiFetch('/api/users/complex-options');
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('پاسخ نامعتبر از سرور هنگام دریافت فهرست مجتمع‌ها.');
  }
  const data = await res.json();
  if (!res.ok || data?.success === false) {
    throw new Error(data?.message || 'خطا در دریافت فهرست مجتمع‌های فعال.');
  }
  const list = Array.isArray(data?.complexes) ? data.complexes : null;
  if (!list) {
    throw new Error('ساختار پاسخ فهرست مجتمع‌ها نامعتبر است.');
  }
  return list
    .filter((c: any) => c && c.id && c.name)
    .map((c: any, idx: number) => ({
      id: String(c.id),
      code: String(c.code || c.id),
      name: String(c.name),
      sortOrder: typeof c.sortOrder === 'number' ? c.sortOrder : idx + 1,
    }));
}
