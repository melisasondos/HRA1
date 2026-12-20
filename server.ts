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
  requireBiTokenAccess,
  requireGlobalApiAuth,
  requireTabAccess,
  signAuthSessionToken,
  validateSessionSecretOnStartup,
  type AuthenticatedRequest,
} from './src/server/authMiddleware.ts';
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
  validateSessionSecretOnStartup();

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

  // Global authentication gate for /api/*:
  // Only POST /api/auth/login and GET /api/system/db-status are public;
  // /api/bi/* remains isolated with static BI header token auth.
  app.use('/api', requireGlobalApiAuth);

  // Initialize Local Hard Drive Database
  console.log('[Server Startup] Initializing local database on server hard drive...');
  await localDb.init();
  console.log('[Server Startup] Local database ready and verified on hard drive.');

  // =========================================================================
  // SYSTEM & DATABASE STATUS
  // =========================================================================
  app.get('/api/system/db-status', (req: Request, res: Response) => {
    const orgs = localDb.getAllOrganizations();
    const defaultOrg = orgs.find(o => o.isDefault) || orgs[0];
    const driverInfo = getDatabaseDriverInfo();
    const isPglite = driverInfo.mode === 'pglite';
    res.json({
      storage: isPglite ? 'POSTGRESQL_LOCAL_HARD_DRIVE' : 'POSTGRESQL_EXTERNAL_DATABASE_URL',
      engine: driverInfo.engine,
      databaseDirectory: driverInfo.storageLocation,
      schemaDumpFile: 'data/petro_hra_schema.sql',
      jsonBackupFile: 'data/petro_hra_database.json',
      isLocalHardDrive: isPglite,
      isPostgres: true,
      isCloudDatabase: !isPglite,
      usesDatabaseUrl: driverInfo.usesDatabaseUrl,
      status: isPglite ? 'CONNECTED_LOCAL_POSTGRESQL' : 'CONNECTED_POSTGRESQL',
      message: isPglite
        ? 'پایگاه داده رابطه‌ای PostgreSQL به صورت ۱۰۰٪ لوکال روی هارد سرور ذخیره می‌شود.'
        : 'متصل به سرور پایگاه داده PostgreSQL از طریق DATABASE_URL.',
      activeCompany: defaultOrg ? defaultOrg.name : 'پتروشیمی بندر امام خمینی (BIPC)',
      totalCompanies: orgs.length,
      tables: [
        'companies',
        'departments',
        'jobs',
        'activities',
        'segs',
        'harmful_agents',
        'jha_forms',
        'reference_values',
        'niosh_reference_tables',
        'workflow_cases',
        'corrective_actions',
        'control_rule',
        'action_risk_link',
        'residual_risk',
        'audit_log',
        'control_level_reduction_defaults',
        'control_action_agent',
        'control_action_alias',
        'control_action_library',
        'action_suggestion',
        'mcdm_weight',
        'roles',
        'users',
        'exposure_complexes',
        'exposure_units',
        'exposure_jobs',
        'exposure_job_activities',
        'exposure_activity_exposures',
        'risk_levels',
        'risk_assessments',
        'risk_factor_results',
        'dim_date',
        'bi_api_tokens',
        'book_chapters',
        'book_chunks',
        'rag_search_settings',
        'rag_query_logs'
      ],
      views: [
        'vw_dim_org',
        'vw_fact_risk',
        'vw_fact_actions',
        'vw_fact_training_courses',
        'vw_dim_date',
      ]
    });
  });

  // =========================================================================
  // ORGANIZATIONS & COMPANIES MANAGEMENT (Multi-Company HRA Support)
  // =========================================================================
  app.get('/api/organizations', (req: Request, res: Response) => {
    try {
      const orgs = localDb.getAllOrganizations();
      res.json(orgs);
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت لیست شرکت‌ها از پایگاه داده PostgreSQL سرور' });
    }
  });

  app.post(
    '/api/organizations',
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز ثبت یا ویرایش سازمان را ندارد.'),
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
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز تغییر شرکت پیش‌فرض را ندارد.'),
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
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز حذف شرکت را ندارد.'),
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

  app.get('/api/ai/offline-model-metadata', (req: Request, res: Response) => {
    const status = getOfflineModelStatus();
    res.json(status);
  });

  // System Sections Metadata (for building role access checkboxes)
  app.get('/api/system/sections', (req: Request, res: Response) => {
    res.json(ALL_SECTIONS);
  });

  // =========================================================================
  // AUTHENTICATION & LOGIN ENDPOINTS (Backed by Local Server Hard Drive)
  // =========================================================================
  
  // Login with Username & Password
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { username, password } = req.body;
      if (!username || !password) {
        return res.status(400).json({ success: false, message: 'لطفاً نام کاربری و کلمه عبور را وارد نمایید.' });
      }

      const user = await localDb.authenticateUser(username, password);
      if (!user) {
        return res.status(401).json({ success: false, message: 'نام کاربری یا کلمه عبور نادرست است.' });
      }

      const token = signAuthSessionToken(user);

      res.json({
        success: true,
        message: 'ورود موفقیت‌آمیز بود (داده‌ها از هارد لوکال سرور تایید شدند).',
        user,
        token
      });
    } catch (err: unknown) {
      console.error('Login error:', err);
      const message = err instanceof Error ? err.message : 'خطا در ورود به سامانه';
      res.status(500).json({ success: false, message });
    }
  });

  // Change Password
  app.post('/api/auth/change-password', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { userId, currentPassword, newPassword } = req.body;
      const targetUserId = Number(userId);
      if (!userId || !Number.isFinite(targetUserId) || !currentPassword || !newPassword) {
        return res.status(400).json({ success: false, message: 'تمامی فیلدها الزامی است.' });
      }
      if (!req.authContext?.isAdmin && req.authContext?.userId !== targetUserId) {
        return res.status(403).json({ success: false, message: 'شما مجاز به تغییر رمز عبور کاربر دیگر نیستید.' });
      }
      if (newPassword.length < 4) {
        return res.status(400).json({ success: false, message: 'کلمه عبور جدید باید حداقل ۴ کاراکتر باشد.' });
      }

      await localDb.changeUserPassword(targetUserId, currentPassword, newPassword);
      res.json({ success: true, message: 'کلمه عبور با موفقیت در هارد لوکال سرور تغییر یافت.' });
    } catch (err: any) {
      res.status(400).json({ success: false, message: err.message || 'خطا در تغییر کلمه عبور' });
    }
  });

  // =========================================================================
  // ROLES MANAGEMENT ENDPOINTS (RBAC - Admin Only)
  // =========================================================================
  app.use('/api/roles', requireAdminAccess);

  app.get('/api/roles', requireAdminAccess, (req: Request, res: Response) => {
    try {
      const rolesList = localDb.getAllRoles();
      res.json(rolesList);
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت لیست نقش‌ها از هارد لوکال' });
    }
  });

  app.post('/api/roles', requireAdminAccess, (req: Request, res: Response) => {
    try {
      const { key, title, description, allowedTabs, permissions } = req.body;
      if (!key || !title) {
        return res.status(400).json({ success: false, message: 'شناسه انگلیسی و عنوان فارسی نقش الزامی است.' });
      }

      const created = localDb.createRole({
        key,
        title,
        description,
        allowedTabs: allowedTabs || ['dashboard'],
        permissions: permissions || ['custom_access']
      });
      res.status(201).json({ success: true, role: created });
    } catch (err: any) {
      res.status(400).json({ success: false, message: err.message || 'خطا در ایجاد نقش جدید' });
    }
  });

  app.put('/api/roles/:key', requireAdminAccess, (req: Request, res: Response) => {
    try {
      const { key } = req.params;
      const { title, description, allowedTabs, permissions } = req.body;
      const updated = localDb.updateRole(key, { title, description, allowedTabs, permissions });
      res.json({ success: true, role: updated });
    } catch (err: any) {
      res.status(400).json({ success: false, message: err.message || 'خطا در بروزرسانی نقش' });
    }
  });

  app.delete('/api/roles/:key', requireAdminAccess, (req: Request, res: Response) => {
    try {
      const { key } = req.params;
      localDb.deleteRole(key);
      res.json({ success: true, message: 'نقش با موفقیت از هارد لوکال سرور حذف شد.' });
    } catch (err: any) {
      res.status(400).json({ success: false, message: err.message || 'خطا در حذف نقش' });
    }
  });

  // =========================================================================
  // USERS MANAGEMENT ENDPOINTS (Admin Only)
  // =========================================================================
  app.use('/api/users', requireAdminAccess);

  app.get('/api/users', requireAdminAccess, (req: Request, res: Response) => {
    try {
      const usersList = localDb.getAllUsers();
      res.json(usersList);
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت لیست کاربران' });
    }
  });

  app.post('/api/users', requireAdminAccess, async (req: Request, res: Response) => {
    try {
      const { username, password, fullName, email, phone, department, roleKey } = req.body;
      if (!username || !password || !fullName || !roleKey) {
        return res.status(400).json({ success: false, message: 'نام کاربری، رمز عبور، نام و نقش الزامی است.' });
      }

      const created = await localDb.createUser({
        username,
        password,
        fullName,
        email,
        phone,
        department,
        roleKey
      });
      res.status(201).json({ success: true, user: created });
    } catch (err: any) {
      res.status(400).json({ success: false, message: err.message || 'خطا در ثبت کاربر' });
    }
  });

  app.put('/api/users/:id', requireAdminAccess, async (req: Request, res: Response) => {
    try {
      const id = parseInt(req.params.id, 10);
      const updated = await localDb.updateUser(id, req.body);
      res.json({ success: true, user: updated });
    } catch (err: any) {
      res.status(400).json({ success: false, message: err.message || 'خطا در ویرایش کاربر' });
    }
  });

  app.delete('/api/users/:id', requireAdminAccess, (req: Request, res: Response) => {
    try {
      const id = parseInt(req.params.id, 10);
      localDb.deleteUser(id);
      res.json({ success: true, message: 'کاربر با موفقیت از هارد لوکال سرور حذف شد.' });
    } catch (err: any) {
      res.status(400).json({ success: false, message: err.message || 'خطا در حذف کاربر' });
    }
  });

  // =========================================================================
  // CORRECTIVE ACTIONS API (PostgreSQL + JSON Backup + Phase A Workflow)
  // =========================================================================
  app.get('/api/corrective-actions', async (_req: Request, res: Response) => {
    try {
      const actions = await listCorrectiveActionsWithDetails();
      res.json(actions);
    } catch (err: unknown) {
      console.error('Error listing corrective actions:', err);
      res.status(500).json({ error: 'خطا در دریافت اقدامات اصلاحی از پایگاه داده' });
    }
  });

  app.get('/api/corrective-actions/rules', async (_req: Request, res: Response) => {
    try {
      const rules = await listControlRules();
      res.json({ success: true, rules });
    } catch (err: unknown) {
      console.error('Error listing control rules:', err);
      res.status(500).json({ error: 'خطا در دریافت قواعد کنترلی' });
    }
  });

  app.put(
    '/api/corrective-actions/rules/:id',
    requireTabAccess('corrective-actions', 'نقش شما مجوز ویرایش قواعد کنترلی را ندارد.'),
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

  app.get('/api/corrective-actions/risk-rows', async (req: Request, res: Response) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
      const data = await listRiskRowsForLinking({ search, limit });
      res.json({ success: true, ...data });
    } catch (err: unknown) {
      console.error('Error listing risk rows for linking:', err);
      res.status(500).json({ error: 'خطا در دریافت ردیف‌های ریسک' });
    }
  });

  app.get('/api/corrective-actions/risk-map', async (_req: Request, res: Response) => {
    try {
      const data = await getRiskMapData();
      res.json(data);
    } catch (err: unknown) {
      console.error('Error computing risk map:', err);
      res.status(500).json({ error: 'خطا در محاسبه نقشه ریسک' });
    }
  });

  app.get('/api/corrective-actions/top-priorities', async (req: Request, res: Response) => {
    try {
      const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 10;
      const method: TopPriorityMethod = req.query.method === 'mcdm' ? 'mcdm' : 'simple';
      const data = await getTopPriorityRiskRows(limit, method);
      res.json(data);
    } catch (err: unknown) {
      console.error('Error listing top priority risk rows:', err);
      res.status(500).json({ error: 'خطا در دریافت ۱۰ اولویت اول ریسک' });
    }
  });

  const parseAgentGroupFilters = (req: Request) => {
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
    return {
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      riskLevel,
      category,
      complexId: typeof req.query.complexId === 'string' ? req.query.complexId : undefined,
      unitId: typeof req.query.unitId === 'string' ? req.query.unitId : undefined,
      withoutActionOnly: req.query.withoutActionOnly === 'true',
      page: typeof req.query.page === 'string' ? Number(req.query.page) : 1,
      pageSize: typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : undefined,
    };
  };

  app.get('/api/corrective-actions/agent-groups', async (req: Request, res: Response) => {
    try {
      const filters = parseAgentGroupFilters(req);
      const data = await listAgentRiskGroups(filters);
      res.json(data);
    } catch (err: unknown) {
      console.error('Error listing agent risk groups:', err);
      res.status(500).json({ error: 'خطا در گروه‌بندی ریسک‌ها بر اساس عامل' });
    }
  });

  app.get('/api/corrective-actions/agent-groups/rows', async (req: Request, res: Response) => {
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
      console.error('Error listing agent group risk rows:', err);
      res.status(500).json({ error: 'خطا در دریافت ردیف‌های عامل' });
    }
  });

  app.get('/api/corrective-actions/risk-rows/:factorResultId', async (req: Request, res: Response) => {
    try {
      const factorResultId = Number(req.params.factorResultId);
      if (!Number.isInteger(factorResultId) || factorResultId <= 0) {
        return res.status(400).json({ error: 'شناسه ردیف ریسک معتبر نیست.' });
      }
      const detail = await getRiskRowDetail(factorResultId);
      if (!detail) {
        return res.status(404).json({ error: 'ردیف ریسک مورد نظر یافت نشد.' });
      }
      res.json(detail);
    } catch (err: unknown) {
      console.error('Error getting risk row detail:', err);
      res.status(500).json({ error: 'خطا در دریافت جزئیات ردیف ریسک' });
    }
  });

  // Phase C: AI Suggestions (RAG + Gemini) & MCDM Ranking Endpoints
  const resolveActorAndRateKey = (req: Request) => {
    const authCtx = (req as AuthenticatedRequest).authContext;
    const actorRole = authCtx?.roleKey || 'system';
    const userRateKey = String(authCtx?.userId ?? authCtx?.username ?? req.ip ?? 'anon');
    return { actorRole, userRateKey };
  };

  app.get(
    '/api/corrective-actions/risk-rows/:factorResultId/suggestions',
    async (req: Request, res: Response) => {
      try {
        const factorResultId = Number(req.params.factorResultId);
        if (!Number.isInteger(factorResultId) || factorResultId <= 0) {
          return res.status(400).json({ error: 'شناسه ردیف ریسک معتبر نیست.' });
        }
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
        console.error('Error loading risk row suggestions:', err);
        res.status(500).json({ error: 'خطا در دریافت پیشنهادهای اقدام اصلاحی' });
      }
    }
  );

  app.post(
    '/api/corrective-actions/risk-rows/:factorResultId/suggestions/generate',
    requireTabAccess('corrective-actions', 'نقش شما مجوز تولید پیشنهاد اقدام اصلاحی را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const factorResultId = Number(req.params.factorResultId);
        if (!Number.isInteger(factorResultId) || factorResultId <= 0) {
          return res.status(400).json({ error: 'شناسه ردیف ریسک معتبر نیست.' });
        }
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
        console.error('Error regenerating risk row suggestions:', err);
        res.status(500).json({ error: 'خطا در تولید مجدد پیشنهادهای اقدام اصلاحی' });
      }
    }
  );

  app.post(
    '/api/corrective-actions/risk-rows/:factorResultId/rank',
    async (req: Request, res: Response) => {
      try {
        const factorResultId = Number(req.params.factorResultId);
        if (!Number.isInteger(factorResultId) || factorResultId <= 0) {
          return res.status(400).json({ error: 'شناسه ردیف ریسک معتبر نیست.' });
        }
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
        console.error('Error ranking risk row suggestions:', err);
        res.status(500).json({ error: 'خطا در رتبه‌بندی چندمعیاره اقدامات' });
      }
    }
  );

  app.post(
    '/api/corrective-actions/agent-groups/suggestions',
    async (req: Request, res: Response) => {
      try {
        const factorName = typeof req.body?.factorName === 'string' ? req.body.factorName.trim() : '';
        if (!factorName) {
          return res.status(400).json({ error: 'نام عامل (factorName) الزامی است.' });
        }
        const { actorRole, userRateKey } = resolveActorAndRateKey(req);
        const result = await getOrGenerateAgentGroupSuggestions({
          factorName,
          category: typeof req.body?.category === 'string' ? req.body.category : undefined,
          filters: req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {},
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
        console.error('Error getting agent group suggestions:', err);
        res.status(500).json({ error: 'خطا در تولید پیشنهادهای گروه عامل' });
      }
    }
  );

  app.post(
    '/api/corrective-actions/agent-groups/rank',
    async (req: Request, res: Response) => {
      try {
        const factorName = typeof req.body?.factorName === 'string' ? req.body.factorName.trim() : '';
        if (!factorName) {
          return res.status(400).json({ error: 'نام عامل (factorName) الزامی است.' });
        }
        const { actorRole, userRateKey } = resolveActorAndRateKey(req);
        const method: McdmMethod = req.body?.method === 'topsis' ? 'topsis' : 'wsm';
        const weightsOverride =
          req.body?.weights && typeof req.body.weights === 'object' ? req.body.weights : null;
        const result = await rankActionsForAgentGroup({
          factorName,
          category: typeof req.body?.category === 'string' ? req.body.category : undefined,
          filters: req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {},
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
        console.error('Error ranking agent group suggestions:', err);
        res.status(500).json({ error: 'خطا در رتبه‌بندی چندمعیاره گروه عامل' });
      }
    }
  );

  app.get('/api/corrective-actions/mcdm/weights', async (_req: Request, res: Response) => {
    try {
      const config = await getMcdmWeightsConfig();
      res.json(config);
    } catch (err: unknown) {
      console.error('Error loading MCDM weights:', err);
      res.status(500).json({ error: 'خطا در دریافت وزن معیارهای رتبه‌بندی' });
    }
  });

  app.put(
    '/api/corrective-actions/mcdm/weights',
    requireTabAccess('corrective-actions', 'نقش شما مجوز ویرایش وزن معیارهای MCDM را ندارد.'),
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
  app.get('/api/corrective-actions/library/agents', async (_req: Request, res: Response) => {
    try {
      const agents = await listControlActionAgents();
      res.json({ success: true, agents });
    } catch (err: unknown) {
      console.error('Error listing control action agents:', err);
      res.status(500).json({ error: 'خطا در دریافت فهرست عوامل کتابخانه اقدامات' });
    }
  });

  app.get('/api/corrective-actions/library', async (req: Request, res: Response) => {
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
  });

  app.post(
    '/api/corrective-actions/library',
    requireTabAccess('corrective-actions', 'نقش شما مجوز افزودن اقدام به کتابخانه را ندارد.'),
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
    requireTabAccess('corrective-actions', 'نقش شما مجوز ورود گروهی کتابخانه را ندارد.'),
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
    requireTabAccess('corrective-actions', 'نقش شما مجوز ویرایش کتابخانه اقدامات را ندارد.'),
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
    requireTabAccess('corrective-actions', 'نقش شما مجوز تغییر وضعیت ردیف کتابخانه را ندارد.'),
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

  app.get('/api/corrective-actions/control-level-defaults', async (_req: Request, res: Response) => {
    try {
      const items = await listControlLevelReductionDefaults();
      res.json({ success: true, items });
    } catch (err: unknown) {
      console.error('Error listing control level reduction defaults:', err);
      res.status(500).json({ error: 'خطا در دریافت جدول کاهش ریسک پیش‌فرض سطوح کنترل' });
    }
  });

  app.put(
    '/api/corrective-actions/control-level-defaults',
    requireTabAccess('corrective-actions', 'نقش شما مجوز ویرایش جدول کاهش ریسک پیش‌فرض را ندارد.'),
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

  app.get('/api/corrective-actions/audit-logs', async (req: Request, res: Response) => {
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
  });

  app.post(
    '/api/corrective-actions',
    requireTabAccess('corrective-actions', 'نقش شما مجوز ثبت اقدام اصلاحی جدید را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const created = await createCorrectiveActionWorkflow({
          payload: req.body || {},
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
        res.status(400).json({
          success: false,
          message: err instanceof Error ? err.message : 'خطا در ثبت اقدام اصلاحی',
        });
      }
    }
  );

  app.put(
    '/api/corrective-actions/:id',
    requireTabAccess('corrective-actions', 'نقش شما مجوز ویرایش اقدامات اصلاحی را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const updated = await updateCorrectiveActionWorkflow({
          id,
          payload: req.body || {},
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
        res.status(400).json({
          success: false,
          message: err instanceof Error ? err.message : 'خطا در ویرایش اقدام اصلاحی',
        });
      }
    }
  );

  app.post(
    '/api/corrective-actions/:id/transition',
    requireTabAccess('corrective-actions', 'نقش شما مجوز تغییر وضعیت اقدام اصلاحی را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        const statusCode = req.body?.statusCode || req.body?.status;
        if (!statusCode) {
          return res.status(400).json({ success: false, message: 'وضعیت مقصد الزامی است.' });
        }
        const updated = await updateCorrectiveActionWorkflow({
          id,
          payload: { statusCode: String(statusCode) },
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
        res.status(400).json({
          success: false,
          message: err instanceof Error ? err.message : 'خطا در تغییر وضعیت اقدام اصلاحی',
        });
      }
    }
  );

  app.post(
    '/api/corrective-actions/:id/residual-risk',
    requireTabAccess('corrective-actions', 'نقش شما مجوز ثبت ریسک باقی‌مانده را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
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
        res.status(400).json({
          success: false,
          message: err instanceof Error ? err.message : 'خطا در ثبت ریسک باقی‌مانده',
        });
      }
    }
  );

  app.delete(
    '/api/corrective-actions/:id',
    requireTabAccess('corrective-actions', 'نقش شما مجوز حذف اقدامات اصلاحی را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const actorRole = (req as AuthenticatedRequest).authContext?.roleKey || 'system';
        await deleteCorrectiveActionWorkflow({ id, actorRole });
        invalidateHomeSummaryCache();
        res.json({ success: true, message: 'اقدام اصلاحی با موفقیت حذف شد.' });
      } catch (err: unknown) {
        if (err instanceof CorrectiveActionWorkflowError) {
          return res.status(err.statusCode).json({ success: false, message: err.message });
        }
        res.status(400).json({
          success: false,
          message: err instanceof Error ? err.message : 'خطا در حذف اقدام اصلاحی',
        });
      }
    }
  );

  // 100% OFFLINE AI INFERENCE ENDPOINT (No internet or external cloud API required)
  app.post(
    '/api/corrective-actions/ai-recommend',
    requireTabAccess(['corrective-actions', 'jha-analysis'], 'نقش شما مجوز دریافت پیشنهاد اقدام اصلاحی را ندارد.'),
    (req: Request, res: Response) => {
      try {
        const recommendation = runOfflineAiCorrectiveActionInference(req.body);
        res.json({ success: true, recommendation, mode: 'OFFLINE_LOCAL_MODEL' });
      } catch (err: any) {
        console.error('Error during offline AI inference:', err);
        res.status(500).json({ success: false, message: 'خطا در پردازش استنتاج آفلاین هوش مصنوعی' });
      }
    }
  );

  // =========================================================================
  // ORGANIZATIONAL HIERARCHY & FLOWCHART APIs (Persisted on Hard Drive)
  // =========================================================================
  
  // Organization Info
  app.get('/api/org/info', (req: Request, res: Response) => {
    try {
      res.json(localDb.getOrganization());
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت اطلاعات سازمان' });
    }
  });

  app.put(
    '/api/org/info',
    requireTabAccess('hra-flowchart', 'نقش شما مجوز ویرایش اطلاعات سازمان را ندارد.'),
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateOrganization(req.body);
        res.json({ success: true, organization: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش سازمان' });
      }
    }
  );

  // Departments / Units (واحدها)
  app.get('/api/org/departments', (req: Request, res: Response) => {
    try {
      res.json(localDb.getAllDepartments());
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت لیست واحدها' });
    }
  });

  app.post(
    '/api/org/departments',
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز ایجاد واحد را ندارد.'),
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
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز ویرایش واحد را ندارد.'),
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
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز حذف واحد را ندارد.'),
    (req: Request, res: Response) => {
      try {
        localDb.deleteDepartment(req.params.id);
        res.json({ success: true, message: 'واحد با موفقیت حذف شد.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف واحد' });
      }
    }
  );

  // Job Positions (مشاغل)
  app.get('/api/org/jobs', (req: Request, res: Response) => {
    try {
      res.json(localDb.getAllJobs());
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت لیست مشاغل' });
    }
  });

  app.post(
    '/api/org/jobs',
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز ثبت شغل جدید را ندارد.'),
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
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز ویرایش شغل را ندارد.'),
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
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز حذف شغل را ندارد.'),
    (req: Request, res: Response) => {
      try {
        localDb.deleteJob(req.params.id);
        res.json({ success: true, message: 'شغل با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف شغل' });
      }
    }
  );

  // Activities (فعالیت‌ها)
  app.get('/api/org/activities', (req: Request, res: Response) => {
    try {
      res.json(localDb.getAllActivities());
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت لیست فعالیت‌ها' });
    }
  });

  app.post(
    '/api/org/activities',
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز ثبت فعالیت را ندارد.'),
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
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز ویرایش فعالیت را ندارد.'),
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
    requireTabAccess(['hra-flowchart', 'job-exposure-management'], 'نقش شما مجوز حذف فعالیت را ندارد.'),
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
  app.get('/api/harmful-agents', (req: Request, res: Response) => {
    try {
      res.json(localDb.getAllHarmfulAgents());
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت لیست عوامل زیان‌آور' });
    }
  });

  app.post(
    '/api/harmful-agents',
    requireTabAccess('harmful-agents', 'نقش شما مجوز ثبت عامل زیان‌آور را ندارد.'),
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
    requireTabAccess('harmful-agents', 'نقش شما مجوز ویرایش عامل زیان‌آور را ندارد.'),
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
    requireTabAccess('harmful-agents', 'نقش شما مجوز حذف عامل زیان‌آور را ندارد.'),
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
  // JOB HAZARD ANALYSIS (JHA) FORMS API (فرم شناسایی خطرات و ارزیابی ریسک JHA)
  // =========================================================================
  app.get('/api/jha-forms', (req: Request, res: Response) => {
    try {
      res.json(localDb.getAllJhaForms());
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت فرم‌های JHA' });
    }
  });

  app.post(
    '/api/jha-forms',
    requireTabAccess('jha-analysis', 'نقش شما مجوز ثبت فرم JHA را ندارد.'),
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
    requireTabAccess('jha-analysis', 'نقش شما مجوز ویرایش فرم JHA را ندارد.'),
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
    requireTabAccess('jha-analysis', 'نقش شما مجوز حذف فرم JHA را ندارد.'),
    (req: Request, res: Response) => {
      try {
        localDb.deleteJhaForm(req.params.id);
        res.json({ success: true, message: 'فرم JHA با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف فرم JHA' });
      }
    }
  );

  // Similar Exposure Groups - SEGs (گروه‌های مواجهه مشابه)
  app.get('/api/org/segs', (req: Request, res: Response) => {
    try {
      res.json(localDb.getAllSegs());
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت لیست گروه‌های مواجهه مشابه (SEG)' });
    }
  });

  app.post(
    '/api/org/segs',
    requireTabAccess('hra-flowchart', 'نقش شما مجوز ثبت گروه مواجهه مشابه را ندارد.'),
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
    requireTabAccess('hra-flowchart', 'نقش شما مجوز ویرایش گروه مواجهه مشابه را ندارد.'),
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
    requireTabAccess('hra-flowchart', 'نقش شما مجوز حذف گروه مواجهه مشابه را ندارد.'),
    (req: Request, res: Response) => {
      try {
        localDb.deleteSeg(req.params.id);
        res.json({ success: true, message: 'گروه مواجهه با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف SEG' });
      }
    }
  );

  // HRA Workflow Cases (پرونده‌های فلوچارت HRA)
  app.get('/api/workflow/cases', (req: Request, res: Response) => {
    try {
      res.json(localDb.getAllWorkflowCases());
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت لیست پرونده‌های فلوچارت' });
    }
  });

  app.get('/api/workflow/cases/:id', (req: Request, res: Response) => {
    try {
      const c = localDb.getWorkflowCaseById(req.params.id);
      if (!c) return res.status(404).json({ error: 'پرونده فلوچارت یافت نشد.' });
      res.json(c);
    } catch (err: any) {
      res.status(500).json({ error: 'خطا در دریافت پرونده فلوچارت' });
    }
  });

  app.post(
    '/api/workflow/cases',
    requireTabAccess('hra-flowchart', 'نقش شما مجوز ایجاد پرونده فلوچارت را ندارد.'),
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
    requireTabAccess('hra-flowchart', 'نقش شما مجوز ویرایش پرونده فلوچارت را ندارد.'),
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
    requireTabAccess('hra-flowchart', 'نقش شما مجوز حذف پرونده فلوچارت را ندارد.'),
    (req: Request, res: Response) => {
      try {
        localDb.deleteWorkflowCase(req.params.id);
        res.json({ success: true, message: 'پرونده فلوچارت با موفقیت حذف گردید.' });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف پرونده' });
      }
    }
  );

  // Workflow Case AI Recommendation Trigger
  app.post(
    '/api/workflow/cases/:id/ai-recommend',
    requireTabAccess('hra-flowchart', 'نقش شما مجوز اجرای پیشنهاد هوش مصنوعی روی پرونده را ندارد.'),
    (req: Request, res: Response) => {
    try {
      const c = localDb.getWorkflowCaseById(req.params.id);
      if (!c) return res.status(404).json({ error: 'پرونده فلوچارت یافت نشد.' });

      // Run offline 16-chapter AI model inference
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
            step: 'پیشنهاد اقدامات کنترلی با هوش مصنوعی',
            timestamp: new Date().toISOString(),
            user: 'سیستم هوش مصنوعی آفلاین (مدل ۱۶ فصل)',
            actionNote: `ارائه راهکار مهندسی: ${aiRec.title}`
          }
        ]
      });

      res.json({ success: true, workflowCase: updated, recommendation: aiRec });
    } catch (err: any) {
      console.error('Error generating AI recommendation for workflow case:', err);
      res.status(500).json({ error: err.message || 'خطا در استنتاج هوش مصنوعی برای پرونده' });
    }
  });

  // =========================================================================
  // SERVER-SIDE OFFLINE ALGORITHMIC AI ENDPOINT
  // =========================================================================

  // Server-side offline algorithmic analysis endpoint (no external LLM calls)
  app.post('/api/ai/analyze', async (req: Request, res: Response) => {
    try {
      const { module, contextData } = req.body;
      const { runFuzzyAlarpInference, runAutoCohraSynthesis } = await import('./src/services/aiAlgorithms.ts');
      if (module === 'executive_strategy') {
        const fuzzy = runFuzzyAlarpInference(7.5, 6.0, contextData);
        return res.json({
          success: true,
          source: 'سیستم استنتاج فازی ALARP و ماتریس ریسک پتروشیمی (سرور لوکال)',
          text: `### 📊 تحلیل استراتژیک و نقشه راه کاهش ریسک (مبتنی بر منطق فازی و کتاب دکتر جهانگیری)\n**واحد هدف:** ${contextData?.unit || 'واحدهای الفین و آروماتیک'}\n\n${fuzzy.executiveAdvice}`,
        });
      }

      if (module === 'auto_cohra') {
        const rows = runAutoCohraSynthesis(contextData?.unit || 'واحد فرآیندی', contextData?.taskName || 'عملیات');
        const formatted = rows
          .map(
            (r, i) =>
              `ردیف ${i + 1} [${r.category}]:\n• منبع خطر: ${r.hazardSource}\n• شدت اولیه: ${r.severity} | احتمال: ${r.probability} ➔ تراز ریسک: ${r.initialRR} (${r.alarpStatus})\n• اقدام کنترلی استاندارد: ${r.control}`
          )
          .join('\n\n');
        return res.json({
          success: true,
          source: 'موتور استنتاج خطرات پتروشیمی (Auto-COHRA - سرور لوکال)',
          text: `### 📋 کاربرگ پیشنهادی ارزیابی ریسک پنج‌گانه بهداشت حرفه‌ای (COHRA)\n\n${formatted}`,
        });
      }

      return res.json({
        success: true,
        source: 'موتور تحلیلی بهداشت حرفه‌ای سرور لوکال BIPC',
        text: 'تحلیل بر اساس استانداردهای بهداشت حرفه‌ای انجام شد.',
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در تحلیل هوش مصنوعی سرور' });
    }
  });

  // =========================================================================
  // RAG (RETRIEVAL-AUGMENTED GENERATION) - DR. JAHANGIRI 16-CHAPTER BOOK
  // =========================================================================

  // Query the RAG Engine with PostgreSQL retrieval & single-call grounded Gemini generation
  app.post('/api/rag/ask', async (req: AuthenticatedRequest, res: Response) => {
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
      res.status(500).json({ error: err.message || 'خطا در اجرای فرآیند RAG کتاب' });
    }
  });

  // Streaming RAG Query endpoint via Server-Sent Events (SSE)
  app.post('/api/rag/ask-stream', async (req: AuthenticatedRequest, res: Response) => {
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
  });

  // Corpus metadata and real PostgreSQL chapter statistics
  app.get('/api/rag/corpus', async (_req: Request, res: Response) => {
    try {
      const stats = await getBookCorpusStats();
      res.json(stats);
    } catch (err: any) {
      console.error('RAG Corpus Stats Error:', err);
      res.status(500).json({ error: err.message || 'خطا در دریافت آمار پایگاه دانش کتاب' });
    }
  });

  // Get admin-configurable three-state search thresholds (and anonymous summary counts for admins)
  app.get('/api/rag/settings', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const settings = await getRagSearchSettings();
      const summary = req.authContext?.isAdmin ? await getRagTelemetrySummary() : null;
      res.json({ settings, summary });
    } catch (err: any) {
      console.error('RAG Settings Fetch Error:', err);
      res.status(500).json({ error: err.message || 'خطا در دریافت تنظیمات آستانه‌های جستجو' });
    }
  });

  // Update the two three-state search thresholds (Admin only)
  app.put('/api/rag/settings', requireAdminAccess, async (req: Request, res: Response) => {
    try {
      const { uncertainMinScore, foundMinScore } = req.body ?? {};
      const settings = await updateRagSearchSettings({ uncertainMinScore, foundMinScore });
      clearRagResponseCache();
      const summary = await getRagTelemetrySummary();
      res.json({ success: true, settings, summary });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'مقادیر آستانه‌های جستجو نامعتبر است.' });
    }
  });

  // Anonymous helpful / not-helpful feedback linked strictly by surrogate queryLogId (zero PII)
  app.post('/api/rag/feedback', async (req: Request, res: Response) => {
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
  });

  app.get('/jahangiri-hra-book.docx', (_req: Request, res: Response) => {
    const filePath = path.resolve(__dirname, 'public', 'jahangiri-hra-book.docx');
    if (!fs.existsSync(filePath)) {
      return res.status(404).send('File not found');
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.download(filePath, 'Jahangiri-HRA-Book-16-Chapters.docx');
  });

  // =========================================================================
  // JOB EXPOSURE MANAGEMENT APIs (Complex -> Unit -> Job & Exposure Specs)
  // =========================================================================
  app.get('/api/exposure-management', (_req: Request, res: Response) => {
    try {
      res.json(localDb.getExposureHierarchy());
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در دریافت داده‌های مدیریت مواجهه مشاغل' });
    }
  });

  app.post(
    '/api/exposure-management/complexes',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز ثبت مجتمع جدید را ندارد.'),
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
    requireTabAccess('job-exposure-management', 'نقش شما مجوز ویرایش مجتمع را ندارد.'),
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateExposureComplex(req.params.id, req.body);
        res.json({ success: true, complex: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش مجتمع' });
      }
    }
  );

  app.delete(
    '/api/exposure-management/complexes/:id',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز حذف مجتمع را ندارد.'),
    (req: Request, res: Response) => {
      try {
        localDb.deleteExposureComplex(req.params.id);
        res.json({ success: true });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف مجتمع' });
      }
    }
  );

  app.post(
    '/api/exposure-management/units',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز ثبت واحد جدید را ندارد.'),
    (req: Request, res: Response) => {
      try {
        const created = localDb.createExposureUnit(req.body);
        res.status(201).json({ success: true, unit: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ثبت واحد جدید' });
      }
    }
  );

  app.put(
    '/api/exposure-management/units/:id',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز ویرایش واحد را ندارد.'),
    (req: Request, res: Response) => {
      try {
        const updated = localDb.updateExposureUnit(req.params.id, req.body);
        res.json({ success: true, unit: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در ویرایش واحد' });
      }
    }
  );

  app.delete(
    '/api/exposure-management/units/:id',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز حذف واحد را ندارد.'),
    (req: Request, res: Response) => {
      try {
        localDb.deleteExposureUnit(req.params.id);
        res.json({ success: true });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'خطا در حذف واحد' });
      }
    }
  );

  app.post(
    '/api/exposure-management/jobs',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز ثبت شغل جدید را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const created = localDb.createExposureJob(req.body);
        const relationalVersion = created.cohraWorksheet
          ? await localDb.recordJobCohraRelationalVersion(created)
          : undefined;
        invalidateHomeSummaryCache();
        res.status(201).json({ success: true, job: created, relationalVersion });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ثبت شغل جدید';
        res.status(400).json({ error: message });
      }
    }
  );

  app.put(
    '/api/exposure-management/jobs/:id',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز ویرایش شغل و کاربرگ مواجهه را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const updated = localDb.updateExposureJob(req.params.id, req.body);
        const hasExplicitWorksheet =
          req.body?.cohraWorksheet !== undefined && Boolean(updated.cohraWorksheet);
        const hasActivitiesUpdate =
          req.body?.activities !== undefined && Boolean(updated.cohraWorksheet);
        const relationalVersion = hasExplicitWorksheet
          ? await localDb.recordJobCohraRelationalVersion(updated, { idempotent: false })
          : hasActivitiesUpdate
            ? await localDb.recordJobCohraRelationalVersion(updated, { idempotent: true })
            : undefined;
        invalidateHomeSummaryCache();
        res.json({ success: true, job: updated, relationalVersion });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در ویرایش شغل و مشخصات مواجهه';
        res.status(400).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/exposure-management/jobs/:id',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز حذف شغل را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        localDb.deleteExposureJob(req.params.id);
        const { deleteExposureJobFromPostgres } = await import('./src/db/relationalCohraSync.ts');
        await deleteExposureJobFromPostgres(req.params.id);
        invalidateHomeSummaryCache();
        res.json({ success: true });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در حذف شغل';
        res.status(400).json({ error: message });
      }
    }
  );

  app.get(
    '/api/exposure-management/job-review-queue',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز مشاهده صف بررسی تطبیق مشاغل را ندارد.'),
    async (_req: Request, res: Response) => {
      try {
        const result = await listPendingJobReviewQueue();
        res.json({ success: true, ...result });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در دریافت صف بررسی مشاغل';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/exposure-management/job-review-queue/bulk-approve',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز تأیید گروهی صف بررسی مشاغل را ندارد.'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
        if (body.confirm !== true) {
          return res.status(400).json({ error: 'تأیید دوباره برای اجرای ادغام گروهی الزامی است.' });
        }
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        const complexId = typeof body.complexId === 'string' ? body.complexId.trim() : undefined;
        const result = await bulkApproveJobReviewQueueByReason({
          reason,
          complexId,
          approvedBy: req.authContext?.fullName || req.authContext?.username || 'کارشناس بهداشت حرفه‌ای',
          syncLocalDb: true,
        });
        invalidateHomeSummaryCache();
        res.json({ success: true, ...result });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'خطا در تأیید گروهی صف بررسی مشاغل';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/exposure-management/import',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز ورود اطلاعات اکسل مشاغل را ندارد.'),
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
        const safeImport = await safeImportExposureRows(rows, {
          actorRole: req.authContext?.roleKey || 'expert',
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
        const message = err instanceof Error ? err.message : 'خطا در ورود اطلاعات از اکسل';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/exposure-management/pdf-import/resolve-target',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز درون‌ریزی شناسنامه‌های شغلی از PDF را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
        const complexIdOrName = typeof body.complexIdOrName === 'string' ? body.complexIdOrName : '';
        const unitName = typeof body.unitName === 'string' ? body.unitName : '';

        const aliases = await loadOrgAliasesFromDb();
        const ctx = resolveHsePdfTargetContext({ complexIdOrName, unitName, aliases });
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
        const message = err instanceof Error ? err.message : 'خطا در بررسی مجتمع و واحد مقصد';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/exposure-management/pdf-import/extract-single',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز درون‌ریزی شناسنامه‌های شغلی از PDF را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
        const complexIdOrName = typeof body.complexIdOrName === 'string' ? body.complexIdOrName : '';
        const unitName = typeof body.unitName === 'string' ? body.unitName : '';
        const splitByDash = Boolean(body.splitByDash);
        const file = (body.file && typeof body.file === 'object') ? body.file as IncomingPdfFileInput : null;

        if (!file) {
          return res.status(400).json({ error: 'فایل PDF ارسال نشده است.' });
        }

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
        console.error('[HSE PDF Extract Single Error]:', err);
        const message = err instanceof Error ? err.message : 'خطا در استخراج شناسنامه PDF';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/exposure-management/pdf-import/preview',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز درون‌ریزی شناسنامه‌های شغلی از PDF را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
        const complexIdOrName = typeof body.complexIdOrName === 'string' ? body.complexIdOrName : '';
        const unitName = typeof body.unitName === 'string' ? body.unitName : '';
        const splitByDash = Boolean(body.splitByDash);
        const files = Array.isArray(body.files) ? body.files : [];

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
        console.error('[HSE PDF Preview Error]:', err);
        const message = err instanceof Error ? err.message : 'خطا در پردازش و پیش‌نمایش فایل‌های PDF';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/exposure-management/pdf-import/commit',
    requireTabAccess('job-exposure-management', 'نقش شما مجوز ثبت نهایی شناسنامه‌های شغلی از PDF را ندارد.'),
    async (req: Request, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
        const complexId = typeof body.complexId === 'string' ? body.complexId : '';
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
        });
        invalidateHomeSummaryCache();
        res.json({ success: true, report });
      } catch (err: unknown) {
        if (err instanceof HsePdfValidationError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error('[HSE PDF Commit Error]:', err);
        const message = err instanceof Error ? err.message : 'خطا در ذخیره نهایی شناسنامه‌های PDF';
        res.status(500).json({ error: message });
      }
    }
  );

  // =========================================================================
  // HOME COMMAND CENTER SUMMARY API (Single Lightweight Cached Endpoint)
  // =========================================================================
  app.get(['/api/home-summary', '/api/home/summary'], async (req: Request, res: Response) => {
    try {
      const bypassCache = req.query.refresh === '1' || req.query.refresh === 'true';
      const complexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
      const data = await getHomeSummary({ bypassCache, complexId: complexId || null });
      res.json(data);
    } catch (err: unknown) {
      console.error('[Home Summary Error]:', err);
      const message = err instanceof Error ? err.message : 'خطا در دریافت خلاصه وضعیت صفحه اول';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/home/oel-suspect-rows', async (req: Request, res: Response) => {
    try {
      const complexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
      const data = await getOelSuspectRows({ complexId: complexId || null });
      res.json(data);
    } catch (err: unknown) {
      console.error('[OEL Suspect Rows Error]:', err);
      const message = err instanceof Error ? err.message : 'خطا در دریافت ردیف‌های با حد مجاز در دست بازبینی';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/org-summary-complex', async (req: Request, res: Response) => {
    try {
      const complexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
      const data = await getOrgSummaryComplexReport({ complexId: complexId || null });
      res.json(data);
    } catch (err: unknown) {
      console.error('[Org Summary Complex Error]:', err);
      const message = err instanceof Error ? err.message : 'خطا در دریافت خلاصه رسمی مجتمع‌ها';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/admin/org-summary-complex/:id', requireAdminAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const body = (req.body || {}) as Record<string, unknown>;
      const actorRole =
        req.authContext?.username ||
        req.authContext?.roleKey ||
        req.authContext?.roleTitle ||
        'admin';
      const result = await updateOrgSummaryComplexRow({
        id,
        jobsUpdated: Number(body.jobsUpdated),
        risksTotal: Number(body.risksTotal),
        acceptable: Number(body.acceptable),
        low: Number(body.low),
        medium: Number(body.medium),
        reason: String(body.reason || ''),
        actorRole,
      });
      invalidateHomeSummaryCache();
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در ویرایش خلاصه رسمی مجتمع';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/admin/org-summary-complex/rollback', requireAdminAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const actorRole =
        req.authContext?.username ||
        req.authContext?.roleKey ||
        req.authContext?.roleTitle ||
        'admin';
      const result = await rollbackOrgSummaryComplexBatch({
        batchId: String(body.batchId || ''),
        actorRole,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
      invalidateHomeSummaryCache();
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در بازگردانی ویرایش خلاصه رسمی';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/org-summary-assessment', async (req: Request, res: Response) => {
    try {
      const complexId = typeof req.query.complexId === 'string' ? req.query.complexId.trim() : undefined;
      const data = await getOrgSummaryAssessmentRows({ complexId: complexId || null });
      res.json(data);
    } catch (err: unknown) {
      console.error('[Org Summary Assessment Error]:', err);
      const message = err instanceof Error ? err.message : 'خطا در دریافت ردیف‌های رسمی مشاغل مجتمع‌ها';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/admin/org-summary-assessment/:id', requireAdminAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const body = (req.body || {}) as Record<string, unknown>;
      const actorRole =
        req.authContext?.username ||
        req.authContext?.roleKey ||
        req.authContext?.roleTitle ||
        'admin';
      const result = await updateOrgSummaryAssessmentRow({
        id,
        employeesOfficial: Number(body.employeesOfficial),
        employeesContract: Number(body.employeesContract),
        risksTotal: Number(body.risksTotal),
        acceptable: Number(body.acceptable),
        low: Number(body.low),
        medium: Number(body.medium),
        reason: String(body.reason || ''),
        actorRole,
      });
      invalidateHomeSummaryCache();
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در ویرایش ردیف شغل رسمی';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/admin/org-summary-assessment/rollback', requireAdminAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const actorRole =
        req.authContext?.username ||
        req.authContext?.roleKey ||
        req.authContext?.roleTitle ||
        'admin';
      const result = await rollbackOrgSummaryAssessmentBatch({
        batchId: String(body.batchId || ''),
        actorRole,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
      invalidateHomeSummaryCache();
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در بازگردانی ویرایش ردیف شغل رسمی';
      res.status(400).json({ error: message });
    }
  });

  // =========================================================================
  // MANAGEMENT ANALYTICS APIs (/api/analytics/* - Server-Side SQL Views + RBAC)
  // =========================================================================
  app.get('/api/analytics/overview', requireAnalyticsAccess, async (req: Request, res: Response) => {
    try {
      const filters = sanitizeAnalyticsFilters(req.query as Record<string, unknown>);
      const data = await getAnalyticsOverview(filters);
      res.json(data);
    } catch (err: unknown) {
      console.error('[Analytics Overview Error]:', err);
      const message = err instanceof Error ? err.message : 'خطا در پردازش گزارش‌های مدیریتی';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/analytics/trend', requireAnalyticsAccess, async (req: Request, res: Response) => {
    try {
      const filters = sanitizeAnalyticsFilters(req.query as Record<string, unknown>);
      const jobId = typeof req.query.jobId === 'string' ? req.query.jobId.trim() : undefined;
      const data = await getAnalyticsTrend({ ...filters, jobId });
      res.json(data);
    } catch (err: unknown) {
      console.error('[Analytics Trend Error]:', err);
      const message = err instanceof Error ? err.message : 'خطا در دریافت روند زمانی ریسک';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/analytics/drilldown', requireAnalyticsAccess, async (req: Request, res: Response) => {
    try {
      const filters = sanitizeAnalyticsFilters(req.query as Record<string, unknown>);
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
        filters,
      });
      res.json(data);
    } catch (err: unknown) {
      console.error('[Analytics Drilldown Error]:', err);
      const message = err instanceof Error ? err.message : 'خطا در دریافت جزئیات سطوح پایین‌تر';
      res.status(400).json({ error: message });
    }
  });

  // =========================================================================
  // ADMIN BI STATIC TOKEN MANAGEMENT APIs (Admin-Only RBAC)
  // =========================================================================
  app.get('/api/admin/bi-tokens', requireAdminAccess, async (_req: Request, res: Response) => {
    try {
      const tokens = await listBiApiTokens();
      res.json({ success: true, tokens });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در دریافت لیست توکن‌های Power BI';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/admin/bi-tokens', requireAdminAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name : '';
      const createdBy = req.authContext?.username || 'admin';
      const created = await createBiApiToken({ name, createdBy });
      res.status(201).json({
        success: true,
        token: created.token,
        record: created.record,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در ایجاد توکن Power BI';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/admin/bi-tokens/:id/revoke', requireAdminAccess, async (req: Request, res: Response) => {
    try {
      const revoked = await revokeBiApiToken(req.params.id);
      if (!revoked) {
        return res.status(404).json({ error: 'توکن مورد نظر یافت نشد.' });
      }
      res.json({ success: true, record: revoked });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در ابطال توکن Power BI';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/admin/bi-tokens/:id', requireAdminAccess, async (req: Request, res: Response) => {
    try {
      const revoked = await revokeBiApiToken(req.params.id);
      if (!revoked) {
        return res.status(404).json({ error: 'توکن مورد نظر یافت نشد.' });
      }
      res.json({ success: true, record: revoked });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در ابطال توکن Power BI';
      res.status(500).json({ error: message });
    }
  });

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

  app.all('/api/bi/*', requireBiTokenAccess, (_req: Request, res: Response) => {
    res.setHeader('Allow', 'GET');
    res.status(405).json({
      error: 'READ_ONLY_ENDPOINT',
      message: 'مسیرهای خروجی Power BI صرفاً به‌صورت فقط‌خواندنی (GET) فعال هستند.',
    });
  });

  // =========================================================================
  // ADMIN DEMO SEED / CLEAR ENDPOINTS (Admin-Only RBAC)
  // =========================================================================
  app.post('/api/admin/demo-seed', requireAdminAccess, async (_req: Request, res: Response) => {
    try {
      const summary = await runDemoSeed();
      res.json({ success: true, summary });
    } catch (err: unknown) {
      console.error('[Admin Demo Seed Error]:', err);
      const message = err instanceof Error ? err.message : 'خطا در تولید داده‌های نمایشی';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/admin/demo-seed', requireAdminAccess, async (_req: Request, res: Response) => {
    try {
      const summary = await clearDemoSeed();
      res.json({ success: true, summary });
    } catch (err: unknown) {
      console.error('[Admin Demo Clear Error]:', err);
      const message = err instanceof Error ? err.message : 'خطا در حذف داده‌های نمایشی';
      res.status(500).json({ error: message });
    }
  });

  // =========================================================================
  // ADMIN-MANAGED REFERENCE VALUES APIs (Postgres-Backed, RBAC Enforced)
  // =========================================================================
  app.get('/api/reference-values', async (req: Request, res: Response) => {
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
  });

  app.post('/api/reference-values', requireAdminAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = req.authContext?.fullName || req.authContext?.username || 'admin';
      const item = await localDb.upsertReferenceValue(req.body || {}, actor);
      res.status(201).json({ success: true, item });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در ثبت مقدار مرجع';
      res.status(400).json({ error: message });
    }
  });

  app.put('/api/reference-values/:id', requireAdminAccess, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = req.authContext?.fullName || req.authContext?.username || 'admin';
      const item = await localDb.upsertReferenceValue({ ...(req.body || {}), id: req.params.id }, actor);
      res.json({ success: true, item });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در بروزرسانی مقدار مرجع';
      res.status(400).json({ error: message });
    }
  });

  app.delete('/api/reference-values/:id', requireAdminAccess, async (req: Request, res: Response) => {
    try {
      const result = await localDb.deleteReferenceValue(req.params.id);
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در حذف مقدار مرجع';
      res.status(400).json({ error: message });
    }
  });

  // =========================================================================
  // ADMIN-MANAGED NIOSH FM / CM REFERENCE TABLES (CSV -> Postgres-Backed)
  // =========================================================================
  app.get('/api/niosh-reference-tables', async (_req: Request, res: Response) => {
    try {
      const items = await localDb.getNioshReferenceTables();
      res.json({ success: true, items });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'خطا در دریافت جدول‌های مرجع نایوش از پایگاه داده';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/niosh-reference-tables/:tableType', requireAdminAccess, async (req: AuthenticatedRequest, res: Response) => {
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
  });

  app.delete('/api/niosh-reference-tables/:tableType', requireAdminAccess, async (req: Request, res: Response) => {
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
  });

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
