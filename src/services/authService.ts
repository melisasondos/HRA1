import { AuthUser, RoleDefinition, UserAccount } from '../types';

const SESSION_KEY = 'petrohra_auth_session_v3';

let inMemoryAuthToken: string | null = null;

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function subscribeUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function clearInMemoryAuthToken(): void {
  inMemoryAuthToken = null;
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (inMemoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }

  const res = await fetch(input, { ...init, headers });

  const urlStr =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  if (res.status === 401 && !urlStr.includes('/api/auth/login')) {
    logoutUser();
    notifyUnauthorized();
  }

  return res;
}

export async function loginUser(username: string, password: string): Promise<AuthUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در ورود به سامانه');
  }

  if (typeof data.token === 'string' && data.token.length > 0) {
    inMemoryAuthToken = data.token;
  }

  const user: AuthUser = data.user;
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  return user;
}

export function getStoredSession(): AuthUser | null {
  if (!inMemoryAuthToken) {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    return null;
  }
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {}
  return null;
}

export function logoutUser(): void {
  inMemoryAuthToken = null;
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function changePasswordApi(userId: number, currentPassword: string, newPassword: string): Promise<void> {
  const res = await apiFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, currentPassword, newPassword })
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در تغییر کلمه عبور');
  }
}

// Roles API
export async function fetchRolesApi(): Promise<RoleDefinition[]> {
  const res = await apiFetch('/api/roles');
  if (!res.ok) throw new Error('خطا در بارگذاری نقش‌ها');
  return await res.json();
}

export async function createRoleApi(role: Partial<RoleDefinition>): Promise<RoleDefinition> {
  const res = await apiFetch('/api/roles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(role)
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در تعریف نقش');
  }
  return data.role;
}

export async function updateRoleApi(key: string, role: Partial<RoleDefinition>): Promise<RoleDefinition> {
  const res = await apiFetch(`/api/roles/${key}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(role)
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در ویرایش نقش');
  }
  return data.role;
}

export async function deleteRoleApi(key: string): Promise<void> {
  const res = await apiFetch(`/api/roles/${key}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در حذف نقش');
  }
}

// Users API
export async function fetchUsersApi(): Promise<UserAccount[]> {
  const res = await apiFetch('/api/users');
  if (!res.ok) throw new Error('خطا در بارگذاری کاربران');
  return await res.json();
}

export async function createUserApi(user: any): Promise<UserAccount> {
  const res = await apiFetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(user)
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در ایجاد کاربر');
  }
  return data.user;
}

export async function updateUserApi(id: number, updates: any): Promise<UserAccount> {
  const res = await apiFetch(`/api/users/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates)
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در بروزرسانی کاربر');
  }
  return data.user;
}

export async function deleteUserApi(id: number): Promise<void> {
  const res = await apiFetch(`/api/users/${id}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'خطا در حذف کاربر');
  }
}
