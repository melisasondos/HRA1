import express, { Request, Response } from 'express';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { 
  localDb, 
  ALL_SECTIONS, 
  ALL_TAB_IDS 
} from './src/db/localDb.ts';
import { closeDbConnections, getDatabaseDriverInfo, APP_ROOT_DIR } from './src/db/index.ts';
import { 
  runOfflineAiCorrectiveActionInference, 
  getOfflineModelStatus 
} from './src/services/offlineAiHraEngine.ts';
import {
  getBookCorpusStats,
  getRagSearchSettings,
  getRagTelemetrySummary,
  submitRagQueryFeedback,
  updateRagSearchSettings,
} from './src/services/bookIngestor.ts';
import {
  checkRagUserRateLimit,
  clearRagResponseCache,
} from './src/services/bookRagService.ts';
import {
  executeServerRag,
  streamServerRag,
  setupLiveApiWebSocket,
} from './src/server/geminiService.ts';
import {
  requireAdminAccess,
  requireAnalyticsAccess,
  requireAnyModuleAccess,
  requireAuthenticatedDownload,
  requireBiTokenAccess,
  requireGlobalApiAuth,
  requireGlobalComplexScope,
  requireModuleAccess,
  type AuthenticatedRequest,
} from './src/server/authMiddleware.ts';
import {
  AuthHttpError,
  ForbiddenScopeError,
  assertRecordInComplexScope,
  authenticateWithLockout,
  bootstrapInitialAdmin,
  changeOwnPassword,
  createUserAccount,
  getSessionIdleTimeoutMinutes,
  getSetupStatus,
  listActiveComplexOptionsForUserScoping,
  listRolesWithMatrix,
  listUsersSafe,
  resetUserPasswordByAdmin,
  resolveEffectiveComplexScope,
  revokeSessionByToken,
  setUserActiveStatus,
  updateRoleMatrix,
  updateSessionIdleTimeoutMinutes,
  updateUserAccount,
} from './src/server/authService.ts';
import {
  AgentCatalogError,
  createAgentCatalogItem,
  findDuplicateCatalogAgent,
  getAgentCatalogById,
  listAgentCatalog,
  listLegacyCompatibleHarmfulAgents,
  setAgentCatalogActiveStatus,
  updateAgentCatalogItem,
} from './src/server/agentCatalogService.ts';
import {
  createOfficialOel,
  decideReviewQueueItem,
  evaluateExposure,
  getAgentOelBundle,
  getNearLimitThreshold,
  getOelEd6SummaryStats,
  listConflicts,
  listEd5VsEd6Comparison,
  listOfficialOel,
  listReviewQueue,
  listShiftRules,
  setNearLimitThreshold,
  updateOfficialOel,
  verifyOfficialOel,
} from './src/server/oelEd6Service.ts';
import {
  centralMutationAuditMiddleware,
  queryAuditLogs,
  recordAuditEvent,
} from './src/server/auditLogService.ts';
import {
  assertDevDefaultAdminSafeForEnvironment,
  ensureUserManagementSchema,
} from './src/server/userSchemaAndMigration.ts';
import { executeSql } from './src/db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from './src/db/postgresLocal.ts';
import {
  getAnalyticsDrilldown,
  getAnalyticsOverview,
  getAnalyticsTrend,
  sanitizeAnalyticsFilters,
} from './src/server/analyticsService.ts';
import {
  getHomeSummary,
  getOelSuspectRows,
  invalidateHomeSummaryCache,
} from './src/server/homeSummaryService.ts';
import {
  getOrgSummaryAssessmentRows,
  getOrgSummaryComplexReport,
  rollbackOrgSummaryAssessmentBatch,
  rollbackOrgSummaryComplexBatch,
  updateOrgSummaryAssessmentRow,
  updateOrgSummaryComplexRow,
} from './src/server/orgSummaryService.ts';
import {
  createBiApiToken,
  listBiApiTokens,
  revokeBiApiToken,
} from './src/server/biTokenService.ts';
import {
  buildJobHistoryBatchId,
  getJobHistorySummaries,
  queryJobChangeHistory,
  type JobChangeActorContext,
} from './src/server/jobChangeHistoryService.ts';
import {
  deleteExposureJobFromPostgres,
  syncSingleJobWithActivitiesToPostgres,
} from './src/db/relationalCohraSync.ts';
import {
  getRiskMapData,
  getRiskRowDetail,
  getTopPriorityRiskRows,
  listAgentGroupRiskRows,
  listAgentRiskGroups,
} from './src/server/correctiveActionsPhaseBService.ts';
import {
  createControlActionLibraryItem,
  getMcdmWeightsConfig,
  getOrGenerateAgentGroupSuggestions,
  getOrGenerateRiskRowSuggestions,
  importControlActionLibraryJson,
  listControlActionAgents,
  listControlActionLibrary,
  listControlLevelReductionDefaults,
  rankActionsForAgentGroup,
  rankActionsForRiskRow,
  toggleControlActionLibraryStatus,
  updateControlActionLibraryItem,
  updateControlLevelReductionDefaults,
  updateMcdmWeightsConfig,
} from './src/server/correctiveActionSuggestionsService.ts';
import type {
  FiveHazardCategory,
  McdmMethod,
  TopPriorityMethod,
} from './src/types.ts';
import {
  CorrectiveActionWorkflowError,
  createCorrectiveActionWorkflow,
  deleteCorrectiveActionWorkflow,
  getCorrectiveActionLinkedComplexIds,
  listAuditLogs,
  listControlRules,
  listCorrectiveActionsWithDetails,
  listRiskRowsForLinking,
  recordResidualRiskForAction,
  updateControlRule,
  updateCorrectiveActionWorkflow,
} from './src/server/correctiveActionsService.ts';
import {
  BiQueryValidationError,
  fetchBiDataset,
  resolveBiOutputFormat,
  serializeRowsToUtf8BomCsv,
  type BiDatasetKey,
} from './src/server/biService.ts';
import { clearDemoSeed, runDemoSeed } from './src/db/demoSeed.ts';
import { recalculateAllCohraRisksAndCollectDiagnostics } from './src/server/cohraRecalculateService.ts';
import { importOrgSummaryFromFile } from './src/server/orgSummaryImportService.ts';
import { generateAndSaveOelReference } from './src/server/oelReferenceService.ts';
import {
  applyOelPhase4ExpertDecisions,
  rollbackOelBatchById,
} from './src/server/oelPhase4BatchService.ts';
import {
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage0,
  runOrgDeduplicationStage1,
  runOrgDeduplicationStage1bQueueResolutions,
  runOrgDeduplicationStage2,
  runOrgDeduplicationStage2bHqQueueResolutions,
  runOrgDeduplicationStage3HqCleanupAndHeadcount,
  syncPostgresHierarchySnapshotToLocalJson,
} from './src/server/orgDeduplicationService.ts';
import {
  rollbackKimiaCaMtbeReconciliation,
  runKimiaCaMtbeReconciliation,
} from './src/server/kimiaCaMtbeReconciliation.ts';
import {
  generateDuplicateRiskMergeProposalCsv,
  getQueueAndJobSummarySnapshot,
  rollbackQueueExpertBatch,
  runQueueExpertApproveA,
  runQueueExpertRejectB,
} from './src/server/queueExpertDecisionService.ts';
import {
  rollbackRiskDedupBatch,
  runHardDeleteOrphanEmf19,
  runSoftSupersedeDuplicateRisks,
} from './src/server/riskDeduplicationService.ts';
import { restoreDatabaseFromBackupArchive } from './scripts/db-restore.ts';
import {
  HsePdfValidationError,
  commitHsePdfBatch,
  loadOrgAliasesFromDb,
  previewHsePdfBatch,
  previewSingleHsePdfJob,
  resolveHsePdfTargetContext,
  type IncomingPdfFileInput,
} from './src/server/hseFormPdfExtractor.ts';
import {
  bulkApproveJobReviewQueueByReason,
  listPendingJobReviewQueue,
} from './src/server/jobReviewQueueService.ts';
import { safeImportExposureRows } from './src/server/safeImportMatcher.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  // Hard fail immediately if DEV default admin flag is enabled in production
  assertDevDefaultAdminSafeForEnvironment();

  const app = express();
  const portArgIdx = process.argv.indexOf('--port');
  const cliPort = portArgIdx !== -1 && process.argv[portArgIdx + 1] ? parseInt(process.argv[portArgIdx + 1], 10) : NaN;
  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : NaN;
  const nginxPort = process.env.NGINX_PORT ? parseInt(process.env.NGINX_PORT, 10) : NaN;
  const defaultAppPort = process.env.DEFAULT_APP_PORT ? parseInt(process.env.DEFAULT_APP_PORT, 10) : 3000;
  const PORT = !Number.isNaN(cliPort)
    ? cliPort
    : (!Number.isNaN(envPort) && envPort !== nginxPort
        ? envPort
        : (!Number.isNaN(defaultAppPort) ? defaultAppPort : 3000));

  app.use('/api/exposure-management/pdf-import', express.json({ limit: '45mb' }));
  app.use(express.json({ limit: '10mb' }));

  // Database readiness state: port 3000 binds immediately so Cloud Run startup TCP probes
  // succeed without waiting for PGlite initialization & compressed seed restore.
  let dbReady = false;
  let dbInitError: Error | null = null;
  let dbInitPromise: Promise<void> = Promise.resolve();

  const waitForDbReady = async (_req: Request, res: Response, next: express.NextFunction): Promise<void> => {
    if (dbReady) {
      next();
      return;
    }
    if (dbInitError) {
      res.status(503).json({
        error: 'DB_UNAVAILABLE',
        message: 'خطا در راه‌اندازی پایگاه داده سامانه رخ داد.',
      });
      return;
    }
    try {
      await dbInitPromise;
      if (!dbReady) {
        res.status(503).json({
          error: 'DB_UNAVAILABLE',
          message: 'پایگاه داده سامانه هنوز آماده نیست.',
        });
        return;
      }
      next();
    } catch {
      res.status(503).json({
        error: 'DB_UNAVAILABLE',
        message: 'خطا در راه‌اندازی پایگاه داده سامانه رخ داد.',
      });
    }
  };

  // Ensure /api/* waits for DB + RBAC schema readiness (except immediate minimal db-status probe)
  app.use('/api', (req: Request, res: Response, next: express.NextFunction) => {
    if (req.path === '/system/db-status') {
      next();
      return;
    }
    void waitForDbReady(req, res, next);
  });

  // Global authentication gate for /api/*:
  // Only login, setup-status, bootstrap-admin, and minimal db-status are public;
  // /api/bi/* remains isolated with static BI header token auth.
  app.use('/api', requireGlobalApiAuth);
  app.use('/api', centralMutationAuditMiddleware);

  const initializeDatabase = async (): Promise<void> => {
    console.log('[Server Startup] Initializing local database on server hard drive...');
    await localDb.init();
    await initLocalPostgresDatabase();
    await waitForPendingPostgresSync();
    const userMgmtMigration = await ensureUserManagementSchema();
    dbReady = true;
    console.log('[Server Startup] Local database & RBAC schema ready.', {
      seededRoles: userMgmtMigration.seededRoles,
      seededPermissions: userMgmtMigration.seededPermissions,
      purgedLegacyJsonUsers: userMgmtMigration.purgedLegacyJsonUsers,
      bootstrappedDevAdmin: userMgmtMigration.bootstrappedDevAdmin,
    });
  };

  // Helper to send consistent HTTP status for Auth / Scope errors
  const handleScopedError = (res: Response, err: unknown, fallbackMessage: string) => {
    if (err instanceof AuthHttpError) {
      return res.status(err.statusCode).json({ success: false, error: err.code, message: err.message });
    }
    if (err instanceof ForbiddenScopeError) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN_COMPLEX_SCOPE', message: err.message });
    }
    const status = (err as { statusCode?: number })?.statusCode;
    if (status === 403 || status === 404 || status === 400) {
      const msg = err instanceof Error ? err.message : fallbackMessage;
      return res.status(status).json({ success: false, error: msg, message: msg });
    }
    const msg = err instanceof Error ? err.message : fallbackMessage;
    return res.status(500).json({ success: false, error: msg, message: msg });
  };

  // Lookup complexId of a risk_factor_result for strict complex-scope enforcement
  const getFactorResultComplexId = async (factorResultId: number): Promise<string | null> => {
    const rows = await executeSql<{ complex_id: string }>(
      `
      SELECT complex_id
      FROM vw_fact_risk
      WHERE factor_result_id = $1
      LIMIT 1;
      `,
      [factorResultId]
    );
    return rows[0]?.complex_id ?? null;
  };

  const getExposureUnitComplexId = (unitId: string): string | null => {
    const hierarchy = localDb.getExposureHierarchy();
    const u = hierarchy.units.find((item) => item.id === unitId);
    return u?.complexId ?? null;
  };

  const getExposureJobComplexId = (jobId: string): string | null => {
    const hierarchy = localDb.getExposureHierarchy();
    const j = hierarchy.jobs.find((item) => item.id === jobId);
    return j?.complexId ?? null;
  };

  const assertCorrectiveActionRecordInScope = async (
    authCtx: NonNullable<AuthenticatedRequest['authContext']>,
    actionId: string
  ): Promise<boolean> => {
    const info = await getCorrectiveActionLinkedComplexIds(actionId);
    if (!info.exists) return false;
    if (authCtx.allComplexes) return true;
    if (info.complexIds.length === 0) {
      throw new ForbiddenScopeError(
        'این اقدام اصلاحی به هیچ ریسکی پیوند نخورده و فقط برای کاربر با دامنهٔ سراسری مجاز است.'
      );
    }
    for (const cid of info.complexIds) {
      assertRecordInComplexScope(authCtx, cid);
    }
    return true;
  };

  const assertCorrectiveActionPayloadInScope = async (
    authCtx: NonNullable<AuthenticatedRequest['authContext']>,
    payload: Record<string, unknown>,
    options: { requireRiskLink: boolean }
  ): Promise<void> => {
    if (authCtx.allComplexes) return;

    const rawFactorIds: number[] = [];
    if (Array.isArray(payload.factorResultIds)) {
      for (const v of payload.factorResultIds) {
        const n = Number(v);
        if (Number.isInteger(n) && n > 0) rawFactorIds.push(n);
      }
    }
    if (payload.factorResultId !== undefined && payload.factorResultId !== null && payload.factorResultId !== '') {
      const n = Number(payload.factorResultId);
      if (Number.isInteger(n) && n > 0) rawFactorIds.push(n);
    }

    const selectAllAgent =
      payload.selectAllFilteredForAgent && typeof payload.selectAllFilteredForAgent === 'object'
        ? (payload.selectAllFilteredForAgent as { factorName?: string; filters?: Record<string, unknown> })
        : null;

    if (selectAllAgent?.factorName) {
      const filters = selectAllAgent.filters || {};
      const requestedComplex =
        typeof filters.complexId === 'string' && filters.complexId.trim()
          ? filters.complexId.trim()
          : null;
      const scope = resolveEffectiveComplexScope(authCtx, requestedComplex);
      selectAllAgent.filters = {
        ...filters,
        allowedComplexIds: scope.allowedComplexIds,
      };
    }

    const uniqueFactorIds = Array.from(new Set(rawFactorIds));
    if (options.requireRiskLink && uniqueFactorIds.length === 0 && !selectAllAgent?.factorName) {
      throw new ForbiddenScopeError(
        'برای کاربر محدودشده، اقدام اصلاحی باید به یک ردیف ریسک در مجتمع مجاز پیوند بخورد.'
      );
    }

    for (const fid of uniqueFactorIds) {
      const cid = await getFactorResultComplexId(fid);
      if (!cid) {
        throw new ForbiddenScopeError(
          `ردیف ریسک با شناسه ${fid} یافت نشد یا مجتمع آن نامشخص است.`
        );
      }
      assertRecordInComplexScope(authCtx, cid);
    }

    const rawJobIds: string[] = [];
    if (Array.isArray(payload.jobIds)) {
      for (const j of payload.jobIds) {
        if (typeof j === 'string' && j.trim()) rawJobIds.push(j.trim());
      }
    }
    if (typeof payload.jobId === 'string' && payload.jobId.trim()) {
      rawJobIds.push(payload.jobId.trim());
    }
    if (payload.scopeType === 'job' && typeof payload.scopeId === 'string' && payload.scopeId.trim()) {
      rawJobIds.push(payload.scopeId.trim());
    }
    for (const jid of Array.from(new Set(rawJobIds))) {
      const cid = getExposureJobComplexId(jid);
      if (!cid) {
        throw new ForbiddenScopeError(`شغل مرتبط (${jid}) در دامنهٔ مجاز شما یافت نشد.`);
      }
      assertRecordInComplexScope(authCtx, cid);
    }

    if (payload.scopeType === 'complex' && typeof payload.scopeId === 'string' && payload.scopeId.trim()) {
      assertRecordInComplexScope(authCtx, payload.scopeId.trim());
    }
    if (payload.scopeType === 'unit' && typeof payload.scopeId === 'string' && payload.scopeId.trim()) {
      const cid = getExposureUnitComplexId(payload.scopeId.trim());
      if (!cid) {
        throw new ForbiddenScopeError('واحد مرتبط در دامنهٔ مجاز شما یافت نشد.');
      }
      assertRecordInComplexScope(authCtx, cid);
    }
  };

  // =========================================================================
  // SYSTEM & DATABASE STATUS (Public Minimal Readiness Endpoint)
  // =========================================================================
  app.get('/api/system/db-status', (_req: Request, res: Response) => {
    res.status(dbReady ? 200 : 503).json({
      ready: dbReady,
      status: dbReady ? 'ready' : 'not_ready',
    });
  });

  // =========================================================================
  // ORGANIZATIONS & COMPANIES MANAGEMENT (Multi-Company HRA Support)
  // =========================================================================
  app.get('/api/organizations', requireModuleAccess('org_structure', 1), requireGlobalComplexScope, (_req: Request, res: Response) => {
    try {
      const orgs = localDb.getAllOrganizations();
      res.json(orgs);
    } catch {
      res.status(500).json({ error: 'خطا در دریافت لیست شرکت‌ها از پایگاه داده PostgreSQL سرور' });
    }
  });

  app.post(
    '/api/organizations',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ثبت یا ویرایش سازمان را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const { name } = req.body;
        if (!name || !name.trim()) {
          return res.status(400).json({ error: 'نام شرکت / مجتمع الزامی است.' });
        }
        const saved = localDb.upsertOrganization(req.body);
        res.json({ success: true, organization: saved });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'خطا در ذخیره‌سازی شرکت در PostgreSQL لوکال' });
      }
    }
  );

  app.post(
    '/api/organizations/:id/set-default',
    requireModuleAccess('org_structure', 4, 'نقش شما مجوز تغییر شرکت پیش‌فرض را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const updated = localDb.setDefaultOrganization(req.params.id);
        if (!updated) {
          return res.status(404).json({ error: 'شرکت مورد نظر یافت نشد.' });
        }
        invalidateHomeSummaryCache();
        res.json({ success: true, organization: updated });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'خطا در تغییر شرکت پیش‌فرض' });
      }
    }
  );

  app.delete(
    '/api/organizations/:id',
    requireModuleAccess('org_structure', 4, 'نقش شما مجوز حذف شرکت را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const success = localDb.deleteOrganization(req.params.id);
        if (!success) {
          return res.status(404).json({ error: 'شرکت مورد نظر یافت نشد.' });
        }
        res.json({ success: true, message: 'شرکت با موفقیت از پایگاه داده PostgreSQL حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف شرکت' });
      }
    }
  );

  app.get('/api/ai/offline-model-metadata', requireModuleAccess('risks', 1), (_req: Request, res: Response) => {
    const status = getOfflineModelStatus();
    res.json(status);
  });

  app.get('/api/system/sections', requireModuleAccess('user_management', 1), (_req: Request, res: Response) => {
    res.json(ALL_SECTIONS);
  });

  // =========================================================================
  // AUTHENTICATION, BOOTSTRAP & SERVER-SIDE SESSIONS (Offline PostgreSQL)
  // =========================================================================

  app.get('/api/auth/setup-status', async (_req: Request, res: Response) => {
    try {
      const status = await getSetupStatus();
      res.json(status);
    } catch (err: unknown) {
      handleScopedError(res, err, 'خطا در بررسی وضعیت راه‌اندازی سامانه');
    }
  });

  app.post('/api/auth/bootstrap-admin', async (req: Request, res: Response) => {
    try {
      const { username, password, fullName, email, department } = req.body || {};
      const result = await bootstrapInitialAdmin({
        username: String(username || ''),
        password: String(password || ''),
        fullName: String(fullName || ''),
        email: typeof email === 'string' ? email : undefined,
        department: typeof department === 'string' ? department : undefined,
      });
      res.status(201).json({
        success: true,
        message: 'حساب مدیر ارشد اولیه با موفقیت ایجاد شد.',
        user: result.user,
        token: result.token,
        expiresAt: result.expiresAt,
      });
    } catch (err: unknown) {
      handleScopedError(res, err, 'خطا در ایجاد حساب مدیر ارشد اولیه');
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { username, password } = req.body || {};
      const result = await authenticateWithLockout({
        username: String(username || ''),
        password: String(password || ''),
        clientKey: req.ip || 'unknown',
      });
      res.json({
        success: true,
        message: 'ورود موفقیت‌آمیز بود.',
        user: result.user,
        token: result.token,
        expiresAt: result.expiresAt,
        idleTimeoutMinutes: result.user.idleTimeoutMinutes,
      });
    } catch (err: unknown) {
      handleScopedError(res, err, 'خطا در ورود به سامانه');
    }
  });

  app.post('/api/auth/logout', async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (req.rawSessionToken) {
        await revokeSessionByToken(req.rawSessionToken, 'logout');
      }
      if (req.authContext) {
        await recordAuditEvent({
          entity: 'auth_session',
          entityId: String(req.authContext.userId),
          action: 'logout',
          actor: {
            userId: req.authContext.userId,
            username: req.authContext.username,
            roleKey: req.authContext.roleKey,
          },
          reason: 'خروج کاربر از سامانه',
        });
      }
      res.json({ success: true, message: 'خروج از سامانه با موفقیت انجام شد.' });
    } catch (err: unknown) {
      handleScopedError(res, err, 'خطا در خروج از سامانه');
    }
  });

  app.get('/api/auth/me', async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.authContext) {
        return res.status(401).json({ error: 'UNAUTHORIZED', message: 'نشست کاربری معتبر نیست.' });
      }
      const ctx = req.authContext;
      const idleTimeoutMinutes = await getSessionIdleTimeoutMinutes();
      res.json({
        success: true,
        user: {
          id: ctx.userId,
          userId: ctx.userId,
          username: ctx.username,
          fullName: ctx.fullName,
          email: ctx.email,
          phone: ctx.phone,
          department: ctx.department,
          roleKey: ctx.roleKey,
          roleTitle: ctx.roleTitle,
          allowedTabs: ctx.allowedTabs,
          permissions: [],
          modulePermissions: ctx.modulePermissions,
          allComplexes: ctx.allComplexes,
          complexIds: ctx.complexIds,
          mustChangePassword: ctx.mustChangePassword,
          isDevAccount: ctx.isDevAccount,
          devDefaultAdminActive: ctx.devDefaultAdminActive,
          idleTimeoutMinutes,
          isAdmin: ctx.isAdmin,
        },
        idleTimeoutMinutes,
      });
    } catch (err: unknown) {
      handleScopedError(res, err, 'خطا در دریافت اطلاعات کاربر');
    }
  });

  app.post('/api/auth/change-password', async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.authContext) {
        return res.status(401).json({ success: false, message: 'نشست کاربری معتبر نیست.' });
      }
      const { currentPassword, newPassword } = req.body || {};
      await changeOwnPassword({
        userId: req.authContext.userId,
        currentPassword: String(currentPassword || ''),
        newPassword: String(newPassword || ''),
        currentTokenHash: req.authContext.tokenHash,
      });
      res.json({
        success: true,
        message: 'کلمه عبور با موفقیت تغییر یافت و سایر نشست‌های فعال شما بسته شد.',
      });
    } catch (err: unknown) {
      handleScopedError(res, err, 'خطا در تغییر کلمه عبور');
    }
  });

  // =========================================================================
  // SYSTEM SETTINGS (Session Idle Timeout - Admin Only)
  // =========================================================================
  app.get(
    '/api/system/settings',
    requireModuleAccess('user_management', 4, 'مشاهده تنظیمات نشست فقط برای مدیر ارشد مجاز است.'),
    async (_req: Request, res: Response) => {
      try {
        const sessionIdleTimeoutMinutes = await getSessionIdleTimeoutMinutes();
        res.json({
          success: true,
          settings: { sessionIdleTimeoutMinutes },
        });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت تنظیمات سامانه');
      }
    }
  );

  app.put(
    '/api/system/settings',
    requireModuleAccess('user_management', 4, 'ویرایش تنظیمات نشست فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const minutes = Number(req.body?.sessionIdleTimeoutMinutes);
        const actor = req.authContext!;
        const updated = await updateSessionIdleTimeoutMinutes(minutes, {
          userId: actor.userId,
          username: actor.username,
          roleKey: actor.roleKey,
        });
        res.json({
          success: true,
          settings: { sessionIdleTimeoutMinutes: updated },
          message: 'مدت زمان انقضای نشست در اثر عدم فعالیت با موفقیت ذخیره شد.',
        });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در ذخیره تنظیمات سامانه');
      }
    }
  );

  // =========================================================================
  // AUDIT LOGS (audit_log module Level >= 1)
  // =========================================================================
  app.get(
    '/api/audit-logs',
    requireModuleAccess('audit_log', 1, 'نقش شما مجوز مشاهده گزارش فعالیت و حسابرسی را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const result = await queryAuditLogs({
          actorUsername: typeof req.query.actor === 'string' ? req.query.actor : undefined,
          actorRole: typeof req.query.role === 'string' ? req.query.role : undefined,
          action: typeof req.query.action === 'string' ? req.query.action : undefined,
          entity: typeof req.query.entity === 'string' ? req.query.entity : undefined,
          dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
          dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
          offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined,
        });
        res.json({ success: true, ...result });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت گزارش فعالیت کاربران');
      }
    }
  );

  // =========================================================================
  // ROLES & 11x5 PERMISSION MATRIX (Strictly 6 Fixed Roles)
  // =========================================================================
  app.get(
    '/api/roles',
    requireModuleAccess('user_management', 1, 'نقش شما مجوز مشاهده نقش‌ها و ماتریس دسترسی را ندارد.'),
    async (_req: Request, res: Response) => {
      try {
        const rolesList = await listRolesWithMatrix();
        res.json(rolesList);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت لیست نقش‌ها');
      }
    }
  );

  app.put(
    '/api/roles/:key',
    requireModuleAccess('user_management', 4, 'ویرایش ماتریس دسترسی فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const updated = await updateRoleMatrix(
          req.params.key,
          {
            title: typeof req.body?.title === 'string' ? req.body.title : undefined,
            description: typeof req.body?.description === 'string' ? req.body.description : undefined,
            modulePermissions: req.body?.modulePermissions || req.body?.permissions || {},
          },
          {
            userId: actor.userId,
            username: actor.username,
            roleKey: actor.roleKey,
          }
        );
        res.json({ success: true, role: updated });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در بروزرسانی ماتریس دسترسی نقش');
      }
    }
  );

  // =========================================================================
  // USERS MANAGEMENT ENDPOINTS (No physical DELETE — Deactivate only)
  // =========================================================================
  app.get(
    '/api/users/complex-options',
    requireModuleAccess(
      'user_management',
      4,
      'مشاهدهٔ فهرست مجتمع‌ها برای تعیین دامنهٔ کاربران فقط برای مدیر ارشد مجاز است.'
    ),
    async (_req: Request, res: Response) => {
      try {
        const complexes = await listActiveComplexOptionsForUserScoping();
        res.json({ success: true, complexes });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت فهرست مجتمع‌های فعال');
      }
    }
  );

  app.get(
    '/api/users',
    requireModuleAccess('user_management', 1, 'نقش شما مجوز مشاهده لیست کاربران را ندارد.'),
    async (_req: Request, res: Response) => {
      try {
        const usersList = await listUsersSafe();
        res.json(usersList);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت لیست کاربران');
      }
    }
  );

  app.post(
    '/api/users',
    requireModuleAccess('user_management', 4, 'ایجاد کاربر جدید فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const body = req.body || {};
        const created = await createUserAccount(
          {
            username: String(body.username || ''),
            password: String(body.password || ''),
            fullName: String(body.fullName || ''),
            email: typeof body.email === 'string' ? body.email : undefined,
            phone: typeof body.phone === 'string' ? body.phone : undefined,
            department: typeof body.department === 'string' ? body.department : undefined,
            roleKey: String(body.roleKey || ''),
            allComplexes: body.allComplexes !== undefined ? Boolean(body.allComplexes) : undefined,
            complexIds: Array.isArray(body.complexIds) ? body.complexIds.map(String) : undefined,
          },
          {
            userId: actor.userId,
            username: actor.username,
            roleKey: actor.roleKey,
          }
        );
        res.status(201).json({ success: true, user: created });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در ایجاد حساب کاربری');
      }
    }
  );

  app.put(
    '/api/users/:id',
    requireModuleAccess('user_management', 4, 'ویرایش کاربر فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const id = parseInt(req.params.id, 10);
        const body = req.body || {};
        const updated = await updateUserAccount(
          id,
          {
            fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
            email: typeof body.email === 'string' ? body.email : undefined,
            phone: typeof body.phone === 'string' ? body.phone : undefined,
            department: typeof body.department === 'string' ? body.department : undefined,
            roleKey: typeof body.roleKey === 'string' ? body.roleKey : undefined,
            allComplexes: body.allComplexes !== undefined ? Boolean(body.allComplexes) : undefined,
            complexIds: Array.isArray(body.complexIds) ? body.complexIds.map(String) : undefined,
          },
          {
            userId: actor.userId,
            username: actor.username,
            roleKey: actor.roleKey,
          }
        );
        res.json({ success: true, user: updated });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در ویرایش کاربر');
      }
    }
  );

  app.post(
    '/api/users/:id/activate',
    requireModuleAccess('user_management', 4, 'فعال‌سازی کاربر فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const id = parseInt(req.params.id, 10);
        const updated = await setUserActiveStatus(id, true, {
          userId: actor.userId,
          username: actor.username,
          roleKey: actor.roleKey,
        });
        res.json({ success: true, user: updated });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در فعال‌سازی کاربر');
      }
    }
  );

  app.post(
    '/api/users/:id/deactivate',
    requireModuleAccess('user_management', 4, 'غیرفعال‌سازی کاربر فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const id = parseInt(req.params.id, 10);
        const updated = await setUserActiveStatus(id, false, {
          userId: actor.userId,
          username: actor.username,
          roleKey: actor.roleKey,
        });
        res.json({ success: true, user: updated });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در غیرفعال‌سازی کاربر');
      }
    }
  );

  app.post(
    '/api/users/:id/reset-password',
    requireModuleAccess('user_management', 4, 'بازنشانی رمز عبور فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const id = parseInt(req.params.id, 10);
        const newPassword = String(req.body?.newPassword || '');
        await resetUserPasswordByAdmin(id, newPassword, {
          userId: actor.userId,
          username: actor.username,
          roleKey: actor.roleKey,
        });
        res.json({
          success: true,
          message: 'رمز عبور موقت ثبت شد، نشست‌های کاربر بسته شد و کاربر در ورود بعدی ملزم به تغییر رمز خواهد بود.',
        });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در بازنشانی رمز عبور');
      }
    }
  );

  // =========================================================================
  // CORRECTIVE ACTIONS API (PostgreSQL + JSON Backup + Phase A Workflow)
  // =========================================================================
  app.get(
    '/api/corrective-actions',
    requireModuleAccess('risks', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const scope = resolveEffectiveComplexScope(req.authContext!).allowedComplexIds;
        const actions = await listCorrectiveActionsWithDetails();
        if (scope === null) {
          res.json(actions);
          return;
        }
        const allowedSet = new Set(scope);
        const filtered = actions.filter((a) => {
          const links = Array.isArray(a.links) ? a.links : [];
          if (links.length === 0) return false;
          return links.some((lr) => lr.complexId && allowedSet.has(lr.complexId));
        });
        res.json(filtered);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت اقدامات اصلاحی از پایگاه داده');
      }
    }
  );

  app.get(
    '/api/corrective-actions/rules',
    requireModuleAccess('risks', 1),
    async (_req: Request, res: Response) => {
      try {
        const rules = await listControlRules();
        res.json({ success: true, rules });
      } catch (err: unknown) {
        console.error('Error listing control rules:', err);
        res.status(500).json({ error: 'خطا در دریافت قواعد کنترلی' });
      }
    }
  );

  app.put(
    '/api/corrective-actions/rules/:id',
    requireModuleAccess('risks', 4, 'نقش شما مجوز ویرایش قواعد کنترلی را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const ruleId = Number(req.params.id);
        if (!Number.isInteger(ruleId) || ruleId <= 0) {
          return res.status(400).json({ error: 'شناسه قاعده معتبر نیست.' });
        }
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const rule = await updateControlRule({
          id: ruleId,
          updates: req.body || {},
          actorRole,
        });
        res.json({ success: true, rule });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ success: false, message: err.message });
        }
        console.error('Error updating control rule:', err);
        res.status(400).json({ success: false, message: 'خطا در بروزرسانی قاعده' });
      }
    }
  );

  app.get(
    '/api/corrective-actions/risk-rows',
    requireModuleAccess('risks', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const scope = resolveEffectiveComplexScope(req.authContext!).allowedComplexIds;
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
        const data = await listRiskRowsForLinking({ search, limit });
        if (scope === null) {
          res.json({ success: true, ...data });
          return;
        }
        const allowedSet = new Set(scope);
        res.json({
          success: true,
          ...data,
          riskRows: data.riskRows.filter((r) => allowedSet.has(r.complexId)),
          units: data.units.filter((u) => allowedSet.has(u.complexId)),
          jobs: data.jobs.filter((j) => allowedSet.has(j.complexId)),
        });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت ردیف‌های ریسک');
      }
    }
  );

  app.get(
    '/api/corrective-actions/risk-map',
    requireModuleAccess('risks', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const scope = resolveEffectiveComplexScope(req.authContext!).allowedComplexIds;
        const data = await getRiskMapData(scope);
        res.json(data);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در محاسبه نقشه ریسک');
      }
    }
  );

  app.get(
    '/api/corrective-actions/top-priorities',
    requireModuleAccess('risks', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const scope = resolveEffectiveComplexScope(req.authContext!).allowedComplexIds;
        const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 10;
        const method: TopPriorityMethod = req.query.method === 'mcdm' ? 'mcdm' : 'simple';
        const data = await getTopPriorityRiskRows(limit, method, scope);
        res.json(data);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت ۱۰ اولویت اول ریسک');
      }
    }
  );

  const parseAgentGroupFilters = (req: AuthenticatedRequest) => {
    const rawLevel = typeof req.query.riskLevel === 'string' ? req.query.riskLevel : 'all';
    const riskLevel: 'all' | 'high' | 'moderate' =
      rawLevel === 'high' || rawLevel === 'moderate' ? rawLevel : 'all';
    const rawCat = typeof req.query.category === 'string' ? req.query.category : 'all';
    const category: 'all' | FiveHazardCategory =
      rawCat === 'physical' ||
      rawCat === 'chemical' ||
      rawCat === 'ergonomic' ||
      rawCat === 'biological' ||
      rawCat === 'psychosocial'
        ? rawCat
        : 'all';
    const requestedComplexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
    const allowedComplexIds = resolveEffectiveComplexScope(req.authContext!, requestedComplexId || null).allowedComplexIds;
    return {
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      riskLevel,
      category,
      complexId: requestedComplexId || undefined,
      unitId: typeof req.query.unitId === 'string' ? req.query.unitId : undefined,
      withoutActionOnly: req.query.withoutActionOnly === 'true',
      page: typeof req.query.page === 'string' ? Number(req.query.page) : 1,
      pageSize: typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : undefined,
      allowedComplexIds,
    };
  };

  app.get(
    '/api/corrective-actions/agent-groups',
    requireModuleAccess('risks', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const filters = parseAgentGroupFilters(req);
        const data = await listAgentRiskGroups(filters);
        res.json(data);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در گروه‌بندی ریسک‌ها بر اساس عامل');
      }
    }
  );

  app.get(
    '/api/corrective-actions/agent-groups/rows',
    requireModuleAccess('risks', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const factorName = typeof req.query.factorName === 'string' ? req.query.factorName.trim() : '';
        if (!factorName) {
          return res.status(400).json({ error: 'نام عامل (factorName) الزامی است.' });
        }
        const filters = parseAgentGroupFilters(req);
        const data = await listAgentGroupRiskRows({
          ...filters,
          factorName,
        });
        res.json(data);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت ردیف‌های عامل');
      }
    }
  );

  app.get(
    '/api/corrective-actions/risk-rows/:factorResultId',
    requireModuleAccess('risks', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const factorResultId = Number(req.params.factorResultId);
        if (!Number.isInteger(factorResultId) || factorResultId <= 0) {
          return res.status(400).json({ error: 'شناسه ردیف ریسک معتبر نیست.' });
        }
        const complexId = await getFactorResultComplexId(factorResultId);
        if (!complexId) {
          return res.status(404).json({ error: 'ردیف ریسک مورد نظر یافت نشد.' });
        }
        assertRecordInComplexScope(req.authContext!, complexId);
        const detail = await getRiskRowDetail(factorResultId);
        if (!detail) {
          return res.status(404).json({ error: 'ردیف ریسک مورد نظر یافت نشد.' });
        }
        res.json(detail);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت جزئیات ردیف ریسک');
      }
    }
  );

  // Phase C: Suggestions (Offline Library & FTS) & MCDM Ranking Endpoints
  const resolveActorAndRateKey = (req: Request) => {
    const authCtx = (req as AuthenticatedRequest).authContext;
    const actorRole = authCtx?.roleKey || 'system';
    const userRateKey = String(authCtx?.userId ?? authCtx?.username ?? req.ip ?? 'anon');
    return { actorRole, userRateKey };
  };

  app.get(
    '/api/corrective-actions/risk-rows/:factorResultId/suggestions',
    requireModuleAccess('risks', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const factorResultId = Number(req.params.factorResultId);
        if (!Number.isInteger(factorResultId) || factorResultId <= 0) {
          return res.status(400).json({ error: 'شناسه ردیف ریسک معتبر نیست.' });
        }
        const complexId = await getFactorResultComplexId(factorResultId);
        if (!complexId) {
          return res.status(404).json({ error: 'ردیف ریسک مورد نظر یافت نشد.' });
        }
        assertRecordInComplexScope(req.authContext!, complexId);
        const { actorRole, userRateKey } = resolveActorAndRateKey(req);
        const result = await getOrGenerateRiskRowSuggestions({
          factorResultId,
          regenerate: false,
          actorRole,
          userRateKey,
        });
        if (!result) {
          return res.status(404).json({ error: 'ردیف ریسک مورد نظر یافت نشد.' });
        }
        res.json(result);
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        handleScopedError(res, err, 'خطا در دریافت پیشنهادهای اقدام اصلاحی');
      }
    }
  );

  app.post(
    '/api/corrective-actions/risk-rows/:factorResultId/suggestions/generate',
    requireModuleAccess('risks', 2, 'نقش شما مجوز تولید پیشنهاد اقدام اصلاحی را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const factorResultId = Number(req.params.factorResultId);
        if (!Number.isInteger(factorResultId) || factorResultId <= 0) {
          return res.status(400).json({ error: 'شناسه ردیف ریسک معتبر نیست.' });
        }
        const complexId = await getFactorResultComplexId(factorResultId);
        if (!complexId) {
          return res.status(404).json({ error: 'ردیف ریسک مورد نظر یافت نشد.' });
        }
        assertRecordInComplexScope(req.authContext!, complexId);
        const { actorRole, userRateKey } = resolveActorAndRateKey(req);
        const result = await getOrGenerateRiskRowSuggestions({
          factorResultId,
          regenerate: true,
          actorRole,
          userRateKey,
        });
        if (!result) {
          return res.status(404).json({ error: 'ردیف ریسک مورد نظر یافت نشد.' });
        }
        res.json(result);
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        handleScopedError(res, err, 'خطا در تولید مجدد پیشنهادهای اقدام اصلاحی');
      }
    }
  );

  app.post(
    '/api/corrective-actions/risk-rows/:factorResultId/rank',
    requireModuleAccess('risks', 1, 'نقش شما مجوز رتبه‌بندی اقدامات را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const factorResultId = Number(req.params.factorResultId);
        if (!Number.isInteger(factorResultId) || factorResultId <= 0) {
          return res.status(400).json({ error: 'شناسه ردیف ریسک معتبر نیست.' });
        }
        const complexId = await getFactorResultComplexId(factorResultId);
        if (!complexId) {
          return res.status(404).json({ error: 'ردیف ریسک مورد نظر یافت نشد.' });
        }
        assertRecordInComplexScope(req.authContext!, complexId);
        const { actorRole, userRateKey } = resolveActorAndRateKey(req);
        const method: McdmMethod = req.body?.method === 'topsis' ? 'topsis' : 'wsm';
        const weightsOverride =
          req.body?.weights && typeof req.body.weights === 'object' ? req.body.weights : null;
        const result = await rankActionsForRiskRow({
          factorResultId,
          method,
          weightsOverride,
          actorRole,
          userRateKey,
        });
        if (!result) {
          return res.status(404).json({ error: 'ردیف ریسک مورد نظر یافت نشد.' });
        }
        res.json(result);
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        handleScopedError(res, err, 'خطا در رتبه‌بندی چندمعیاره اقدامات');
      }
    }
  );

  app.post(
    '/api/corrective-actions/agent-groups/suggestions',
    requireModuleAccess('risks', 2, 'نقش شما مجوز تولید پیشنهادهای گروه عامل را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const factorName = typeof req.body?.factorName === 'string' ? req.body.factorName.trim() : '';
        if (!factorName) {
          return res.status(400).json({ error: 'نام عامل (factorName) الزامی است.' });
        }
        const rawFilters =
          req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};
        const allowedComplexIds = resolveEffectiveComplexScope(
          req.authContext!,
          typeof rawFilters.complexId === 'string' ? rawFilters.complexId : null
        ).allowedComplexIds;
        const { actorRole, userRateKey } = resolveActorAndRateKey(req);
        const result = await getOrGenerateAgentGroupSuggestions({
          factorName,
          category: typeof req.body?.category === 'string' ? req.body.category : undefined,
          filters: { ...rawFilters, allowedComplexIds },
          regenerate: Boolean(req.body?.regenerate),
          actorRole,
          userRateKey,
        });
        if (!result) {
          return res.status(404).json({ error: 'ردیف ریسکی برای این گروه عامل یافت نشد.' });
        }
        res.json(result);
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        handleScopedError(res, err, 'خطا در تولید پیشنهادهای گروه عامل');
      }
    }
  );

  app.post(
    '/api/corrective-actions/agent-groups/rank',
    requireModuleAccess('risks', 1, 'نقش شما مجوز رتبه‌بندی گروه عامل را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const factorName = typeof req.body?.factorName === 'string' ? req.body.factorName.trim() : '';
        if (!factorName) {
          return res.status(400).json({ error: 'نام عامل (factorName) الزامی است.' });
        }
        const rawFilters =
          req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};
        const allowedComplexIds = resolveEffectiveComplexScope(
          req.authContext!,
          typeof rawFilters.complexId === 'string' ? rawFilters.complexId : null
        ).allowedComplexIds;
        const { actorRole, userRateKey } = resolveActorAndRateKey(req);
        const method: McdmMethod = req.body?.method === 'topsis' ? 'topsis' : 'wsm';
        const weightsOverride =
          req.body?.weights && typeof req.body.weights === 'object' ? req.body.weights : null;
        const result = await rankActionsForAgentGroup({
          factorName,
          category: typeof req.body?.category === 'string' ? req.body.category : undefined,
          filters: { ...rawFilters, allowedComplexIds },
          method,
          weightsOverride,
          actorRole,
          userRateKey,
        });
        if (!result) {
          return res.status(404).json({ error: 'ردیف ریسکی برای این گروه عامل یافت نشد.' });
        }
        res.json(result);
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        handleScopedError(res, err, 'خطا در رتبه‌بندی چندمعیاره گروه عامل');
      }
    }
  );

  app.get(
    '/api/corrective-actions/mcdm/weights',
    requireModuleAccess('risks', 1),
    async (_req: Request, res: Response) => {
      try {
        const config = await getMcdmWeightsConfig();
        res.json(config);
      } catch (err: unknown) {
        console.error('Error loading MCDM weights:', err);
        res.status(500).json({ error: 'خطا در دریافت وزن معیارهای رتبه‌بندی' });
      }
    }
  );

  app.put(
    '/api/corrective-actions/mcdm/weights',
    requireModuleAccess('risks', 4, 'نقش شما مجوز ویرایش وزن معیارهای MCDM را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const weights = req.body?.weights && typeof req.body.weights === 'object' ? req.body.weights : req.body;
        const updated = await updateMcdmWeightsConfig({
          weights: weights || {},
          actorRole,
        });
        res.json({ success: true, config: updated });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error('Error updating MCDM weights:', err);
        res.status(500).json({ error: 'خطا در ذخیره وزن معیارهای MCDM' });
      }
    }
  );

  // Offline Curated Control Action Library & Reduction Defaults APIs
  app.get(
    '/api/corrective-actions/library/agents',
    requireModuleAccess('risks', 1),
    async (_req: Request, res: Response) => {
      try {
        const agents = await listControlActionAgents();
        res.json({ success: true, agents });
      } catch (err: unknown) {
        console.error('Error listing control action agents:', err);
        res.status(500).json({ error: 'خطا در دریافت فهرست عوامل کتابخانه اقدامات' });
      }
    }
  );

  app.get(
    '/api/corrective-actions/library',
    requireModuleAccess('risks', 1),
    async (req: Request, res: Response) => {
      try {
        const items = await listControlActionLibrary({
          category: typeof req.query.category === 'string' ? req.query.category : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
        });
        res.json({ success: true, items });
      } catch (err: unknown) {
        console.error('Error listing control action library:', err);
        res.status(500).json({ error: 'خطا در دریافت کتابخانه اقدامات اصلاحی' });
      }
    }
  );

  app.post(
    '/api/corrective-actions/library',
    requireModuleAccess('risks', 3, 'نقش شما مجوز افزودن اقدام به کتابخانه را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const item = await createControlActionLibraryItem({
          input: req.body || {},
          actorRole,
        });
        res.status(201).json({ success: true, item });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error('Error creating library item:', err);
        res.status(500).json({ error: 'خطا در افزودن ردیف به کتابخانه اقدامات' });
      }
    }
  );

  app.post(
    '/api/corrective-actions/library/import',
    requireModuleAccess('bulk_import', 2, 'نقش شما مجوز ورود گروهی کتابخانه را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const body = req.body;
        const report = await importControlActionLibraryJson({
          payload: body,
          actorRole,
        });
        res.json({ success: true, ...report });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error('Error importing library JSON:', err);
        res.status(500).json({ error: 'خطا در ورود گروهی JSON به کتابخانه اقدامات' });
      }
    }
  );

  app.put(
    '/api/corrective-actions/library/:id',
    requireModuleAccess('risks', 3, 'نقش شما مجوز ویرایش کتابخانه اقدامات را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'شناسه ردیف کتابخانه معتبر نیست.' });
        }
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const item = await updateControlActionLibraryItem({
          id,
          updates: req.body || {},
          actorRole,
        });
        res.json({ success: true, item });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error('Error updating library item:', err);
        res.status(500).json({ error: 'خطا در ویرایش ردیف کتابخانه اقدامات' });
      }
    }
  );

  app.patch(
    '/api/corrective-actions/library/:id/status',
    requireModuleAccess('risks', 3, 'نقش شما مجوز تغییر وضعیت ردیف کتابخانه را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'شناسه ردیف کتابخانه معتبر نیست.' });
        }
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const rawStatus = String(req.body?.status || '').trim().toLowerCase();
        const status: 'active' | 'draft' | 'inactive' =
          rawStatus === 'inactive' ? 'inactive' : rawStatus === 'draft' ? 'draft' : 'active';
        const item = await toggleControlActionLibraryStatus({
          id,
          status,
          actorRole,
        });
        res.json({ success: true, item });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error('Error toggling library item status:', err);
        res.status(500).json({ error: 'خطا در تغییر وضعیت ردیف کتابخانه' });
      }
    }
  );

  app.get(
    '/api/corrective-actions/control-level-defaults',
    requireModuleAccess('risks', 1),
    async (_req: Request, res: Response) => {
      try {
        const items = await listControlLevelReductionDefaults();
        res.json({ success: true, items });
      } catch (err: unknown) {
        console.error('Error listing control level reduction defaults:', err);
        res.status(500).json({ error: 'خطا در دریافت جدول کاهش ریسک پیش‌فرض سطوح کنترل' });
      }
    }
  );

  app.put(
    '/api/corrective-actions/control-level-defaults',
    requireModuleAccess('risks', 4, 'نقش شما مجوز ویرایش جدول کاهش ریسک پیش‌فرض را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const rawItems = Array.isArray(req.body) ? req.body : req.body?.items;
        const items = await updateControlLevelReductionDefaults({
          items: rawItems,
          actorRole,
        });
        res.json({ success: true, items });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error('Error updating control level reduction defaults:', err);
        res.status(500).json({ error: 'خطا در بروزرسانی جدول کاهش ریسک پیش‌فرض' });
      }
    }
  );

  app.get(
    '/api/corrective-actions/audit-logs',
    requireModuleAccess('audit_log', 1, 'نقش شما مجوز مشاهده لاگ حسابرسی را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const entity = typeof req.query.entity === 'string' ? req.query.entity : undefined;
        const entityId = typeof req.query.entityId === 'string' ? req.query.entityId : undefined;
        const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
        const logs = await listAuditLogs({ entity, entityId, limit });
        res.json({ success: true, logs });
      } catch (err: unknown) {
        console.error('Error listing audit logs:', err);
        res.status(500).json({ error: 'خطا در دریافت لاگ حسابرسی' });
      }
    }
  );

  app.post(
    '/api/corrective-actions',
    requireModuleAccess('risks', 2, 'نقش شما مجوز ثبت اقدام اصلاحی جدید را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const payload = (req.body && typeof req.body === 'object') ? (req.body as Record<string, unknown>) : {};
        await assertCorrectiveActionPayloadInScope(actor, payload, { requireRiskLink: true });
        const actorRole = actor.roleKey || 'system';
        const created = await createCorrectiveActionWorkflow({
          payload,
          actorRole,
        });
        invalidateHomeSummaryCache();
        res.status(201).json({ success: true, action: created });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({
            success: false,
            message: err.message,
            blocked: err.blocked,
            violations: err.violations,
          });
        }
        if (err instanceof ForbiddenScopeError) {
          return handleScopedError(res, err, 'دسترسی خارج از دامنه مجتمع');
        }
        res.status(400).json({
          success: false,
          message: err instanceof Error ? err.message : 'خطا در ثبت اقدام اصلاحی',
        });
      }
    }
  );

  app.put(
    '/api/corrective-actions/:id',
    requireModuleAccess('risks', 2, 'نقش شما مجوز ویرایش اقدامات اصلاحی را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { id } = req.params;
        const actor = req.authContext!;
        const payload = (req.body && typeof req.body === 'object') ? (req.body as Record<string, unknown>) : {};
        const exists = await assertCorrectiveActionRecordInScope(actor, id);
        if (!exists) {
          return res.status(404).json({ success: false, message: 'اقدام اصلاحی مورد نظر یافت نشد.' });
        }
        const touchesLinks =
          payload.factorResultId !== undefined ||
          payload.factorResultIds !== undefined ||
          payload.jobId !== undefined ||
          payload.jobIds !== undefined ||
          payload.scopeType !== undefined ||
          payload.scopeId !== undefined;
        if (touchesLinks) {
          const requireRiskLink =
            payload.factorResultId !== undefined || payload.factorResultIds !== undefined;
          await assertCorrectiveActionPayloadInScope(actor, payload, { requireRiskLink });
        }
        const actorRole = actor.roleKey || 'system';
        const updated = await updateCorrectiveActionWorkflow({
          id,
          payload,
          actorRole,
        });
        invalidateHomeSummaryCache();
        res.json({ success: true, action: updated });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({
            success: false,
            message: err.message,
            blocked: err.blocked,
            violations: err.violations,
          });
        }
        if (err instanceof ForbiddenScopeError) {
          return handleScopedError(res, err, 'دسترسی خارج از دامنه مجتمع');
        }
        res.status(400).json({
          success: false,
          message: err instanceof Error ? err.message : 'خطا در ویرایش اقدام اصلاحی',
        });
      }
    }
  );

  app.post(
    '/api/corrective-actions/:id/transition',
    requireModuleAccess('risks', 2, 'نقش شما مجوز تغییر وضعیت اقدام اصلاحی را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { id } = req.params;
        const actor = req.authContext!;
        const exists = await assertCorrectiveActionRecordInScope(actor, id);
        if (!exists) {
          return res.status(404).json({ success: false, message: 'اقدام اصلاحی مورد نظر یافت نشد.' });
        }
        const statusCode = req.body?.statusCode || req.body?.status;
        if (!statusCode) {
          return res.status(400).json({ success: false, message: 'وضعیت مقصد الزامی است.' });
        }
        const normalizedTarget = String(statusCode).trim().toLowerCase();
        if (
          (normalizedTarget === 'approved' || normalizedTarget === 'rejected' || normalizedTarget === 'closed') &&
          !actor.isAdmin &&
          Number(actor.modulePermissions?.risks ?? 0) < 3
        ) {
          return res.status(403).json({
            success: false,
            error: 'FORBIDDEN_MODULE_ACCESS',
            message: 'تأیید، رد یا بستن اقدام اصلاحی نیازمند سطح دسترسی «تأیید» در ماژول ریسک‌ها است.',
          });
        }
        const updated = await updateCorrectiveActionWorkflow({
          id,
          payload: { statusCode: String(statusCode) },
          actorRole: actor.roleKey || 'system',
        });
        invalidateHomeSummaryCache();
        res.json({ success: true, action: updated });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({
            success: false,
            message: err.message,
            blocked: err.blocked,
            violations: err.violations,
          });
        }
        if (err instanceof ForbiddenScopeError) {
          return handleScopedError(res, err, 'دسترسی خارج از دامنه مجتمع');
        }
        res.status(400).json({
          success: false,
          message: err instanceof Error ? err.message : 'خطا در تغییر وضعیت اقدام اصلاحی',
        });
      }
    }
  );

  app.post(
    '/api/corrective-actions/:id/residual-risk',
    requireModuleAccess('risks', 2, 'نقش شما مجوز ثبت ریسک باقی‌مانده را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { id } = req.params;
        const actorRole = req.authContext?.roleKey || 'system';
        if (req.body?.factorResultId) {
          const cid = await getFactorResultComplexId(Number(req.body.factorResultId));
          if (cid) assertRecordInComplexScope(req.authContext!, cid);
        } else {
          const exists = await assertCorrectiveActionRecordInScope(req.authContext!, id);
          if (!exists) {
            return res.status(404).json({ success: false, message: 'اقدام اصلاحی مورد نظر یافت نشد.' });
          }
        }
        const result = await recordResidualRiskForAction({
          actionId: id,
          factorResultId: req.body?.factorResultId ?? null,
          er: Number(req.body?.er),
          hr: Number(req.body?.hr),
          source: String(req.body?.source || 'expert'),
          measuredAt: req.body?.measuredAt,
          notes: req.body?.notes,
          actorRole,
        });
        res.status(201).json({ success: true, ...result });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ success: false, message: err.message });
        }
        handleScopedError(res, err, 'خطا در ثبت ریسک باقی‌مانده');
      }
    }
  );

  app.delete(
    '/api/corrective-actions/:id',
    requireModuleAccess('risks', 4, 'نقش شما مجوز حذف اقدامات اصلاحی را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { id } = req.params;
        const actor = req.authContext!;
        const exists = await assertCorrectiveActionRecordInScope(actor, id);
        if (!exists) {
          return res.status(404).json({ success: false, message: 'اقدام اصلاحی مورد نظر یافت نشد.' });
        }
        const actorRole = actor.roleKey || 'system';
        await deleteCorrectiveActionWorkflow({ id, actorRole });
        invalidateHomeSummaryCache();
        res.json({ success: true, message: 'اقدام اصلاحی با موفقیت حذف شد.' });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ success: false, message: err.message });
        }
        if (err instanceof ForbiddenScopeError) {
          return handleScopedError(res, err, 'دسترسی خارج از دامنه مجتمع');
        }
        res.status(400).json({
          success: false,
          message: err instanceof Error ? err.message : 'خطا در حذف اقدام اصلاحی',
        });
      }
    }
  );

  app.post(
    '/api/corrective-actions/ai-recommend',
    requireModuleAccess('risks', 2, 'نقش شما مجوز دریافت پیشنهاد اقدام اصلاحی را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const body = (req.body && typeof req.body === 'object') ? (req.body as Record<string, unknown>) : {};
        if (!actor.allComplexes) {
          if (body.factorResultId !== undefined && body.factorResultId !== null && body.factorResultId !== '') {
            const fid = Number(body.factorResultId);
            if (!Number.isInteger(fid) || fid <= 0) {
              throw new ForbiddenScopeError('شناسه ردیف ریسک معتبر نیست.');
            }
            const cid = await getFactorResultComplexId(fid);
            if (!cid) {
              throw new ForbiddenScopeError('ردیف ریسک مورد نظر در دامنهٔ مجاز شما یافت نشد.');
            }
            assertRecordInComplexScope(actor, cid);
          }
          if (Array.isArray(body.factorResultIds)) {
            for (const rawId of body.factorResultIds) {
              const fid = Number(rawId);
              if (!Number.isInteger(fid) || fid <= 0) continue;
              const cid = await getFactorResultComplexId(fid);
              if (!cid) {
                throw new ForbiddenScopeError('ردیف ریسک مورد نظر در دامنهٔ مجاز شما یافت نشد.');
              }
              assertRecordInComplexScope(actor, cid);
            }
          }
          if (typeof body.complexId === 'string' && body.complexId.trim()) {
            assertRecordInComplexScope(actor, body.complexId.trim());
          }
          if (typeof body.jobId === 'string' && body.jobId.trim()) {
            const cid = getExposureJobComplexId(body.jobId.trim());
            if (!cid) {
              throw new ForbiddenScopeError('شغل مرتبط در دامنهٔ مجاز شما یافت نشد.');
            }
            assertRecordInComplexScope(actor, cid);
          }
        }
        const recommendation = runOfflineAiCorrectiveActionInference(req.body);
        res.json({ success: true, recommendation, mode: 'OFFLINE_LOCAL_MODEL' });
      } catch (err: unknown) {
        if (err instanceof ForbiddenScopeError) {
          return handleScopedError(res, err, 'دسترسی خارج از دامنه مجتمع');
        }
        console.error('Error during offline AI inference:', err);
        res.status(500).json({ success: false, message: 'خطا در پردازش استنتاج آفلاین' });
      }
    }
  );

  // =========================================================================
  // ORGANIZATIONAL HIERARCHY & FLOWCHART APIs (Persisted on Hard Drive)
  // =========================================================================

  app.get('/api/org/info', requireModuleAccess('org_structure', 1), requireGlobalComplexScope, (_req: Request, res: Response) => {
    try {
      res.json(localDb.getOrganization());
    } catch {
      res.status(500).json({ error: 'خطا در دریافت اطلاعات سازمان' });
    }
  });

  app.put(
    '/api/org/info',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ویرایش اطلاعات سازمان را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateOrganization(req.body);
        res.json({ success: true, organization: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش سازمان' });
      }
    }
  );

  app.get('/api/org/departments', requireModuleAccess('org_structure', 1), requireGlobalComplexScope, (_req: Request, res: Response) => {
    try {
      res.json(localDb.getAllDepartments());
    } catch {
      res.status(500).json({ error: 'خطا در دریافت لیست واحدها' });
    }
  });

  app.post(
    '/api/org/departments',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ایجاد واحد را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const created = localDb.createDepartment(req.body);
        res.status(201).json({ success: true, department: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ایجاد واحد' });
      }
    }
  );

  app.put(
    '/api/org/departments/:id',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ویرایش واحد را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateDepartment(req.params.id, req.body);
        res.json({ success: true, department: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش واحد' });
      }
    }
  );

  app.delete(
    '/api/org/departments/:id',
    requireModuleAccess('org_structure', 4, 'نقش شما مجوز حذف واحد را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        localDb.deleteDepartment(req.params.id);
        res.json({ success: true, message: 'واحد با موفقیت حذف شد.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف واحد' });
      }
    }
  );

  app.get('/api/org/jobs', requireModuleAccess('jobs', 1), requireGlobalComplexScope, (_req: Request, res: Response) => {
    try {
      res.json(localDb.getAllJobs());
    } catch {
      res.status(500).json({ error: 'خطا در دریافت لیست مشاغل' });
    }
  });

  app.post(
    '/api/org/jobs',
    requireModuleAccess('jobs', 2, 'نقش شما مجوز ثبت شغل جدید را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const created = localDb.createJob(req.body);
        res.status(201).json({ success: true, job: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ثبت شغل جدید' });
      }
    }
  );

  app.put(
    '/api/org/jobs/:id',
    requireModuleAccess('jobs', 2, 'نقش شما مجوز ویرایش شغل را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateJob(req.params.id, req.body);
        res.json({ success: true, job: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش شغل' });
      }
    }
  );

  app.delete(
    '/api/org/jobs/:id',
    requireModuleAccess('jobs', 4, 'نقش شما مجوز حذف شغل را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        localDb.deleteJob(req.params.id);
        res.json({ success: true, message: 'شغل با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف شغل' });
      }
    }
  );

  app.get('/api/org/activities', requireModuleAccess('activities', 1), requireGlobalComplexScope, (_req: Request, res: Response) => {
    try {
      res.json(localDb.getAllActivities());
    } catch {
      res.status(500).json({ error: 'خطا در دریافت لیست فعالیت‌ها' });
    }
  });

  app.post(
    '/api/org/activities',
    requireModuleAccess('activities', 2, 'نقش شما مجوز ثبت فعالیت را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const created = localDb.createActivity(req.body);
        res.status(201).json({ success: true, activity: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ثبت فعالیت' });
      }
    }
  );

  app.put(
    '/api/org/activities/:id',
    requireModuleAccess('activities', 2, 'نقش شما مجوز ویرایش فعالیت را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateActivity(req.params.id, req.body);
        res.json({ success: true, activity: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش فعالیت / وظیفه' });
      }
    }
  );

  app.delete(
    '/api/org/activities/:id',
    requireModuleAccess('activities', 4, 'نقش شما مجوز حذف فعالیت را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        localDb.deleteActivity(req.params.id);
        res.json({ success: true, message: 'فعالیت با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف فعالیت' });
      }
    }
  );

  // =========================================================================
  // 5-CATEGORY HARMFUL AGENTS REGISTRY API (عوامل زیان‌آور ۵ دسته کلی)
  // =========================================================================
  app.get('/api/harmful-agents', requireModuleAccess('risks', 1), async (_req: Request, res: Response) => {
    try {
      const unified = await listLegacyCompatibleHarmfulAgents();
      if (unified.length > 0) {
        res.json(unified);
        return;
      }
      res.json(localDb.getAllHarmfulAgents());
    } catch {
      res.status(500).json({ error: 'خطا در دریافت لیست عوامل زیان‌آور' });
    }
  });

  // =========================================================================
  // UNIFIED AGENT CATALOG API (Stage 3 — Single Source of Truth)
  // No physical DELETE route exists; deactivation only via is_active = false.
  // =========================================================================
  app.get('/api/agent-catalog', requireModuleAccess('oel_reference', 1), async (req: Request, res: Response) => {
    try {
      const inUseOnly = req.query.inUseOnly === 'true' || req.query.inUseOnly === '1';
      const needsReviewOnly = req.query.needsReviewOnly === 'true' || req.query.needsReviewOnly === '1';
      const includeInactive = req.query.includeInactive === 'true' || req.query.includeInactive === '1';
      const result = await listAgentCatalog({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        inUseOnly,
        oelStatus: typeof req.query.oelStatus === 'string' ? req.query.oelStatus : undefined,
        source: typeof req.query.source === 'string' ? req.query.source : undefined,
        needsReviewOnly,
        includeInactive,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 50,
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'خطا در دریافت کاتالوگ واحد عوامل' });
    }
  });

  app.get('/api/agent-catalog/check-duplicate', requireModuleAccess('oel_reference', 2), async (req: Request, res: Response) => {
    try {
      const nameFa = typeof req.query.nameFa === 'string' ? req.query.nameFa : '';
      const nameEn = typeof req.query.nameEn === 'string' ? req.query.nameEn : undefined;
      const casNo = typeof req.query.casNo === 'string' ? req.query.casNo : undefined;
      const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId : undefined;
      const duplicate = await findDuplicateCatalogAgent({ nameFa, nameEn, casNo }, excludeId);
      res.json({ duplicate });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'خطا در بررسی تکراری بودن عامل' });
    }
  });

  app.get('/api/agent-catalog/:id', requireModuleAccess('oel_reference', 1), async (req: Request, res: Response) => {
    try {
      const item = await getAgentCatalogById(req.params.id);
      if (!item) {
        res.status(404).json({ error: 'عامل موردنظر در کاتالوگ یافت نشد.' });
        return;
      }
      res.json(item);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'خطا در دریافت اطلاعات عامل' });
    }
  });

  app.post(
    '/api/agent-catalog',
    requireModuleAccess('oel_reference', 2, 'نقش شما مجوز افزودن عامل به کاتالوگ واحد را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const ctx = req.authContext;
        const canEditOel = Boolean(ctx?.isAdmin) || (ctx?.modulePermissions?.oel_reference ?? 0) >= 3;
        const created = await createAgentCatalogItem(req.body || {}, {
          roleKey: ctx?.roleKey || 'unknown',
          username: ctx?.username || null,
          canEditOel,
        });
        res.status(201).json({ success: true, item: created });
      } catch (err: any) {
        if (err instanceof AgentCatalogError) {
          res.status(err.statusCode).json({ error: err.message, ...(err.details || {}) });
          return;
        }
        res.status(400).json({ error: err?.message || 'خطا در ثبت عامل جدید در کاتالوگ' });
      }
    }
  );

  app.put(
    '/api/agent-catalog/:id',
    requireModuleAccess('oel_reference', 2, 'نقش شما مجوز ویرایش عامل در کاتالوگ واحد را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const ctx = req.authContext;
        const canEditOel = Boolean(ctx?.isAdmin) || (ctx?.modulePermissions?.oel_reference ?? 0) >= 3;
        const updated = await updateAgentCatalogItem(req.params.id, req.body || {}, {
          roleKey: ctx?.roleKey || 'unknown',
          username: ctx?.username || null,
          canEditOel,
        });
        res.json({ success: true, item: updated });
      } catch (err: any) {
        if (err instanceof AgentCatalogError) {
          res.status(err.statusCode).json({ error: err.message, ...(err.details || {}) });
          return;
        }
        res.status(400).json({ error: err?.message || 'خطا در ویرایش عامل در کاتالوگ' });
      }
    }
  );

  app.post(
    '/api/agent-catalog/:id/deactivate',
    requireModuleAccess('oel_reference', 2, 'نقش شما مجوز غیرفعال‌سازی عامل در کاتالوگ را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const ctx = req.authContext;
        const updated = await setAgentCatalogActiveStatus(
          req.params.id,
          false,
          { roleKey: ctx?.roleKey || 'unknown', username: ctx?.username || null },
          typeof req.body?.reason === 'string' ? req.body.reason : undefined
        );
        res.json({ success: true, item: updated });
      } catch (err: any) {
        if (err instanceof AgentCatalogError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(400).json({ error: err?.message || 'خطا در غیرفعال‌سازی عامل' });
      }
    }
  );

  app.post(
    '/api/agent-catalog/:id/reactivate',
    requireModuleAccess('oel_reference', 2, 'نقش شما مجوز فعال‌سازی مجدد عامل در کاتالوگ را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const ctx = req.authContext;
        const updated = await setAgentCatalogActiveStatus(
          req.params.id,
          true,
          { roleKey: ctx?.roleKey || 'unknown', username: ctx?.username || null },
          typeof req.body?.reason === 'string' ? req.body.reason : undefined
        );
        res.json({ success: true, item: updated });
      } catch (err: any) {
        if (err instanceof AgentCatalogError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(400).json({ error: err?.message || 'خطا در فعال‌سازی مجدد عامل' });
      }
    }
  );

  app.post(
    '/api/harmful-agents',
    requireModuleAccess('risks', 2, 'نقش شما مجوز ثبت عامل زیان‌آور را ندارد.'),
    (req: Request, res: Response) => {
      try {
        const created = localDb.createHarmfulAgent(req.body);
        res.status(201).json({ success: true, agent: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ثبت عامل زیان‌آور جدید' });
      }
    }
  );

  app.put(
    '/api/harmful-agents/:id',
    requireModuleAccess('risks', 2, 'نقش شما مجوز ویرایش عامل زیان‌آور را ندارد.'),
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateHarmfulAgent(req.params.id, req.body);
        res.json({ success: true, agent: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش عامل زیان‌آور' });
      }
    }
  );

  app.delete(
    '/api/harmful-agents/:id',
    requireModuleAccess('risks', 4, 'نقش شما مجوز حذف عامل زیان‌آور را ندارد.'),
    (req: Request, res: Response) => {
      try {
        localDb.deleteHarmfulAgent(req.params.id);
        res.json({ success: true, message: 'عامل زیان‌آور با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف عامل زیان‌آور' });
      }
    }
  );

  // =========================================================================
  // JOB HAZARD ANALYSIS (JHA) FORMS API
  // =========================================================================
  app.get('/api/jha-forms', requireModuleAccess('risks', 1), requireGlobalComplexScope, (_req: Request, res: Response) => {
    try {
      res.json(localDb.getAllJhaForms());
    } catch {
      res.status(500).json({ error: 'خطا در دریافت فرم‌های JHA' });
    }
  });

  app.post(
    '/api/jha-forms',
    requireModuleAccess('risks', 2, 'نقش شما مجوز ثبت فرم JHA را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const created = localDb.createJhaForm(req.body);
        res.status(201).json({ success: true, jhaForm: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ثبت فرم JHA' });
      }
    }
  );

  app.put(
    '/api/jha-forms/:id',
    requireModuleAccess('risks', 2, 'نقش شما مجوز ویرایش فرم JHA را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateJhaForm(req.params.id, req.body);
        res.json({ success: true, jhaForm: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش فرم JHA' });
      }
    }
  );

  app.delete(
    '/api/jha-forms/:id',
    requireModuleAccess('risks', 4, 'نقش شما مجوز حذف فرم JHA را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        localDb.deleteJhaForm(req.params.id);
        res.json({ success: true, message: 'فرم JHA با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف فرم JHA' });
      }
    }
  );

  // Similar Exposure Groups - SEGs
  app.get('/api/org/segs', requireModuleAccess('org_structure', 1), requireGlobalComplexScope, (_req: Request, res: Response) => {
    try {
      res.json(localDb.getAllSegs());
    } catch {
      res.status(500).json({ error: 'خطا در دریافت لیست گروه‌های مواجهه مشابه (SEG)' });
    }
  });

  app.post(
    '/api/org/segs',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ثبت گروه مواجهه مشابه را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const created = localDb.createSeg(req.body);
        res.status(201).json({ success: true, seg: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ثبت SEG جدید' });
      }
    }
  );

  app.put(
    '/api/org/segs/:id',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ویرایش گروه مواجهه مشابه را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateSeg(req.params.id, req.body);
        res.json({ success: true, seg: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش SEG' });
      }
    }
  );

  app.delete(
    '/api/org/segs/:id',
    requireModuleAccess('org_structure', 4, 'نقش شما مجوز حذف گروه مواجهه مشابه را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        localDb.deleteSeg(req.params.id);
        res.json({ success: true, message: 'گروه مواجهه با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف SEG' });
      }
    }
  );

  // HRA Workflow Cases
  app.get('/api/workflow/cases', requireModuleAccess('risks', 1), requireGlobalComplexScope, (_req: Request, res: Response) => {
    try {
      res.json(localDb.getAllWorkflowCases());
    } catch {
      res.status(500).json({ error: 'خطا در دریافت لیست پرونده‌های فلوچارت' });
    }
  });

  app.get('/api/workflow/cases/:id', requireModuleAccess('risks', 1), requireGlobalComplexScope, (req: Request, res: Response) => {
    try {
      const c = localDb.getWorkflowCaseById(req.params.id);
      if (!c) return res.status(404).json({ error: 'پرونده فلوچارت یافت نشد.' });
      res.json(c);
    } catch {
      res.status(500).json({ error: 'خطا در دریافت پرونده فلوچارت' });
    }
  });

  app.post(
    '/api/workflow/cases',
    requireModuleAccess('risks', 2, 'نقش شما مجوز ایجاد پرونده فلوچارت را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const created = localDb.createWorkflowCase(req.body);
        res.status(201).json({ success: true, workflowCase: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ثبت پرونده فلوچارت' });
      }
    }
  );

  app.put(
    '/api/workflow/cases/:id',
    requireModuleAccess('risks', 2, 'نقش شما مجوز ویرایش پرونده فلوچارت را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateWorkflowCase(req.params.id, req.body);
        res.json({ success: true, workflowCase: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش پرونده فلوچارت' });
      }
    }
  );

  app.delete(
    '/api/workflow/cases/:id',
    requireModuleAccess('risks', 4, 'نقش شما مجوز حذف پرونده فلوچارت را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        localDb.deleteWorkflowCase(req.params.id);
        res.json({ success: true, message: 'پرونده فلوچارت با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف پرونده' });
      }
    }
  );

  app.post(
    '/api/workflow/cases/:id/ai-recommend',
    requireModuleAccess('risks', 2, 'نقش شما مجوز اجرای پیشنهاد تحلیلی روی پرونده را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const c = localDb.getWorkflowCaseById(req.params.id);
        if (!c) return res.status(404).json({ error: 'پرونده فلوچارت یافت نشد.' });

        const aiInput = {
          hazardCategory: c.identifiedHazards.category,
          hazardSource: `${c.identifiedHazards.hazardName} (${c.identifiedHazards.hazardSources || ''})`,
          jobTitle: c.organization.jobTitle || 'تکنسین فرآیندی',
          unit: c.organization.departmentName || 'واحد عملیاتی',
          measuredValue: c.dataAndMeasurements.measuredValue,
          riskScore: typeof c.riskCalculation.score === 'string' ? c.riskCalculation.score : String(c.riskCalculation.score),
          riskLevel: c.riskCalculation.riskLevel,
          chapterNumber: c.selectedMethod.referenceChapter || 1
        };

        const aiRec = runOfflineAiCorrectiveActionInference(aiInput);

        const aiAssistanceData = {
          generatedAt: new Date().toISOString(),
          recommendedActions: [
            {
              level: aiRec.controlLevel as any,
              actionTitle: aiRec.title,
              description: aiRec.description,
              expectedRiskReductionPercent: aiRec.riskReductionPercent,
              disproportionRatio: aiRec.disproportionFactor,
              standardReference: aiRec.referenceStandard
            }
          ],
          modelRationale: aiRec.aiRationale
        };

        const updated = localDb.updateWorkflowCase(req.params.id, {
          aiAssistance: aiAssistanceData,
          currentStep: 'step11_specialist_review',
          status: 'need_controls',
          history: [
            ...(c.history || []),
            {
              step: 'پیشنهاد اقدامات کنترلی آفلاین',
              timestamp: new Date().toISOString(),
              user: 'موتور قواعد محلی (۱۶ فصل)',
              actionNote: `ارائه راهکار مهندسی: ${aiRec.title}`
            }
          ]
        });

        res.json({ success: true, workflowCase: updated, recommendation: aiRec });
      } catch (err: any) {
        console.error('Error generating AI recommendation for workflow case:', err);
        res.status(500).json({ error: err.message || 'خطا در استنتاج آفلاین برای پرونده' });
      }
    }
  );

  // =========================================================================
  // SERVER-SIDE OFFLINE ALGORITHMIC ANALYSIS ENDPOINT
  // =========================================================================
  app.post(
    '/api/ai/analyze',
    requireModuleAccess('risks', 1, 'نقش شما مجوز اجرای تحلیل ریسک آفلاین را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const { module, contextData } = req.body;
        const { runFuzzyAlarpInference, runAutoCohraSynthesis } = await import('./src/services/aiAlgorithms.ts');
        if (module === 'executive_strategy') {
          const fuzzy = runFuzzyAlarpInference(7.5, 6.0, contextData);
          return res.json({
            success: true,
            source: 'سیستم استنتاج فازی ALARP و ماتریس ریسک پتروشیمی (سرور لوکال)',
            text: `### تحلیل استراتژیک و نقشه راه کاهش ریسک\n**واحد هدف:** ${contextData?.unit || 'واحدهای عملیاتی'}\n\n${fuzzy.executiveAdvice}`,
          });
        }

        if (module === 'auto_cohra') {
          const rows = runAutoCohraSynthesis(contextData?.unit || 'واحد فرآیندی', contextData?.taskName || 'عملیات');
          const formatted = rows
            .map(
              (r, i) =>
                `ردیف ${i + 1} [${r.category}]:\n• منبع خطر: ${r.hazardSource}\n• شدت اولیه: ${r.severity} | احتمال: ${r.probability} ← تراز ریسک: ${r.initialRR} (${r.alarpStatus})\n• اقدام کنترلی استاندارد: ${r.control}`
            )
            .join('\n\n');
          return res.json({
            success: true,
            source: 'موتور استنتاج خطرات پتروشیمی (Auto-COHRA - سرور لوکال)',
            text: `### کاربرگ پیشنهادی ارزیابی ریسک پنج‌گانه بهداشت حرفه‌ای (COHRA)\n\n${formatted}`,
          });
        }

        return res.json({
          success: true,
          source: 'موتور تحلیلی بهداشت حرفه‌ای سرور لوکال',
          text: 'تحلیل بر اساس استانداردهای بهداشت حرفه‌ای انجام شد.',
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'خطا در تحلیل آفلاین سرور' });
      }
    }
  );

  // =========================================================================
  // LOCAL OFFLINE BOOK SEARCH (FTS/BM25) - DR. JAHANGIRI 16-CHAPTER BOOK
  // =========================================================================
  app.post(
    '/api/rag/ask',
    requireModuleAccess('oel_reference', 1, 'نقش شما مجوز جستجو در مرجع علمی کتاب را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const userRateKey = req.authContext
          ? `u:${req.authContext.userId}`
          : `ip:${req.ip || 'unknown'}`;
        const rateCheck = checkRagUserRateLimit(userRateKey);
        if (!rateCheck.allowed) {
          return res.status(429).json({
            error: 'RAG_RATE_LIMIT_EXCEEDED',
            retryAfterSec: rateCheck.retryAfterSec,
            message: `تعداد پرسش‌های شما از سقف مجاز فراتر رفته است. لطفاً ${rateCheck.retryAfterSec} ثانیه دیگر تلاش کنید.`,
          });
        }

        const { query, chapterFilter, includeReferences } = req.body ?? {};
        if (!query || typeof query !== 'string' || !query.trim()) {
          return res.status(400).json({ error: 'لطفاً متن پرسش را وارد نمایید.' });
        }

        const parsedChapter =
          chapterFilter === null || chapterFilter === undefined || chapterFilter === 'all' || chapterFilter === ''
            ? null
            : Number(chapterFilter);

        const ragResult = await executeServerRag({
          query: query.trim(),
          chapterFilter: Number.isInteger(parsedChapter) ? parsedChapter : null,
          includeReferences: Boolean(includeReferences),
        });

        res.json({
          success: true,
          ...ragResult,
        });
      } catch (err: any) {
        console.error('RAG Query Error:', err);
        res.status(500).json({ error: err.message || 'خطا در جستجوی پایگاه دانش کتاب' });
      }
    }
  );

  app.post(
    '/api/rag/ask-stream',
    requireModuleAccess('oel_reference', 1, 'نقش شما مجوز جستجو در مرجع علمی کتاب را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      const userRateKey = req.authContext
        ? `u:${req.authContext.userId}`
        : `ip:${req.ip || 'unknown'}`;
      const rateCheck = checkRagUserRateLimit(userRateKey);
      if (!rateCheck.allowed) {
        return res.status(429).json({
          error: 'RAG_RATE_LIMIT_EXCEEDED',
          retryAfterSec: rateCheck.retryAfterSec,
          message: `تعداد پرسش‌های شما از سقف مجاز فراتر رفته است. لطفاً ${rateCheck.retryAfterSec} ثانیه دیگر تلاش کنید.`,
        });
      }

      const { query, chapterFilter, includeReferences } = req.body ?? {};
      if (!query || typeof query !== 'string' || !query.trim()) {
        return res.status(400).json({ error: 'لطفاً متن پرسش را وارد نمایید.' });
      }

      const parsedChapter =
        chapterFilter === null || chapterFilter === undefined || chapterFilter === 'all' || chapterFilter === ''
          ? null
          : Number(chapterFilter);

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      try {
        await streamServerRag({
          query: query.trim(),
          chapterFilter: Number.isInteger(parsedChapter) ? parsedChapter : null,
          includeReferences: Boolean(includeReferences),
          onMetadata: (meta) => {
            res.write(`data: ${JSON.stringify({ type: 'metadata', data: meta })}\n\n`);
          },
          onChunk: (text) => {
            res.write(`data: ${JSON.stringify({ type: 'chunk', text })}\n\n`);
          },
          onDone: (finalResult) => {
            res.write(`data: ${JSON.stringify({ type: 'done', data: finalResult })}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
          },
        });
      } catch (err: any) {
        console.error('[Server Stream RAG] Error:', err);
        res.write(`data: ${JSON.stringify({ type: 'error', error: err.message || 'خطا در استریم پاسخ' })}\n\n`);
        res.end();
      }
    }
  );

  app.get(
    '/api/rag/corpus',
    requireModuleAccess('oel_reference', 1),
    async (_req: Request, res: Response) => {
      try {
        const stats = await getBookCorpusStats();
        res.json(stats);
      } catch (err: any) {
        console.error('RAG Corpus Stats Error:', err);
        res.status(500).json({ error: err.message || 'خطا در دریافت آمار پایگاه دانش کتاب' });
      }
    }
  );

  app.get(
    '/api/rag/settings',
    requireModuleAccess('oel_reference', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const settings = await getRagSearchSettings();
        const summary = req.authContext?.isAdmin ? await getRagTelemetrySummary() : null;
        res.json({ settings, summary });
      } catch (err: any) {
        console.error('RAG Settings Fetch Error:', err);
        res.status(500).json({ error: err.message || 'خطا در دریافت تنظیمات آستانه‌های جستجو' });
      }
    }
  );

  app.put(
    '/api/rag/settings',
    requireModuleAccess('oel_reference', 4, 'ویرایش تنظیمات جستجوی مرجع فقط برای مدیر ارشد مجاز است.'),
    async (req: Request, res: Response) => {
      try {
        const { uncertainMinScore, foundMinScore } = req.body ?? {};
        const settings = await updateRagSearchSettings({ uncertainMinScore, foundMinScore });
        clearRagResponseCache();
        const summary = await getRagTelemetrySummary();
        res.json({ success: true, settings, summary });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'مقادیر آستانه‌های جستجو نامعتبر است.' });
      }
    }
  );

  app.post(
    '/api/rag/feedback',
    requireModuleAccess('oel_reference', 1),
    async (req: Request, res: Response) => {
      try {
        const rawId = req.body?.queryLogId;
        const queryLogId = Number(rawId);
        const rawFeedback = req.body?.feedback;
        const normalizedFeedback: 'helpful' | 'not_helpful' | null =
          rawFeedback === 'helpful' || rawFeedback === 'up'
            ? 'helpful'
            : rawFeedback === 'not_helpful' || rawFeedback === 'down'
              ? 'not_helpful'
              : rawFeedback === null
                ? null
                : (undefined as unknown as null);

        if (!Number.isInteger(queryLogId) || queryLogId <= 0) {
          return res.status(400).json({ error: 'شناسه ثبت جستجو نامعتبر است.' });
        }
        if (normalizedFeedback === undefined) {
          return res.status(400).json({ error: 'مقدار بازخورد نامعتبر است.' });
        }

        const updated = await submitRagQueryFeedback({
          queryLogId,
          feedback: normalizedFeedback,
        });
        if (!updated) {
          return res.status(404).json({ error: 'رکورد جستجوی مورد نظر یافت نشد.' });
        }
        res.json({ success: true, log: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ثبت بازخورد جستجو' });
      }
    }
  );

  app.get(
    '/jahangiri-hra-book.docx',
    waitForDbReady,
    requireAuthenticatedDownload,
    requireModuleAccess('oel_reference', 1),
    (_req: Request, res: Response) => {
      const filePath = path.resolve(__dirname, 'public', 'jahangiri-hra-book.docx');
      if (!fs.existsSync(filePath)) {
        return res.status(404).send('File not found');
      }
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.download(filePath, 'Jahangiri-HRA-Book-16-Chapters.docx');
    }
  );

  // =========================================================================
  // JOB EXPOSURE MANAGEMENT APIs (Complex -> Unit -> Job & Exposure Specs)
  // =========================================================================
  app.get(
    '/api/exposure-management',
    requireAnyModuleAccess([
      { module: 'org_structure', minLevel: 1 },
      { module: 'jobs', minLevel: 1 },
    ]),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const scope = resolveEffectiveComplexScope(req.authContext!).allowedComplexIds;
        const hierarchy = localDb.getExposureHierarchy();
        const historySummaries = await getJobHistorySummaries(scope).catch(() => ({}));
        if (scope === null) {
          res.json({ ...hierarchy, jobHistorySummaries: historySummaries });
          return;
        }
        const allowedSet = new Set(scope);
        res.json({
          ...hierarchy,
          complexes: hierarchy.complexes.filter((c) => allowedSet.has(c.id)),
          units: hierarchy.units.filter((u) => allowedSet.has(u.complexId)),
          jobs: hierarchy.jobs.filter((j) => allowedSet.has(j.complexId)),
          jobHistorySummaries: historySummaries,
        });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت داده‌های مدیریت مواجهه مشاغل');
      }
    }
  );

  app.post(
    '/api/exposure-management/complexes',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ثبت مجتمع جدید را ندارد.'),
    requireGlobalComplexScope,
    (req: Request, res: Response) => {
      try {
        const created = localDb.createExposureComplex(req.body);
        res.status(201).json({ success: true, complex: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ثبت مجتمع جدید' });
      }
    }
  );

  app.put(
    '/api/exposure-management/complexes/:id',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ویرایش مجتمع را ندارد.'),
    (req: AuthenticatedRequest, res: Response) => {
      try {
        assertRecordInComplexScope(req.authContext!, req.params.id);
        const updated = localDb.updateExposureComplex(req.params.id, req.body);
        res.json({ success: true, complex: updated });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در ویرایش مجتمع');
      }
    }
  );

  app.delete(
    '/api/exposure-management/complexes/:id',
    requireModuleAccess('org_structure', 4, 'نقش شما مجوز حذف مجتمع را ندارد.'),
    (req: AuthenticatedRequest, res: Response) => {
      try {
        assertRecordInComplexScope(req.authContext!, req.params.id);
        localDb.deleteExposureComplex(req.params.id);
        res.json({ success: true });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در حذف مجتمع');
      }
    }
  );

  app.post(
    '/api/exposure-management/units',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ثبت واحد جدید را ندارد.'),
    (req: AuthenticatedRequest, res: Response) => {
      try {
        if (req.body?.complexId) {
          assertRecordInComplexScope(req.authContext!, String(req.body.complexId));
        }
        const created = localDb.createExposureUnit(req.body);
        res.status(201).json({ success: true, unit: created });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در ثبت واحد جدید');
      }
    }
  );

  app.put(
    '/api/exposure-management/units/:id',
    requireModuleAccess('org_structure', 2, 'نقش شما مجوز ویرایش واحد را ندارد.'),
    (req: AuthenticatedRequest, res: Response) => {
      try {
        const unitComplexId = getExposureUnitComplexId(req.params.id);
        if (unitComplexId) assertRecordInComplexScope(req.authContext!, unitComplexId);
        const updated = localDb.updateExposureUnit(req.params.id, req.body);
        res.json({ success: true, unit: updated });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در ویرایش واحد');
      }
    }
  );

  app.delete(
    '/api/exposure-management/units/:id',
    requireModuleAccess('org_structure', 4, 'نقش شما مجوز حذف واحد را ندارد.'),
    (req: AuthenticatedRequest, res: Response) => {
      try {
        const unitComplexId = getExposureUnitComplexId(req.params.id);
        if (unitComplexId) assertRecordInComplexScope(req.authContext!, unitComplexId);
        localDb.deleteExposureUnit(req.params.id);
        res.json({ success: true });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در حذف واحد');
      }
    }
  );

  app.post(
    '/api/exposure-management/jobs',
    requireModuleAccess('jobs', 2, 'نقش شما مجوز ثبت شغل جدید را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (req.body?.complexId) {
          assertRecordInComplexScope(req.authContext!, String(req.body.complexId));
        }
        const historyContext: JobChangeActorContext = {
          actorUserId: req.authContext?.userId ?? null,
          actorUsername: req.authContext?.username ?? null,
          actorRole: req.authContext?.roleKey || 'expert',
          source: 'manual',
          batchId: buildJobHistoryBatchId('manual-create'),
          reason:
            typeof req.body?.changeReason === 'string' && req.body.changeReason.trim()
              ? req.body.changeReason.trim()
              : 'ایجاد دستی شغل جدید',
        };
        const created = localDb.createExposureJob(req.body);
        const hierarchy = localDb.getExposureHierarchy();
        const complexName = hierarchy.complexes.find((c) => c.id === created.complexId)?.name;
        const unitName = hierarchy.units.find((u) => u.id === created.unitId)?.name;
        try {
          await syncSingleJobWithActivitiesToPostgres(created, {
            complexName,
            unitName,
            historyContext,
          });
        } catch (syncErr) {
          try {
            localDb.deleteExposureJob(created.id);
          } catch {
            // ignore cleanup failure
          }
          throw syncErr;
        }
        const relationalVersion = created.cohraWorksheet
          ? await localDb.recordJobCohraRelationalVersion(created, { historyContext })
          : undefined;
        invalidateHomeSummaryCache();
        res.status(201).json({ success: true, job: created, relationalVersion });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در ثبت شغل جدید');
      }
    }
  );

  app.put(
    '/api/exposure-management/jobs/:id',
    requireModuleAccess('jobs', 2, 'نقش شما مجوز ویرایش شغل و کاربرگ مواجهه را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const jobComplexId = getExposureJobComplexId(req.params.id);
        if (jobComplexId) assertRecordInComplexScope(req.authContext!, jobComplexId);
        const beforeHierarchy = localDb.getExposureHierarchy();
        const prevJob = beforeHierarchy.jobs.find((j) => j.id === req.params.id);
        const prevSnapshot = prevJob ? JSON.parse(JSON.stringify(prevJob)) : null;

        const historyContext: JobChangeActorContext = {
          actorUserId: req.authContext?.userId ?? null,
          actorUsername: req.authContext?.username ?? null,
          actorRole: req.authContext?.roleKey || 'expert',
          source: 'manual',
          batchId: buildJobHistoryBatchId('manual-edit'),
          reason:
            typeof req.body?.changeReason === 'string' && req.body.changeReason.trim()
              ? req.body.changeReason.trim()
              : 'ویرایش دستی شناسنامه شغل',
        };

        const updated = localDb.updateExposureJob(req.params.id, req.body);
        const afterHierarchy = localDb.getExposureHierarchy();
        const complexName = afterHierarchy.complexes.find((c) => c.id === updated.complexId)?.name;
        const unitName = afterHierarchy.units.find((u) => u.id === updated.unitId)?.name;
        try {
          await syncSingleJobWithActivitiesToPostgres(updated, {
            complexName,
            unitName,
            historyContext,
          });
        } catch (syncErr) {
          if (prevSnapshot) {
            localDb.commitExposureJobInMemoryOnly(prevSnapshot);
            localDb.saveJsonOnlySync();
          }
          throw syncErr;
        }
        const hasExplicitWorksheet =
          req.body?.cohraWorksheet !== undefined && Boolean(updated.cohraWorksheet);
        const hasActivitiesUpdate =
          req.body?.activities !== undefined && Boolean(updated.cohraWorksheet);
        const relationalVersion = hasExplicitWorksheet
          ? await localDb.recordJobCohraRelationalVersion(updated, { idempotent: false, historyContext })
          : hasActivitiesUpdate
            ? await localDb.recordJobCohraRelationalVersion(updated, { idempotent: true, historyContext })
            : undefined;
        invalidateHomeSummaryCache();
        res.json({ success: true, job: updated, relationalVersion });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در ویرایش شغل و مشخصات مواجهه');
      }
    }
  );

  app.delete(
    '/api/exposure-management/jobs/:id',
    requireModuleAccess('jobs', 4, 'نقش شما مجوز حذف شغل را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const jobComplexId = getExposureJobComplexId(req.params.id);
        if (jobComplexId) assertRecordInComplexScope(req.authContext!, jobComplexId);
        const historyContext: JobChangeActorContext = {
          actorUserId: req.authContext?.userId ?? null,
          actorUsername: req.authContext?.username ?? null,
          actorRole: req.authContext?.roleKey || 'expert',
          source: 'manual',
          batchId: buildJobHistoryBatchId('manual-delete'),
          reason:
            typeof req.body?.changeReason === 'string' && req.body.changeReason.trim()
              ? req.body.changeReason.trim()
              : 'حذف دستی شغل',
        };
        await deleteExposureJobFromPostgres(req.params.id, historyContext);
        localDb.deleteExposureJob(req.params.id);
        invalidateHomeSummaryCache();
        res.json({ success: true });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در حذف شغل');
      }
    }
  );

  // Read-only append-only job change history endpoint (NO POST/PUT/PATCH/DELETE endpoints exist)
  app.get(
    '/api/exposure-management/jobs/:id/history',
    requireModuleAccess('jobs', 1, 'نقش شما مجوز مشاهده سوابق تغییرات شناسنامه شغل را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const jobId = String(req.params.id || '').trim();
        if (!jobId) {
          res.status(400).json({ error: 'شناسه شغل نامعتبر است.' });
          return;
        }
        const [dbJob] = await executeSql<{
          id: string;
          complex_id: string;
          title: string;
        }>(
          `SELECT id, complex_id, title FROM exposure_jobs WHERE id = $1 LIMIT 1;`,
          [jobId]
        );
        const localComplexId = getExposureJobComplexId(jobId);
        const complexId = dbJob?.complex_id || localComplexId;
        if (!complexId) {
          // Check if history still exists for a deleted job
          const [deletedHist] = await executeSql<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM job_change_history WHERE job_id = $1;`,
            [jobId]
          );
          if (Number(deletedHist?.cnt ?? 0) === 0) {
            res.status(404).json({ error: 'شغل مورد نظر یافت نشد.' });
            return;
          }
          // Deleted jobs without active complex require global scope
          if (resolveEffectiveComplexScope(req.authContext!).allowedComplexIds !== null) {
            res.status(403).json({ error: 'دسترسی به سوابق شغل حذف‌شده خارج از مجتمع شما مجاز نیست.' });
            return;
          }
        } else {
          assertRecordInComplexScope(req.authContext!, complexId);
        }

        const result = await queryJobChangeHistory(jobId, {
          eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
          entityType: typeof req.query.entityType === 'string' ? req.query.entityType : undefined,
          actor: typeof req.query.actor === 'string' ? req.query.actor : undefined,
          source: typeof req.query.source === 'string' ? req.query.source : undefined,
          dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
          dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
        });
        res.json({ success: true, ...result });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت سوابق تغییرات شناسنامه شغل');
      }
    }
  );

  app.get(
    '/api/exposure-management/job-review-queue',
    requireModuleAccess('review_queues', 1, 'نقش شما مجوز مشاهده صف بررسی تطبیق مشاغل را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const scope = resolveEffectiveComplexScope(req.authContext!).allowedComplexIds;
        const result = await listPendingJobReviewQueue();
        if (scope === null) {
          res.json({ success: true, ...result });
          return;
        }
        const allowedSet = new Set(scope);
        const filteredItems = Array.isArray((result as { items?: Array<{ complexId?: string | null }> }).items)
          ? (result as { items: Array<{ complexId?: string | null }> }).items.filter(
              (item) => !item.complexId || allowedSet.has(item.complexId)
            )
          : [];
        res.json({ success: true, ...result, items: filteredItems });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت صف بررسی مشاغل');
      }
    }
  );

  app.post(
    '/api/exposure-management/job-review-queue/bulk-approve',
    requireModuleAccess('review_queues', 3, 'نقش شما مجوز تأیید گروهی صف بررسی مشاغل را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
        if (body.confirm !== true) {
          return res.status(400).json({ error: 'تأیید دوباره برای اجرای ادغام گروهی الزامی است.' });
        }
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        const complexId = typeof body.complexId === 'string' ? body.complexId.trim() : undefined;
        if (complexId) assertRecordInComplexScope(req.authContext!, complexId);
        const result = await bulkApproveJobReviewQueueByReason({
          reason,
          complexId,
          approvedBy: req.authContext?.fullName || req.authContext?.username || 'کارشناس بهداشت حرفه‌ای',
          actorUserId: req.authContext?.userId ?? null,
          actorUsername: req.authContext?.username ?? null,
          actorRole: req.authContext?.roleKey ?? null,
          syncLocalDb: true,
        });
        invalidateHomeSummaryCache();
        res.json({ success: true, ...result });
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در تأیید گروهی صف بررسی مشاغل');
      }
    }
  );

  app.post(
    '/api/exposure-management/import',
    requireModuleAccess('bulk_import', 2, 'نقش شما مجوز ورود اطلاعات اکسل مشاغل را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { rows, mode } = req.body;
        if (!Array.isArray(rows) || rows.length === 0) {
          return res.status(400).json({ error: 'فایل اکسل فاقد ردیف معتبر است.' });
        }
        if (mode === 'replace') {
          return res.status(400).json({
            error: 'حالت جایگزینی کامل در مسیر امن غیرفعال است تا از حذف بی‌صدای ساختار رسمی جلوگیری شود.',
          });
        }
        const scope = resolveEffectiveComplexScope(req.authContext!);
        const safeImport = await safeImportExposureRows(rows, {
          actorRole: req.authContext?.roleKey || 'expert',
          actorUserId: req.authContext?.userId ?? null,
          actorUsername: req.authContext?.username ?? null,
          allowedComplexIds: scope.allowedComplexIds,
        });
        const hierarchy = localDb.getExposureHierarchy();
        invalidateHomeSummaryCache();
        res.json({
          success: true,
          ...hierarchy,
          importedJobsCount: safeImport.matchedJobsCount,
          safeImport,
        });
      } catch (err: unknown) {
        if (err instanceof ForbiddenScopeError) {
          return handleScopedError(res, err, 'ردیف خارج از دامنه مجاز مجتمع');
        }
        const message = err instanceof Error ? err.message : 'خطا در ورود اطلاعات از اکسل';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/exposure-management/pdf-import/resolve-target',
    requireModuleAccess('bulk_import', 2, 'نقش شما مجوز درون‌ریزی شناسنامه‌های شغلی از PDF را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
        const complexIdOrName = typeof body.complexIdOrName === 'string' ? body.complexIdOrName : '';
        const unitName = typeof body.unitName === 'string' ? body.unitName : '';

        const aliases = await loadOrgAliasesFromDb();
        const ctx = resolveHsePdfTargetContext({ complexIdOrName, unitName, aliases });
        assertRecordInComplexScope(req.authContext!, ctx.complex.id);
        res.json({
          success: true,
          complexId: ctx.complex.id,
          complexName: ctx.complex.name,
          unitResolution: ctx.unitResolution,
          existingJobsCount: ctx.existingJobsInUnit.length,
        });
      } catch (err: unknown) {
        if (err instanceof HsePdfValidationError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        handleScopedError(res, err, 'خطا در بررسی مجتمع و واحد مقصد');
      }
    }
  );

  app.post(
    '/api/exposure-management/pdf-import/extract-single',
    requireModuleAccess('bulk_import', 2, 'نقش شما مجوز درون‌ریزی شناسنامه‌های شغلی از PDF را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
        const complexIdOrName = typeof body.complexIdOrName === 'string' ? body.complexIdOrName : '';
        const unitName = typeof body.unitName === 'string' ? body.unitName : '';
        const splitByDash = Boolean(body.splitByDash);
        const file = (body.file && typeof body.file === 'object') ? body.file as IncomingPdfFileInput : null;

        if (!file) {
          return res.status(400).json({ error: 'فایل PDF ارسال نشده است.' });
        }

        const aliases = await loadOrgAliasesFromDb();
        const ctx = resolveHsePdfTargetContext({ complexIdOrName, unitName, aliases });
        assertRecordInComplexScope(req.authContext!, ctx.complex.id);

        const result = await previewSingleHsePdfJob({
          complexIdOrName,
          unitName,
          splitByDash,
          file,
        });
        res.json({ success: true, ...result });
      } catch (err: unknown) {
        if (err instanceof HsePdfValidationError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        handleScopedError(res, err, 'خطا در استخراج شناسنامه PDF');
      }
    }
  );

  app.post(
    '/api/exposure-management/pdf-import/preview',
    requireModuleAccess('bulk_import', 2, 'نقش شما مجوز درون‌ریزی شناسنامه‌های شغلی از PDF را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
        const complexIdOrName = typeof body.complexIdOrName === 'string' ? body.complexIdOrName : '';
        const unitName = typeof body.unitName === 'string' ? body.unitName : '';
        const splitByDash = Boolean(body.splitByDash);
        const files = Array.isArray(body.files) ? body.files : [];

        const aliases = await loadOrgAliasesFromDb();
        const ctx = resolveHsePdfTargetContext({ complexIdOrName, unitName, aliases });
        assertRecordInComplexScope(req.authContext!, ctx.complex.id);

        const result = await previewHsePdfBatch({
          complexIdOrName,
          unitName,
          splitByDash,
          files,
        });
        res.json({ success: true, ...result });
      } catch (err: unknown) {
        if (err instanceof HsePdfValidationError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        handleScopedError(res, err, 'خطا در پردازش و پیش‌نمایش فایل‌های PDF');
      }
    }
  );

  app.post(
    '/api/exposure-management/pdf-import/commit',
    requireModuleAccess('bulk_import', 2, 'نقش شما مجوز ثبت نهایی شناسنامه‌های شغلی از PDF را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
        const complexId = typeof body.complexId === 'string' ? body.complexId : '';
        assertRecordInComplexScope(req.authContext!, complexId);
        const unitResolutionMode = body.unitResolutionMode === 'use_existing' ? 'use_existing' : 'create_new';
        const existingUnitId = typeof body.existingUnitId === 'string' ? body.existingUnitId : undefined;
        const newUnitName = typeof body.newUnitName === 'string' ? body.newUnitName : undefined;
        const splitByDash = Boolean(body.splitByDash);
        const items = Array.isArray(body.items) ? body.items : [];

        const report = await commitHsePdfBatch({
          complexId,
          unitResolutionMode,
          existingUnitId,
          newUnitName,
          splitByDash,
          items,
          historyContext: {
            actorUserId: req.authContext?.userId ?? null,
            actorUsername: req.authContext?.username ?? null,
            actorRole: req.authContext?.roleKey || 'expert',
            source: 'pdf_import',
            batchId: buildJobHistoryBatchId('pdf-import'),
          },
        });
        invalidateHomeSummaryCache();
        res.json({ success: true, report });
      } catch (err: unknown) {
        if (err instanceof HsePdfValidationError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        handleScopedError(res, err, 'خطا در ذخیره نهایی شناسنامه‌های PDF');
      }
    }
  );

  // =========================================================================
  // HOME COMMAND CENTER SUMMARY API (Complex-Scoped)
  // =========================================================================
  app.get(
    ['/api/home-summary', '/api/home/summary'],
    requireAnyModuleAccess([
      { module: 'reports', minLevel: 1 },
      { module: 'risks', minLevel: 1 },
    ]),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const bypassCache = req.query.refresh === '1' || req.query.refresh === 'true';
        const complexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
        const allowedComplexIds = resolveEffectiveComplexScope(req.authContext!, complexId || null).allowedComplexIds;
        const data = await getHomeSummary({
          bypassCache,
          complexId: complexId || null,
          allowedComplexIds,
        });
        res.json(data);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت خلاصه وضعیت صفحه اول');
      }
    }
  );

  app.get(
    '/api/home/oel-suspect-rows',
    requireModuleAccess('risks', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const complexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
        const allowedComplexIds = resolveEffectiveComplexScope(req.authContext!, complexId || null).allowedComplexIds;
        const data = await getOelSuspectRows({
          complexId: complexId || null,
          allowedComplexIds,
        });
        res.json(data);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت ردیف‌های با حد مجاز در دست بازبینی');
      }
    }
  );

  app.get(
    '/api/org-summary-complex',
    requireAnyModuleAccess([
      { module: 'reports', minLevel: 1 },
      { module: 'risks', minLevel: 1 },
    ]),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const complexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
        const allowedComplexIds = resolveEffectiveComplexScope(req.authContext!, complexId || null).allowedComplexIds;
        const data = await getOrgSummaryComplexReport({
          complexId: complexId || null,
          allowedComplexIds,
        });
        res.json(data);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت خلاصه رسمی مجتمع‌ها');
      }
    }
  );

  app.put(
    '/api/admin/org-summary-complex/:id',
    requireModuleAccess('risks', 4, 'ویرایش خلاصه رسمی فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        const body = (req.body || {}) as Record<string, unknown>;
        const actor = req.authContext!;
        const result = await updateOrgSummaryComplexRow({
          id,
          jobsUpdated: Number(body.jobsUpdated),
          risksTotal: Number(body.risksTotal),
          acceptable: Number(body.acceptable),
          low: Number(body.low),
          medium: Number(body.medium),
          reason: String(body.reason || ''),
          actorRole: actor.roleKey || 'admin',
          actorUserId: actor.userId,
          actorUsername: actor.username,
        });
        invalidateHomeSummaryCache();
        res.json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ویرایش خلاصه رسمی مجتمع';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/admin/org-summary-complex/rollback',
    requireModuleAccess('risks', 4, 'بازگردانی خلاصه رسمی فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body || {}) as Record<string, unknown>;
        const actor = req.authContext!;
        const result = await rollbackOrgSummaryComplexBatch({
          batchId: String(body.batchId || ''),
          actorRole: actor.roleKey || 'admin',
          actorUserId: actor.userId,
          actorUsername: actor.username,
          reason: typeof body.reason === 'string' ? body.reason : undefined,
        });
        invalidateHomeSummaryCache();
        res.json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در بازگردانی ویرایش خلاصه رسمی';
        res.status(400).json({ error: message });
      }
    }
  );

  app.get(
    '/api/org-summary-assessment',
    requireAnyModuleAccess([
      { module: 'reports', minLevel: 1 },
      { module: 'risks', minLevel: 1 },
    ]),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const complexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
        const allowedComplexIds = resolveEffectiveComplexScope(req.authContext!, complexId || null).allowedComplexIds;
        const data = await getOrgSummaryAssessmentRows({
          complexId: complexId || null,
          allowedComplexIds,
        });
        res.json(data);
      } catch (err: unknown) {
        handleScopedError(res, err, 'خطا در دریافت ردیف‌های رسمی مشاغل مجتمع‌ها');
      }
    }
  );

  app.put(
    '/api/admin/org-summary-assessment/:id',
    requireModuleAccess('risks', 4, 'ویرایش ردیف شغل رسمی فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        const body = (req.body || {}) as Record<string, unknown>;
        const actor = req.authContext!;
        const result = await updateOrgSummaryAssessmentRow({
          id,
          employeesOfficial: Number(body.employeesOfficial),
          employeesContract: Number(body.employeesContract),
          risksTotal: Number(body.risksTotal),
          acceptable: Number(body.acceptable),
          low: Number(body.low),
          medium: Number(body.medium),
          reason: String(body.reason || ''),
          actorRole: actor.roleKey || 'admin',
          actorUserId: actor.userId,
          actorUsername: actor.username,
        });
        invalidateHomeSummaryCache();
        res.json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ویرایش ردیف شغل رسمی';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/admin/org-summary-assessment/rollback',
    requireModuleAccess('risks', 4, 'بازگردانی ردیف شغل رسمی فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body || {}) as Record<string, unknown>;
        const actor = req.authContext!;
        const result = await rollbackOrgSummaryAssessmentBatch({
          batchId: String(body.batchId || ''),
          actorRole: actor.roleKey || 'admin',
          actorUserId: actor.userId,
          actorUsername: actor.username,
          reason: typeof body.reason === 'string' ? body.reason : undefined,
        });
        invalidateHomeSummaryCache();
        res.json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در بازگردانی ویرایش ردیف شغل رسمی';
        res.status(400).json({ error: message });
      }
    }
  );

  // =========================================================================
  // MANAGEMENT ANALYTICS APIs (/api/analytics/* - Server-Side SQL Views + Scope)
  // =========================================================================
  app.get('/api/analytics/overview', requireAnalyticsAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const filters = sanitizeAnalyticsFilters(req.query as Record<string, unknown>);
      const allowedComplexIds = resolveEffectiveComplexScope(req.authContext!, filters.complexId || null).allowedComplexIds;
      const data = await getAnalyticsOverview({ ...filters, allowedComplexIds });
      res.json(data);
    } catch (err: unknown) {
      handleScopedError(res, err, 'خطا در پردازش گزارش‌های مدیریتی');
    }
  });

  app.get('/api/analytics/trend', requireAnalyticsAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const filters = sanitizeAnalyticsFilters(req.query as Record<string, unknown>);
      const allowedComplexIds = resolveEffectiveComplexScope(req.authContext!, filters.complexId || null).allowedComplexIds;
      const jobId = typeof req.query.jobId === 'string' ? req.query.jobId.trim() : undefined;
      const data = await getAnalyticsTrend({ ...filters, allowedComplexIds, jobId });
      res.json(data);
    } catch (err: unknown) {
      handleScopedError(res, err, 'خطا در دریافت روند زمانی ریسک');
    }
  });

  app.get('/api/analytics/drilldown', requireAnalyticsAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const filters = sanitizeAnalyticsFilters(req.query as Record<string, unknown>);
      const allowedComplexIds = resolveEffectiveComplexScope(req.authContext!, filters.complexId || null).allowedComplexIds;
      const rawLevel = typeof req.query.level === 'string' ? req.query.level : 'complex';
      const level: 'complex' | 'unit' | 'job' =
        rawLevel === 'unit' || rawLevel === 'job' ? rawLevel : 'complex';
      const complexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
      const unitId = typeof req.query.unitId === 'string' ? req.query.unitId.trim() : undefined;
      const jobId = typeof req.query.jobId === 'string' ? req.query.jobId.trim() : undefined;

      const data = await getAnalyticsDrilldown({
        level,
        complexId,
        unitId,
        jobId,
        filters: { ...filters, allowedComplexIds },
      });
      res.json(data);
    } catch (err: unknown) {
      handleScopedError(res, err, 'خطا در دریافت جزئیات سطوح پایین‌تر');
    }
  });

  // =========================================================================
  // ADMIN BI STATIC TOKEN MANAGEMENT APIs (Reports Level 4 / Admin Only)
  // Note: BI tokens are global read-only tokens covering ALL complexes.
  // =========================================================================
  app.get(
    '/api/admin/bi-tokens',
    requireModuleAccess('reports', 4, 'مدیریت توکن‌های BI فقط برای مدیر ارشد مجاز است.'),
    async (_req: Request, res: Response) => {
      try {
        const tokens = await listBiApiTokens();
        res.json({ success: true, tokens });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت لیست توکن‌های Power BI';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/admin/bi-tokens',
    requireModuleAccess('reports', 4, 'ایجاد توکن BI فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const name = typeof req.body?.name === 'string' ? req.body.name : '';
        const actor = req.authContext!;
        const created = await createBiApiToken({ name, createdBy: actor.username });
        await recordAuditEvent({
          entity: 'bi_api_tokens',
          entityId: created.record.id,
          action: 'bi_token_created',
          actor: {
            userId: actor.userId,
            username: actor.username,
            roleKey: actor.roleKey,
          },
          afterJson: {
            id: created.record.id,
            name: created.record.name,
            prefix: created.record.tokenPrefix,
            scopeNote: 'all_complexes_read_only',
          },
          reason: 'ایجاد توکن خروجی BI (دسترسی سراسری به همه مجتمع‌ها)',
        });
        res.status(201).json({
          success: true,
          token: created.token,
          record: created.record,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ایجاد توکن Power BI';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/admin/bi-tokens/:id/revoke',
    requireModuleAccess('reports', 4, 'ابطال توکن BI فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const revoked = await revokeBiApiToken(req.params.id);
        if (!revoked) {
          return res.status(404).json({ error: 'توکن مورد نظر یافت نشد.' });
        }
        await recordAuditEvent({
          entity: 'bi_api_tokens',
          entityId: String(revoked.id),
          action: 'bi_token_revoked',
          actor: {
            userId: actor.userId,
            username: actor.username,
            roleKey: actor.roleKey,
          },
          afterJson: { id: revoked.id, name: revoked.name, revokedAt: revoked.revokedAt },
          reason: 'ابطال توکن خروجی BI',
        });
        res.json({ success: true, record: revoked });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ابطال توکن Power BI';
        res.status(500).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/admin/bi-tokens/:id',
    requireModuleAccess('reports', 4, 'ابطال توکن BI فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext!;
        const revoked = await revokeBiApiToken(req.params.id);
        if (!revoked) {
          return res.status(404).json({ error: 'توکن مورد نظر یافت نشد.' });
        }
        await recordAuditEvent({
          entity: 'bi_api_tokens',
          entityId: String(revoked.id),
          action: 'bi_token_revoked',
          actor: {
            userId: actor.userId,
            username: actor.username,
            roleKey: actor.roleKey,
          },
          afterJson: { id: revoked.id, name: revoked.name, revokedAt: revoked.revokedAt },
          reason: 'ابطال توکن خروجی BI',
        });
        res.json({ success: true, record: revoked });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ابطال توکن Power BI';
        res.status(500).json({ error: message });
      }
    }
  );

  // =========================================================================
  // READ-ONLY POWER BI REST EXPORT APIs (/api/bi/* - Static Header Token Auth)
  // =========================================================================
  const registerBiReadOnlyRoute = (routePath: string, datasetKey: BiDatasetKey) => {
    app.get(routePath, requireBiTokenAccess, async (req: Request, res: Response) => {
      try {
        const format = resolveBiOutputFormat(req.query.format, req.headers.accept);
        const result = await fetchBiDataset(datasetKey, req.query.updated_since);

        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');

        if (format === 'csv') {
          const csvBody = serializeRowsToUtf8BomCsv(result.columns, result.rows);
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}.csv"`);
          res.send(csvBody);
          return;
        }

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.json({
          view: result.viewName,
          count: result.count,
          updatedSince: result.updatedSince,
          generatedAt: result.generatedAt,
          data: result.rows,
        });
      } catch (err: unknown) {
        if (err instanceof BiQueryValidationError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        console.error(`[BI Export Error ${datasetKey}]:`, err);
        const message = err instanceof Error ? err.message : 'خطا در دریافت داده‌های Power BI';
        res.status(500).json({ error: 'BI_EXPORT_ERROR', message });
      }
    });
  };

  registerBiReadOnlyRoute('/api/bi/dim-org', 'dim-org');
  registerBiReadOnlyRoute('/api/bi/fact-risk', 'fact-risk');
  registerBiReadOnlyRoute('/api/bi/fact-actions', 'fact-actions');
  registerBiReadOnlyRoute('/api/bi/dim-date', 'dim-date');
  registerBiReadOnlyRoute('/api/bi/oel-official', 'oel-official');

  app.all('/api/bi/*', requireBiTokenAccess, (_req: Request, res: Response) => {
    res.setHeader('Allow', 'GET');
    res.status(405).json({
      error: 'READ_ONLY_ENDPOINT',
      message: 'مسیرهای خروجی Power BI صرفاً به‌صورت فقط‌خواندنی (GET) فعال هستند.',
    });
  });

  // =========================================================================
  // OEL EDITION 6 (1405) API ROUTES — Strict RBAC & Server-Side Complex Scope
  // =========================================================================
  const buildOelActor = (req: AuthenticatedRequest) => ({
    userId: req.authContext?.userId ?? null,
    username: req.authContext?.username ?? null,
    roleKey: req.authContext?.roleKey ?? null,
  });

  const requireOelEditorRole = (req: AuthenticatedRequest, res: Response, next: express.NextFunction) => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'برای دسترسی به این بخش باید وارد سامانه شوید.',
      });
      return;
    }
    if (ctx.isAdmin || ctx.roleKey === 'occupational_hygienist') {
      next();
      return;
    }
    res.status(403).json({
      error: 'FORBIDDEN_ROLE',
      message: 'ثبت یا ویرایش حدود رسمی OEL فقط برای مدیر ارشد و کارشناس بهداشت حرفه‌ای مجاز است.',
    });
  };

  const requireOelHygienistVerifyRole = (
    req: AuthenticatedRequest,
    res: Response,
    next: express.NextFunction
  ) => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'برای دسترسی به این بخش باید وارد سامانه شوید.',
      });
      return;
    }
    if (ctx.roleKey === 'occupational_hygienist') {
      next();
      return;
    }
    res.status(403).json({
      error: 'FORBIDDEN_VERIFY_ROLE',
      message: 'تأیید نهایی یا رد حد رسمی OEL صرفاً توسط کارشناس بهداشت حرفه‌ای (occupational_hygienist) مجاز است.',
    });
  };

  const getAllowedComplexIdsOrNull = (ctx: AuthenticatedRequest['authContext']): string[] | null => {
    if (!ctx || ctx.allComplexes) return null;
    return Array.isArray(ctx.complexIds) ? ctx.complexIds : [];
  };

  app.get(
    '/api/oel/official',
    requireModuleAccess('oel_reference', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const items = await listOfficialOel({
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          q: typeof req.query.q === 'string' ? req.query.q : undefined,
          edition: req.query.edition ? Number(req.query.edition) : undefined,
        });
        res.json({ items, total: items.length, oel_edition: 6 });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت حدود رسمی OEL';
        res.status(500).json({ error: 'OEL_FETCH_ERROR', message });
      }
    }
  );

  app.get(
    '/api/oel/official/:agentId',
    requireModuleAccess('oel_reference', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const agentId = String(req.params.agentId || '').trim();
        const allowed = getAllowedComplexIdsOrNull(req.authContext);
        const requestedComplexId =
          typeof req.query.complexId === 'string' ? req.query.complexId.trim() : null;
        if (requestedComplexId && allowed !== null && !allowed.includes(requestedComplexId)) {
          res.status(403).json({
            error: 'COMPLEX_SCOPE_FORBIDDEN',
            message: 'شما مجوز دسترسی به داده‌های این مجتمع را ندارید.',
          });
          return;
        }
        const bundle = await getAgentOelBundle({
          agentId,
          complexId: requestedComplexId,
          allowedComplexIds: allowed,
        });
        res.json(bundle);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت جزئیات OEL عامل';
        res.status(500).json({ error: 'OEL_DETAIL_ERROR', message });
      }
    }
  );

  app.post(
    '/api/oel/official',
    requireOelEditorRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const created = await createOfficialOel(req.body ?? {}, buildOelActor(req));
        res.status(201).json(created);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ثبت حد رسمی OEL';
        res.status(400).json({ error: 'OEL_CREATE_ERROR', message });
      }
    }
  );

  app.put(
    '/api/oel/official/:id',
    requireOelEditorRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'INVALID_ID', message: 'شناسه ردیف OEL نامعتبر است.' });
          return;
        }
        const updated = await updateOfficialOel(id, req.body ?? {}, buildOelActor(req));
        res.json(updated);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ویرایش حد رسمی OEL';
        res.status(400).json({ error: 'OEL_UPDATE_ERROR', message });
      }
    }
  );

  app.post(
    '/api/oel/official/:id/verify',
    requireOelHygienistVerifyRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'INVALID_ID', message: 'شناسه ردیف OEL نامعتبر است.' });
          return;
        }
        const decisionRaw = String(req.body?.decision || 'expert_verified').trim();
        const decision = decisionRaw === 'rejected' ? 'rejected' : 'expert_verified';
        const note = typeof req.body?.note === 'string' ? req.body.note.trim() : null;
        const verified = await verifyOfficialOel(id, decision, note, buildOelActor(req));
        res.json(verified);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در تأیید نهایی OEL';
        res.status(400).json({ error: 'OEL_VERIFY_ERROR', message });
      }
    }
  );

  app.get(
    '/api/exposure/resolve',
    requireModuleAccess('oel_reference', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const agentId = String(req.query.agent_id ?? req.query.agentId ?? '').trim();
        const complexId = String(req.query.complex_id ?? req.query.complexId ?? '').trim();
        const unitId = typeof req.query.unit_id === 'string'
          ? req.query.unit_id.trim()
          : typeof req.query.unitId === 'string'
            ? req.query.unitId.trim()
            : null;
        const jobGroup = typeof req.query.job_group === 'string'
          ? req.query.job_group.trim()
          : typeof req.query.jobGroup === 'string'
            ? req.query.jobGroup.trim()
            : null;
        const jobId = typeof req.query.job_id === 'string'
          ? req.query.job_id.trim()
          : typeof req.query.jobId === 'string'
            ? req.query.jobId.trim()
            : null;

        if (!agentId || !complexId) {
          res.status(400).json({
            error: 'MISSING_PARAMS',
            message: 'پارامترهای agent_id و complex_id الزامی هستند.',
          });
          return;
        }

        const allowed = getAllowedComplexIdsOrNull(req.authContext);
        if (allowed !== null && !allowed.includes(complexId)) {
          res.status(403).json({
            error: 'COMPLEX_SCOPE_FORBIDDEN',
            message: 'شما مجوز دسترسی به اندازه‌گیری‌های این مجتمع را ندارید.',
          });
          return;
        }

        const result = await evaluateExposure({
          agentId,
          complexId,
          unitId: unitId || null,
          jobGroup: jobGroup || null,
          jobId: jobId || null,
        });
        res.json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ارزیابی مواجهه';
        res.status(500).json({ error: 'EXPOSURE_RESOLVE_ERROR', message });
      }
    }
  );

  app.get(
    '/api/oel/review-queue',
    requireModuleAccess('oel_reference', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const allowed = getAllowedComplexIdsOrNull(req.authContext);
        const queue = await listReviewQueue({
          issue: typeof req.query.issue === 'string' ? req.query.issue : undefined,
          reviewStatus: typeof req.query.status === 'string' ? req.query.status : undefined,
          q: typeof req.query.q === 'string' ? req.query.q : undefined,
          allowedComplexIds: allowed,
        });
        res.json(queue);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت صف بررسی کارشناس';
        res.status(500).json({ error: 'OEL_QUEUE_ERROR', message });
      }
    }
  );

  app.post(
    '/api/oel/review-queue/:id/decision',
    requireOelEditorRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        const decisionRaw = String(req.body?.decision || '').trim();
        if (decisionRaw !== 'accepted_as_note' && decisionRaw !== 'ignored') {
          res.status(400).json({
            error: 'INVALID_DECISION',
            message: 'تصمیم فقط می‌تواند accepted_as_note یا ignored باشد.',
          });
          return;
        }
        const reviewerNote = typeof req.body?.note === 'string' ? req.body.note.trim() : null;
        const applyToAgentIssue = req.body?.applyToAgentIssue !== false;
        const out = await decideReviewQueueItem(
          id,
          decisionRaw,
          reviewerNote,
          applyToAgentIssue,
          buildOelActor(req)
        );
        res.json({ success: true, ...out });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ثبت تصمیم صف بررسی';
        res.status(400).json({ error: 'OEL_QUEUE_DECISION_ERROR', message });
      }
    }
  );

  app.get(
    '/api/oel/ed5-comparison',
    requireModuleAccess('oel_reference', 1),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const items = await listEd5VsEd6Comparison();
        res.json({ items, total: items.length });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت مقایسه ویرایش ۵ و ۶';
        res.status(500).json({ error: 'OEL_COMPARISON_ERROR', message });
      }
    }
  );

  app.get(
    '/api/oel/conflicts',
    requireModuleAccess('oel_reference', 1),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const allowed = getAllowedComplexIdsOrNull(req.authContext);
        const data = await listConflicts(allowed);
        res.json(data);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت تعارض‌های OEL و ER';
        res.status(500).json({ error: 'OEL_CONFLICTS_ERROR', message });
      }
    }
  );

  app.get(
    '/api/oel/shift-rules',
    requireModuleAccess('oel_reference', 1),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const items = await listShiftRules();
        res.json({ items });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت قواعد تعدیل شیفت';
        res.status(500).json({ error: 'OEL_SHIFT_RULES_ERROR', message });
      }
    }
  );

  app.get(
    '/api/oel/settings',
    requireModuleAccess('oel_reference', 1),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const nearLimitThreshold = await getNearLimitThreshold();
        res.json({ nearLimitThreshold });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت تنظیمات OEL';
        res.status(500).json({ error: 'OEL_SETTINGS_ERROR', message });
      }
    }
  );

  app.put(
    '/api/oel/settings',
    requireOelEditorRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const threshold = Number(req.body?.nearLimitThreshold);
        const saved = await setNearLimitThreshold(threshold, buildOelActor(req));
        res.json({ success: true, nearLimitThreshold: saved });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'مقدار آستانه نزدیک حد نامعتبر است.';
        res.status(400).json({ error: 'OEL_SETTINGS_ERROR', message });
      }
    }
  );

  app.get(
    '/api/oel/summary',
    requireModuleAccess('oel_reference', 1),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const stats = await getOelEd6SummaryStats();
        res.json(stats);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت آمار OEL ویرایش ۶';
        res.status(500).json({ error: 'OEL_SUMMARY_ERROR', message });
      }
    }
  );

  // =========================================================================
  // ADMIN DEMO SEED / CLEAR ENDPOINTS (backup_restore Level 4)
  // =========================================================================
  app.post(
    '/api/admin/demo-seed',
    requireModuleAccess('backup_restore', 4, 'اجرای عملیات داده نمایشی فقط برای مدیر ارشد مجاز است.'),
    async (_req: Request, res: Response) => {
      try {
        const summary = await runDemoSeed();
        res.json({ success: true, summary });
      } catch (err: unknown) {
        console.error('[Admin Demo Seed Error]:', err);
        const message = err instanceof Error ? err.message : 'خطا در تولید داده‌های نمایشی';
        res.status(500).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/admin/demo-seed',
    requireModuleAccess('backup_restore', 4, 'حذف داده نمایشی فقط برای مدیر ارشد مجاز است.'),
    async (_req: Request, res: Response) => {
      try {
        const summary = await clearDemoSeed();
        res.json({ success: true, summary });
      } catch (err: unknown) {
        console.error('[Admin Demo Clear Error]:', err);
        const message = err instanceof Error ? err.message : 'خطا در حذف داده‌های نمایشی';
        res.status(500).json({ error: message });
      }
    }
  );

  // =========================================================================
  // ADMIN-MANAGED REFERENCE VALUES APIs (oel_reference RBAC)
  // =========================================================================
  app.get(
    '/api/reference-values',
    requireModuleAccess('oel_reference', 1),
    async (req: Request, res: Response) => {
      try {
        const category = typeof req.query.category === 'string' && req.query.category.trim()
          ? req.query.category.trim()
          : undefined;
        const items = await localDb.getReferenceValues(category);
        res.json({ success: true, items });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت مقادیر مرجع از پایگاه داده';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/reference-values',
    requireModuleAccess('oel_reference', 4, 'ثبت مقدار مرجع فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext?.fullName || req.authContext?.username || 'admin';
        const item = await localDb.upsertReferenceValue(req.body || {}, actor);
        res.status(201).json({ success: true, item });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ثبت مقدار مرجع';
        res.status(400).json({ error: message });
      }
    }
  );

  app.put(
    '/api/reference-values/:id',
    requireModuleAccess('oel_reference', 4, 'ویرایش مقدار مرجع فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authContext?.fullName || req.authContext?.username || 'admin';
        const item = await localDb.upsertReferenceValue({ ...(req.body || {}), id: req.params.id }, actor);
        res.json({ success: true, item });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در بروزرسانی مقدار مرجع';
        res.status(400).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/reference-values/:id',
    requireModuleAccess('oel_reference', 4, 'حذف مقدار مرجع فقط برای مدیر ارشد مجاز است.'),
    async (req: Request, res: Response) => {
      try {
        const result = await localDb.deleteReferenceValue(req.params.id);
        res.json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در حذف مقدار مرجع';
        res.status(400).json({ error: message });
      }
    }
  );

  // =========================================================================
  // ADMIN-MANAGED NIOSH FM / CM REFERENCE TABLES (oel_reference RBAC)
  // =========================================================================
  app.get(
    '/api/niosh-reference-tables',
    requireModuleAccess('oel_reference', 1),
    async (_req: Request, res: Response) => {
      try {
        const items = await localDb.getNioshReferenceTables();
        res.json({ success: true, items });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت جدول‌های مرجع نایوش از پایگاه داده';
        res.status(500).json({ error: message });
      }
    }
  );

  app.put(
    '/api/niosh-reference-tables/:tableType',
    requireModuleAccess('oel_reference', 4, 'ویرایش جدول مرجع نایوش فقط برای مدیر ارشد مجاز است.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const rawType = String(req.params.tableType || '').toUpperCase();
        if (rawType !== 'FM' && rawType !== 'CM') {
          return res.status(400).json({ error: 'شناسه جدول مرجع باید FM یا CM باشد.' });
        }
        const actor = req.authContext?.fullName || req.authContext?.username || 'admin';
        const item = await localDb.upsertNioshReferenceTable(rawType, req.body || {}, actor);
        res.json({ success: true, item });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ذخیره جدول مرجع نایوش';
        res.status(400).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/niosh-reference-tables/:tableType',
    requireModuleAccess('oel_reference', 4, 'حذف جدول مرجع نایوش فقط برای مدیر ارشد مجاز است.'),
    async (req: Request, res: Response) => {
      try {
        const rawType = String(req.params.tableType || '').toUpperCase();
        if (rawType !== 'FM' && rawType !== 'CM') {
          return res.status(400).json({ error: 'شناسه جدول مرجع باید FM یا CM باشد.' });
        }
        const result = await localDb.deleteNioshReferenceTable(rawType);
        res.json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در حذف جدول مرجع نایوش';
        res.status(400).json({ error: message });
      }
    }
  );

  // Fallback JSON 404 for unknown /api/* routes (already gated by requireGlobalApiAuth)
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API_NOT_FOUND', message: 'مسیر درخواستی یافت نشد.' });
  });

  // =========================================================================
  // VITE / STATIC SERVING & HTTP SERVER + WEBSOCKET BINDING
  // =========================================================================
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(APP_ROOT_DIR, 'dist');

  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Create HTTP server and setup local offline WebSocket bridge on /live
  const server = http.createServer(app);
  setupLiveApiWebSocket(server);

  // Local same-user UNIX socket (0600) so `npm run seed:demo` / `seed:demo:clear`
  // execute safely inside the running process without PGlite file lock conflicts.
  const cliSocketPath = path.join(os.tmpdir(), `petro-hra-cli-${PORT}.sock`);
  try {
    if (fs.existsSync(cliSocketPath)) {
      fs.unlinkSync(cliSocketPath);
    }
  } catch {
    // Ignore stale socket cleanup errors
  }

  const cliIpcServer = net.createServer((socket) => {
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf-8');
      if (buffer.length > 512) {
        socket.end(JSON.stringify({ ok: false, error: 'Payload too large' }) + '\n');
        return;
      }
      const nlIdx = buffer.indexOf('\n');
      if (nlIdx === -1) return;
      const line = buffer.slice(0, nlIdx).trim();
      void (async () => {
        try {
          const parsed = JSON.parse(line) as { action?: string; batchId?: string; filePath?: string };
          if (parsed.action === 'seed') {
            const result = await runDemoSeed();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'clear') {
            const result = await clearDemoSeed();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'recalculate_cohra') {
            const result = await recalculateAllCohraRisksAndCollectDiagnostics();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'import_org_summary') {
            const result = await importOrgSummaryFromFile();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'build_oel_reference') {
            const result = await generateAndSaveOelReference();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'apply_oel_phase4') {
            const result = await applyOelPhase4ExpertDecisions({ writeReportFiles: true });
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'rollback_oel_phase4' && parsed.batchId) {
            const result = await rollbackOelBatchById(parsed.batchId);
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'run_org_dedup_stage0') {
            const result = await runOrgDeduplicationStage0({ syncLocalDb: true });
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'run_org_dedup_stage1') {
            const result = await runOrgDeduplicationStage1({ syncLocalDb: true });
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'run_org_dedup_stage1b_queue') {
            const result = await runOrgDeduplicationStage1bQueueResolutions({ syncLocalDb: true });
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'run_org_dedup_stage2') {
            const result = await runOrgDeduplicationStage2({ syncLocalDb: true });
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'run_org_dedup_stage2b_hq_queue') {
            const result = await runOrgDeduplicationStage2bHqQueueResolutions({ syncLocalDb: true });
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'run_org_dedup_stage3_hq_cleanup_hc') {
            const result = await runOrgDeduplicationStage3HqCleanupAndHeadcount({ syncLocalDb: true });
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'run_kimia_ca_mtbe') {
            const result = await runKimiaCaMtbeReconciliation({ syncLocalDb: true, writeCsv: true });
            invalidateHomeSummaryCache();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'rollback_kimia_ca_mtbe') {
            const result = await rollbackKimiaCaMtbeReconciliation();
            invalidateHomeSummaryCache();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'queue_expert_summary') {
            const result = await getQueueAndJobSummarySnapshot();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'queue_expert_approve_a') {
            const result = await runQueueExpertApproveA({ syncLocalDb: true });
            invalidateHomeSummaryCache();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'queue_expert_reject_b') {
            const result = await runQueueExpertRejectB({ syncLocalDb: true });
            invalidateHomeSummaryCache();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'queue_expert_proposal_d') {
            const result = await generateDuplicateRiskMergeProposalCsv();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'queue_expert_rollback' && parsed.batchId) {
            const result = await rollbackQueueExpertBatch(parsed.batchId, { syncLocalDb: true });
            invalidateHomeSummaryCache();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'rfr_delete_orphan_emf_19') {
            const result = await runHardDeleteOrphanEmf19();
            invalidateHomeSummaryCache();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'rfr_soft_supersede') {
            const result = await runSoftSupersedeDuplicateRisks();
            invalidateHomeSummaryCache();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'rfr_dedup_rollback' && parsed.batchId) {
            const result = await rollbackRiskDedupBatch(parsed.batchId);
            invalidateHomeSummaryCache();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'rollback_org_dedup_batch' && parsed.batchId) {
            const result = await rollbackOrgDeduplicationBatchById(parsed.batchId, {
              syncLocalDb: true,
            });
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else if (parsed.action === 'restore_db_backup') {
            const result = await restoreDatabaseFromBackupArchive(parsed.filePath);
            await syncPostgresHierarchySnapshotToLocalJson();
            invalidateHomeSummaryCache();
            socket.end(JSON.stringify({ ok: true, result }) + '\n');
          } else {
            socket.end(JSON.stringify({ ok: false, error: 'Unsupported action' }) + '\n');
          }
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : 'CLI IPC execution failed';
          socket.end(JSON.stringify({ ok: false, error: message }) + '\n');
        }
      })();
    });
  });

  cliIpcServer.listen(cliSocketPath, () => {
    try {
      fs.chmodSync(cliSocketPath, 0o600);
    } catch {
      // Ignore chmod errors
    }
  });
  cliIpcServer.on('error', (ipcErr) => {
    console.warn('[CLI IPC Socket Warning]:', ipcErr.message);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PetroHRA Server listening on http://0.0.0.0:${PORT}`);
    console.log(`[Storage] Database running strictly ON-PREMISE on local hard drive.`);
    console.log(`[Offline Mode] 100% Air-Gapped On-Premise Refinery Mode activated (Local Rules, Library, FTS/BM25 & MCDM).`);
  });

  // Start database initialization & RBAC schema migration immediately after binding the port
  dbInitPromise = initializeDatabase().catch((err: unknown) => {
    dbInitError = err instanceof Error ? err : new Error(String(err));
    console.error('[Server Startup] Fatal database initialization error:', dbInitError);
    process.exit(1);
  });

  const cleanupCliSocket = () => {
    try {
      cliIpcServer.close();
      if (fs.existsSync(cliSocketPath)) {
        fs.unlinkSync(cliSocketPath);
      }
    } catch {
      // Ignore socket cleanup errors
    }
  };

  const handleGracefulShutdown = async (signal: string) => {
    console.log(`[Server Shutdown] Received ${signal}, closing HTTP and database connections cleanly...`);
    cleanupCliSocket();
    server.close(async () => {
      await closeDbConnections();
      process.exit(0);
    });
    setTimeout(async () => {
      await closeDbConnections();
      process.exit(0);
    }, 3000).unref();
  };

  process.on('SIGTERM', () => void handleGracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => void handleGracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start PetroHRA server:', err);
  process.exit(1);
});
