import type { NextFunction, Request, Response } from 'express';
import {
  getAccessLevelLabelFa,
  getModuleTitleFa,
  type AccessLevel,
  type ModuleKey,
} from '../auth/rbacCatalog.ts';
import {
  validateAndTouchSession,
  type AuthSessionContext,
} from './authService.ts';
import { verifyBiApiToken, type VerifiedBiTokenContext } from './biTokenService.ts';

export interface AuthenticatedRequest extends Request {
  authContext?: AuthSessionContext;
  rawSessionToken?: string;
  biTokenContext?: VerifiedBiTokenContext;
}

export function validateSessionSecretOnStartup(): void {
  // Opaque server-side sessions in PostgreSQL do not require SESSION_SECRET.
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

const PUBLIC_API_PATHS = new Set([
  'POST:/auth/login',
  'GET:/auth/setup-status',
  'POST:/auth/bootstrap-admin',
  'GET:/system/db-status',
]);

// Paths allowed even while user has must_change_password = true
const ALLOWED_WHEN_MUST_CHANGE_PASSWORD = new Set([
  'GET:/auth/me',
  'POST:/auth/logout',
  'POST:/auth/change-password',
  'GET:/auth/setup-status',
  'GET:/system/db-status',
]);

export async function requireGlobalApiAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const cleanPath = req.path.split('?')[0];
  const methodPathKey = `${req.method.toUpperCase()}:${cleanPath}`;

  if (PUBLIC_API_PATHS.has(methodPathKey)) {
    next();
    return;
  }

  // /api/bi/* uses isolated revocable static BI token auth
  if (cleanPath === '/bi' || cleanPath.startsWith('/bi/')) {
    next();
    return;
  }

  const rawToken = extractBearerToken(req);
  if (!rawToken) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'برای دسترسی به این بخش باید وارد سامانه شوید.',
    });
    return;
  }

  try {
    const ctx = await validateAndTouchSession(rawToken);
    if (!ctx) {
      res.status(401).json({
        error: 'SESSION_EXPIRED',
        message: 'نشست کاربری شما منقضی یا نامعتبر شده است؛ لطفاً دوباره وارد شوید.',
      });
      return;
    }

    req.authContext = ctx;
    req.rawSessionToken = rawToken;

    if (ctx.mustChangePassword && !ALLOWED_WHEN_MUST_CHANGE_PASSWORD.has(methodPathKey)) {
      res.status(403).json({
        error: 'MUST_CHANGE_PASSWORD',
        message: 'پیش از استفاده از سامانه، باید رمز عبور خود را تغییر دهید.',
      });
      return;
    }

    next();
  } catch (err) {
    console.error('[AuthMiddleware] Session validation error:', err);
    res.status(500).json({ error: 'AUTH_ERROR', message: 'خطا در بررسی نشست کاربری.' });
  }
}

export function requireModuleAccess(
  moduleKey: ModuleKey,
  minLevel: AccessLevel,
  customMessage?: string
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'برای دسترسی به این بخش باید وارد سامانه شوید.',
      });
      return;
    }

    if (ctx.isAdmin) {
      next();
      return;
    }

    const userLevel = Number(ctx.modulePermissions?.[moduleKey] ?? 0);
    if (userLevel < minLevel) {
      const moduleLabel = getModuleTitleFa(moduleKey);
      const levelLabel = getAccessLevelLabelFa(minLevel);
      res.status(403).json({
        error: 'FORBIDDEN_MODULE_ACCESS',
        module: moduleKey,
        requiredLevel: minLevel,
        actualLevel: userLevel,
        message:
          customMessage ||
          `نقش شما (${ctx.roleTitle}) دسترسی «${levelLabel}» در ماژول «${moduleLabel}» را ندارد.`,
      });
      return;
    }

    next();
  };
}

export function requireAnyModuleAccess(
  requirements: Array<{ module: ModuleKey; minLevel: AccessLevel }>,
  customMessage?: string
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'برای دسترسی به این بخش باید وارد سامانه شوید.',
      });
      return;
    }
    if (ctx.isAdmin) {
      next();
      return;
    }
    const allowed = requirements.some(
      (r) => Number(ctx.modulePermissions?.[r.module] ?? 0) >= r.minLevel
    );
    if (!allowed) {
      res.status(403).json({
        error: 'FORBIDDEN_MODULE_ACCESS',
        message: customMessage || `نقش شما (${ctx.roleTitle}) مجوز دسترسی به این عملیات را ندارد.`,
      });
      return;
    }
    next();
  };
}

export function requireAdminAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const ctx = req.authContext;
  if (!ctx) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'برای دسترسی به این بخش باید وارد سامانه شوید.',
    });
    return;
  }
  if (!ctx.isAdmin) {
    res.status(403).json({
      error: 'FORBIDDEN_ADMIN_ONLY',
      message: 'این عملیات صرفاً توسط مدیر ارشد سیستم مجاز است.',
    });
    return;
  }
  next();
}

export function requireGlobalComplexScope(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const ctx = req.authContext;
  if (!ctx) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'برای دسترسی به این بخش باید وارد سامانه شوید.',
    });
    return;
  }
  if (!ctx.allComplexes) {
    res.status(403).json({
      error: 'FORBIDDEN_COMPLEX_SCOPE',
      message: 'دسترسی به این بخش صرفاً برای کاربران با دامنهٔ سراسری (همهٔ مجتمع‌ها) مجاز است.',
    });
    return;
  }
  next();
}

export function requireAnalyticsAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  return requireModuleAccess('reports', 1, 'نقش شما مجوز مشاهده گزارش‌های مدیریتی را ندارد.')(
    req,
    res,
    next
  );
}

// Guard specifically for downloading static authenticated assets outside /api (e.g., book docx)
export async function requireAuthenticatedDownload(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const bearer = extractBearerToken(req);
  if (!bearer) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'برای دریافت این فایل باید وارد سامانه شوید.',
    });
    return;
  }
  const ctx = await validateAndTouchSession(bearer);
  if (!ctx) {
    res.status(401).json({
      error: 'SESSION_EXPIRED',
      message: 'نشست کاربری نامعتبر یا منقضی است.',
    });
    return;
  }
  req.authContext = ctx;
  req.rawSessionToken = bearer;
  next();
}

function extractBiHeaderToken(req: Request): string | null {
  const apiKeyHeader = req.headers['x-api-key'];
  if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim().length > 0) {
    return apiKeyHeader.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }
  return null;
}

export async function requireBiTokenAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = extractBiHeaderToken(req);
    if (!rawToken) {
      res.status(401).json({
        error: 'BI_TOKEN_REQUIRED',
        message: 'برای دسترسی به مسیرهای Power BI ارسال توکن معتبر در هدر X-API-Key یا Authorization: Bearer الزامی است.',
      });
      return;
    }

    const tokenCtx = await verifyBiApiToken(rawToken);
    if (!tokenCtx) {
      res.status(401).json({
        error: 'BI_TOKEN_INVALID',
        message: 'توکن Power BI نامعتبر یا باطل شده است.',
      });
      return;
    }

    req.biTokenContext = tokenCtx;
    next();
  } catch (err) {
    console.error('[AuthMiddleware] BI token verification error:', err);
    res.status(500).json({
      error: 'BI_AUTH_ERROR',
      message: 'خطا در بررسی اعتبار توکن Power BI.',
    });
  }
}
