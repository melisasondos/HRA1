import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { localDb } from '../db/localDb.ts';
import { verifyBiApiToken, type VerifiedBiTokenContext } from './biTokenService.ts';

const IN_MEMORY_SESSION_FALLBACK = crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

let loggedMissingSecretWarning = false;

export function validateSessionSecretOnStartup(): void {
  if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET?.trim()) {
    if (!loggedMissingSecretWarning) {
      loggedMissingSecretWarning = true;
      console.warn(
        '[Auth] SESSION_SECRET is not defined; using an ephemeral in-memory cryptographically random secret for this instance.'
      );
    }
  }
}

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  return envSecret && envSecret.length > 0 ? envSecret : IN_MEMORY_SESSION_FALLBACK;
}

export interface SessionTokenPayload {
  uid: number;
  uname: string;
  role: string;
  iat: number;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authContext?: {
    userId: number;
    username: string;
    fullName: string;
    roleKey: string;
    roleTitle: string;
    isAdmin: boolean;
    allowedTabs: string[];
  };
  biTokenContext?: VerifiedBiTokenContext;
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

export function signAuthSessionToken(user: {
  id: number;
  username: string;
  roleKey: string;
}): string {
  const now = Date.now();
  const payload: SessionTokenPayload = {
    uid: user.id,
    uname: user.username,
    role: user.roleKey,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest();
  return `${encodedPayload}.${toBase64Url(signature)}`;
}

export function verifyAuthSessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest();
  const providedSig = fromBase64Url(encodedSig);

  if (expectedSig.length !== providedSig.length) return null;
  if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

  try {
    const parsed = JSON.parse(fromBase64Url(encodedPayload).toString('utf-8')) as SessionTokenPayload;
    if (
      typeof parsed.uid !== 'number' ||
      typeof parsed.uname !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function resolveAuthenticatedUser(req: AuthenticatedRequest, res: Response) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'AUTH_REQUIRED',
      message: 'برای دسترسی به این بخش، احراز هویت معتبر الزامی است.',
    });
    return null;
  }

  const payload = verifyAuthSessionToken(token);
  if (!payload) {
    res.status(401).json({
      error: 'INVALID_OR_EXPIRED_SESSION',
      message: 'نشست کاربری شما منقضی یا نامعتبر است. لطفاً مجدداً وارد شوید.',
    });
    return null;
  }

  const db = localDb.getDb();
  const user = db.users.find((u) => u.id === payload.uid && u.username === payload.uname);
  if (!user || !user.isActive) {
    res.status(401).json({
      error: 'USER_INACTIVE',
      message: 'حساب کاربری غیرفعال یا یافت نشد.',
    });
    return null;
  }

  const role = db.roles.find((r) => r.key === user.roleKey);
  const isAdmin = user.roleKey === 'admin';
  const allowedTabs = role?.allowedTabs || [];

  req.authContext = {
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    roleKey: user.roleKey,
    roleTitle: role?.title || user.roleKey,
    isAdmin,
    allowedTabs,
  };

  return req.authContext;
}

/**
 * Global authentication middleware for `/api/*`:
 * Only `POST /api/auth/login` and `GET /api/system/db-status` are public.
 * `/api/bi/*` bypasses session-token checks so static BI token auth remains isolated.
 * All other `/api/*` routes require a valid Bearer session token verified via `verifyAuthSessionToken`.
 */
export function requireGlobalApiAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const normalizedPath = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;

  if (
    (req.method === 'POST' && normalizedPath === '/auth/login') ||
    (req.method === 'GET' && normalizedPath === '/system/db-status')
  ) {
    next();
    return;
  }

  if (normalizedPath === '/bi' || normalizedPath.startsWith('/bi/')) {
    next();
    return;
  }

  const ctx = resolveAuthenticatedUser(req, res);
  if (!ctx) return;

  next();
}

/**
 * Middleware enforcing role `allowedTabs` permissions on protected write routes.
 */
export function requireTabAccess(
  allowedTabIds: string | ReadonlyArray<string>,
  forbiddenMessage = 'نقش کاربری شما مجوز انجام این عملیات را ندارد.'
) {
  const required = Array.isArray(allowedTabIds) ? allowedTabIds : [allowedTabIds];
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const ctx = req.authContext ?? resolveAuthenticatedUser(req, res);
    if (!ctx) return;

    if (ctx.isAdmin) {
      next();
      return;
    }

    const hasAccess = required.some((tabId) => ctx.allowedTabs.includes(tabId));
    if (!hasAccess) {
      res.status(403).json({
        error: 'FORBIDDEN_ROLE_TAB',
        requiredTabs: required,
        message: forbiddenMessage,
      });
      return;
    }

    next();
  };
}

/**
 * Middleware protecting `/api/analytics/*`:
 * 1. Verifies HMAC-signed Bearer token issued on login.
 * 2. Verifies active user & up-to-date RBAC role permissions in localDb.
 * 3. Allows only admins or roles with `'analytics'` in `allowedTabs`.
 */
export function requireAnalyticsAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const ctx = req.authContext ?? resolveAuthenticatedUser(req, res);
  if (!ctx) return;

  const hasAnalyticsPermission = ctx.isAdmin || ctx.allowedTabs.includes('analytics');
  if (!hasAnalyticsPermission) {
    res.status(403).json({
      error: 'FORBIDDEN_ANALYTICS',
      message: 'نقش سازمانی شما مجوز دسترسی به ماژول گزارش‌های مدیریتی را ندارد.',
    });
    return;
  }

  next();
}

/**
 * Middleware protecting admin-only endpoints (`/api/users`, `/api/roles`, `/api/admin/*`).
 */
export function requireAdminAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const ctx = req.authContext ?? resolveAuthenticatedUser(req, res);
  if (!ctx) return;

  if (!ctx.isAdmin) {
    res.status(403).json({
      error: 'FORBIDDEN_ADMIN_ONLY',
      message: 'دسترسی به این بخش فقط برای مدیر ارشد سیستم (Admin) مجاز است.',
    });
    return;
  }

  next();
}

/**
 * Extracts static BI token from request headers (`X-BI-Token`, `X-API-Key`, or `Authorization: Bearer`).
 */
export function extractStaticBiTokenFromHeaders(req: Request): string | null {
  const biHeader = req.headers['x-bi-token'];
  if (typeof biHeader === 'string' && biHeader.trim()) {
    return biHeader.trim();
  }
  const apiKeyHeader = req.headers['x-api-key'];
  if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) {
    return apiKeyHeader.trim();
  }
  const bearer = extractBearerToken(req);
  if (bearer) {
    return bearer;
  }
  return null;
}

/**
 * Middleware protecting read-only `/api/bi/*` endpoints using revocable static BI header tokens.
 */
export async function requireBiTokenAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = extractStaticBiTokenFromHeaders(req);
    if (!rawToken) {
      res.status(401).json({
        error: 'MISSING_BI_TOKEN',
        message: 'هدر احراز هویت (X-BI-Token یا Authorization: Bearer) ارسال نشده است.',
      });
      return;
    }

    const verified = await verifyBiApiToken(rawToken);
    if (!verified) {
      res.status(401).json({
        error: 'INVALID_OR_REVOKED_BI_TOKEN',
        message: 'توکن Power BI نامعتبر یا باطل شده است.',
      });
      return;
    }

    req.biTokenContext = verified;
    next();
  } catch (err) {
    console.error('[BI Auth Middleware Error]:', err);
    res.status(500).json({
      error: 'BI_AUTH_ERROR',
      message: 'خطا در بررسی اعتبار توکن Power BI.',
    });
  }
}
