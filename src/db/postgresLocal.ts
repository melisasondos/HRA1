import { PGlite } from '@electric-sql/pglite';
import path from 'path';
import fs from 'fs';
import {
  DATA_DIR,
  POSTGRES_LOCAL_DIR,
  checkpointDatabase,
  executeSql,
  getDatabaseDriverInfo,
  getPgliteClient,
  isExternalPostgresConfigured,
  resetCorruptedPgliteStorage,
  SqlParam,
  SqlRow,
} from './index.ts';
import {
  CorrectiveActionSyncInput,
  ensureRelationalCohraSchema,
  syncCorrectiveActionsToPostgres,
  syncExposureJobCohraWorksheetsBatchToPostgres,
  upsertExposureHierarchyToPostgres,
} from './relationalCohraSync.ts';
import type {
  ExposureComplexItem,
  ExposureJobItem,
  ExposureUnitItem,
  HarmfulAgentItem,
  HraWorkflowCase,
  JhaFormRecord,
  OrganizationInfo,
  DepartmentItem,
  JobPositionItem,
  JobActivityItem,
  SimilarExposureGroupItem,
  ReferenceValueEntry,
  NioshReferenceTableRecord,
} from '../types.ts';

const SQL_DUMP_FILE = path.join(DATA_DIR, 'petro_hra_schema.sql');

let isInitialized = false;
let initPromise: Promise<{
  success: boolean;
  engine: string;
  storagePath: string;
  tables: string[];
}> | null = null;

export function resetPostgresInitStateForTest(): void {
  isInitialized = false;
  initPromise = null;
}

/**
 * Get the underlying PGlite instance when running in local fallback mode.
 */
export async function getLocalPostgres(): Promise<PGlite> {
  return getPgliteClient();
}

/**
 * Initialize PostgreSQL / PGlite relational tables, normalized COHRA schemas, and BI views.
 */
export function initLocalPostgresDatabase(): Promise<{
  success: boolean;
  engine: string;
  storagePath: string;
  tables: string[];
}> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const driverInfo = getDatabaseDriverInfo();
    console.log(
      `[PostgreSQL Init] Initializing relational tables using ${driverInfo.engine} (${driverInfo.storageLocation})`
    );

    if (!isExternalPostgresConfigured() && !fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (!isExternalPostgresConfigured()) {
      try {
        const pg = getPgliteClient();
        await pg.waitReady;
        await pg.query('SELECT COUNT(attlen)::int AS cnt, COALESCE(SUM(attlen), 0)::int AS s FROM pg_attribute;');
        const allTables = await pg.query<{ tablename: string }>(
          `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;`
        );
        for (const row of allTables.rows) {
          const safeName = row.tablename.replace(/"/g, '""');
          await pg.query(`SELECT COUNT(t.*)::int AS cnt FROM public."${safeName}" AS t;`);
        }
        const factRiskView = await pg.query<{ reg_risk: string | null }>(
          `SELECT to_regclass('public.vw_fact_risk')::text AS reg_risk;`
        );
        if (factRiskView.rows[0]?.reg_risk) {
          await pg.query(`SELECT COUNT(v.*)::int AS cnt FROM vw_fact_risk AS v;`);
        }
      } catch (bootErr) {
        const reason = bootErr instanceof Error ? bootErr.message : String(bootErr);
        console.log(`[PostgreSQL Init] Recovering local PGlite storage (${reason}); rebuilding data/postgres_local...`);
        const recoveredPg = await resetCorruptedPgliteStorage();
        await recoveredPg.waitReady;
      }

      try {
        const pg = getPgliteClient();
        const viewCheck = await pg.query<{ reg_org: string | null; reg_risk: string | null; reg_act: string | null }>(
          "SELECT to_regclass('public.vw_dim_org')::text AS reg_org, to_regclass('public.vw_fact_risk')::text AS reg_risk, to_regclass('public.vw_fact_actions')::text AS reg_act;"
        );
        if (viewCheck.rows[0]?.reg_org) {
          await pg.query('SELECT complex_id FROM vw_dim_org LIMIT 1;');
        }
        if (viewCheck.rows[0]?.reg_risk) {
          await pg.query('SELECT initial_level_rank FROM vw_fact_risk LIMIT 1;');
        }
        if (viewCheck.rows[0]?.reg_act) {
          await pg.query('SELECT status FROM vw_fact_actions LIMIT 1;');
        }
      } catch {
        const pg = getPgliteClient();
        await pg.exec(`
          DROP VIEW IF EXISTS vw_fact_training_courses;
          DROP VIEW IF EXISTS vw_fact_actions;
          DROP VIEW IF EXISTS vw_fact_risk;
          DROP VIEW IF EXISTS vw_dim_org;
        `).catch(() => undefined);
      }
    }

    await executeSql(`
      CREATE TABLE IF NOT EXISTS companies (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT NOT NULL UNIQUE,
        industry_type TEXT NOT NULL,
        description TEXT,
        doc_prefix TEXT NOT NULL,
        is_default BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS departments (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        supervisor TEXT,
        location TEXT,
        employee_count INT DEFAULT 0,
        description TEXT,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        department_id TEXT NOT NULL,
        department_name TEXT NOT NULL,
        title TEXT NOT NULL,
        code TEXT NOT NULL,
        shift_type TEXT DEFAULT 'نوبت‌کاری',
        worker_count INT DEFAULT 1,
        description TEXT,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS activities (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        job_title TEXT NOT NULL,
        department_id TEXT NOT NULL,
        name TEXT NOT NULL,
        task_type TEXT DEFAULT 'روتین',
        seg_id TEXT,
        seg_code TEXT,
        seg_name TEXT,
        frequency TEXT NOT NULL,
        duration_minutes INT DEFAULT 60,
        description TEXT,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE activities ADD COLUMN IF NOT EXISTS task_type TEXT DEFAULT 'روتین';
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS seg_id TEXT;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS seg_code TEXT;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS seg_name TEXT;

      CREATE TABLE IF NOT EXISTS segs (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        department_id TEXT NOT NULL,
        department_name TEXT NOT NULL,
        job_ids JSONB DEFAULT '[]'::jsonb,
        job_titles JSONB DEFAULT '[]'::jsonb,
        member_count INT DEFAULT 1,
        risk_profile JSONB,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS workflow_cases (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        case_number TEXT NOT NULL,
        current_step TEXT NOT NULL,
        status TEXT NOT NULL,
        target_selection JSONB,
        hazard_identification JSONB,
        selected_method JSONB,
        data_and_measurements JSONB,
        risk_calculation JSONB,
        ai_assistance JSONB,
        specialist_approval JSONB,
        action_execution JSONB,
        reassessment JSONB,
        history JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS roles (
        id SERIAL PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        description TEXT,
        allowed_tabs JSONB NOT NULL,
        permissions JSONB NOT NULL,
        is_system BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        department TEXT,
        role_key TEXT NOT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
        failed_login_attempts INT NOT NULL DEFAULT 0,
        locked_until TIMESTAMPTZ,
        last_login_at TIMESTAMPTZ,
        password_changed_at TIMESTAMPTZ,
        all_complexes BOOLEAN NOT NULL DEFAULT FALSE,
        is_dev_account BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_by TEXT
      );

      ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INT NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS all_complexes BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_dev_account BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_by TEXT;

      CREATE TABLE IF NOT EXISTS role_module_permissions (
        role_key TEXT NOT NULL REFERENCES roles(key) ON DELETE CASCADE,
        module_key TEXT NOT NULL,
        access_level INT NOT NULL CHECK (access_level BETWEEN 0 AND 4),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_by TEXT,
        PRIMARY KEY (role_key, module_key)
      );

      CREATE TABLE IF NOT EXISTS user_complex_scopes (
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        complex_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, complex_id)
      );

      CREATE TABLE IF NOT EXISTS user_sessions (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_activity_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ,
        revoked_reason TEXT
      );

      CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value_json JSONB NOT NULL,
        description TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_by TEXT
      );

      CREATE TABLE IF NOT EXISTS harmful_agents (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        category TEXT NOT NULL,
        name TEXT NOT NULL,
        english_name TEXT,
        cas_or_standard TEXT,
        oel_limit TEXT,
        unit TEXT,
        exposure_route TEXT,
        default_causes JSONB DEFAULT '[]'::jsonb,
        default_consequences JSONB DEFAULT '[]'::jsonb,
        default_sop_controls JSONB DEFAULT '[]'::jsonb,
        default_ppe_controls JSONB DEFAULT '[]'::jsonb,
        default_other_controls JSONB DEFAULT '[]'::jsonb,
        default_legal_requirements JSONB DEFAULT '[]'::jsonb,
        default_recommendations JSONB DEFAULT '[]'::jsonb,
        reference_chapter INT DEFAULT 1,
        description TEXT,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS jha_forms (
        id TEXT PRIMARY KEY,
        document_code TEXT NOT NULL,
        organization_id TEXT NOT NULL,
        organization_name TEXT NOT NULL,
        department_id TEXT NOT NULL,
        department_name TEXT NOT NULL,
        job_id TEXT NOT NULL,
        job_title TEXT NOT NULL,
        task_id TEXT,
        task_name TEXT NOT NULL,
        task_type TEXT DEFAULT 'روتین',
        seg_id TEXT,
        seg_code TEXT,
        seg_name TEXT NOT NULL,
        assessor_name TEXT,
        assessment_date TEXT,
        hazards JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS reference_values (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        factor_type TEXT NOT NULL,
        title TEXT NOT NULL,
        action_limit NUMERIC(14, 6),
        oel NUMERIC(14, 6),
        unit TEXT NOT NULL DEFAULT 'm/s²',
        source TEXT NOT NULL DEFAULT '',
        approved_date TEXT NOT NULL DEFAULT '',
        approved_by TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'unverified',
        notes TEXT DEFAULT '',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_reference_values_category ON reference_values (category);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_reference_values_cat_factor ON reference_values (category, factor_type);

      CREATE TABLE IF NOT EXISTS niosh_reference_tables (
        id TEXT PRIMARY KEY,
        table_type TEXT NOT NULL,
        title TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT '',
        approved_date TEXT NOT NULL DEFAULT '',
        approved_by TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'unverified',
        csv_text TEXT NOT NULL DEFAULT '',
        rows_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        notes TEXT DEFAULT '',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await ensureRelationalCohraSchema();

    await executeSql(`
      INSERT INTO companies (id, name, code, industry_type, description, doc_prefix, is_default)
      VALUES
        (
          'ORG-BIPC',
          'پتروشیمی بندر امام خمینی (BIPC)',
          'BIPC',
          'پتروشیمی و پالایشگاه',
          'مجتمع پتروشیمی و پالایشگاهی بندر امام خمینی در منطقه ویژه اقتصادی پتروشیمی بندر ماهشهر شامل واحدهای فرآورش، الفین، آروماتیک، کلرآلکالی، پلی‌اتیلن و سرویس‌های جانبی',
          'BIPC-HRA',
          TRUE
        ),
        (
          'ORG-TEHRAN-REFINERY',
          'شرکت پالایش نفت تهران',
          'TORC',
          'پالایشگاه نفت',
          'پالایشگاه نفت تهران با ظرفیت پالایش ۲۵۰ هزار بشکه در روز شامل واحدهای تقطیر، تبدیل کاتالیستی، ایزومریزاسیون و هیدروتریتینگ',
          'TORC-HRA',
          FALSE
        ),
        (
          'ORG-KSC-STEEL',
          'شرکت فولاد خوزستان',
          'KSC',
          'فولاد و متالورژی',
          'مجتمع بزرگ تولید شمش، اسلب و بیلت فولادی شامل واحدهای احیای مستقیم مگامدول، کوره‌های قوس الکتریکی و ریخته‌گری مداوم',
          'KSC-HRA',
          FALSE
        ),
        (
          'ORG-PARS-PETRO',
          'شرکت پتروشیمی پارس',
          'PARS',
          'پتروشیمی و گاز',
          'مجتمع پتروشیمی عسلویه شامل واحدهای استحصال اتان، اتیل‌بنزن، استایرن منومر و پلی‌استایرن',
          'PARS-HRA',
          FALSE
        ),
        (
          'ORG-AUTO-IKCO',
          'گروه خودروسازی صنعتی',
          'AUTO',
          'صنایع خودروسازی و قطعه‌سازی',
          'خطوط پرس سنگین، رباتیک بدنه، رنگ الکترواستاتیک و مونتاژ نهایی خودرو',
          'AUTO-HRA',
          FALSE
        )
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        is_default = EXCLUDED.is_default;
    `);

    try {
      const schemaDump = `
-- =========================================================================
-- PetroHRA PostgreSQL Relational Database Schema Dump
-- Driver: ${driverInfo.engine}
-- Target Location: ${driverInfo.storageLocation}
-- Generated: ${new Date().toISOString()}
-- =========================================================================

SELECT * FROM companies;
SELECT * FROM departments;
SELECT * FROM jobs;
SELECT * FROM segs;
SELECT * FROM workflow_cases;
SELECT * FROM corrective_actions;
SELECT * FROM exposure_complexes;
SELECT * FROM exposure_units;
SELECT * FROM exposure_jobs;
SELECT * FROM exposure_job_activities;
SELECT * FROM exposure_activity_exposures;
SELECT * FROM risk_levels;
SELECT * FROM risk_assessments;
SELECT * FROM risk_factor_results;
SELECT * FROM reference_values;
SELECT * FROM niosh_reference_tables;
SELECT * FROM vw_dim_org;
SELECT * FROM vw_fact_risk;
SELECT * FROM vw_fact_actions;
SELECT * FROM vw_fact_training_courses;
SELECT * FROM vw_dim_date;
`;
      if (fs.existsSync(DATA_DIR)) {
        fs.writeFileSync(SQL_DUMP_FILE, schemaDump.trim(), 'utf-8');
      }
    } catch {
      // Non-critical diagnostic dump write failure ignored
    }

    isInitialized = true;
    await checkpointDatabase();
    console.log('[PostgreSQL Init] Relational schema, normalized risk tables, and BI views ready.');

    return {
      success: true,
      engine: driverInfo.engine,
      storagePath: driverInfo.storageLocation || POSTGRES_LOCAL_DIR,
      tables: [
        'companies',
        'departments',
        'jobs',
        'activities',
        'segs',
        'workflow_cases',
        'corrective_actions',
        'roles',
        'users',
        'harmful_agents',
        'jha_forms',
        'reference_values',
        'niosh_reference_tables',
        'exposure_complexes',
        'exposure_units',
        'exposure_jobs',
        'exposure_job_activities',
        'exposure_activity_exposures',
        'risk_levels',
        'risk_assessments',
        'risk_factor_results',
        'dim_date',
      ],
    };
  })().catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

/**
 * Execute raw SQL query against the active PostgreSQL/PGlite engine.
 */
export async function queryLocalPostgres<T extends SqlRow = SqlRow>(
  sql: string,
  params: ReadonlyArray<SqlParam> = []
): Promise<T[]> {
  return executeSql<T>(sql, params);
}

export async function getLocalPostgresCompanies(): Promise<SqlRow[]> {
  return queryLocalPostgres(`SELECT * FROM companies ORDER BY is_default DESC, name ASC;`);
}

export async function upsertLocalPostgresCompany(company: {
  id: string;
  name: string;
  code: string;
  industry_type: string;
  description?: string;
  doc_prefix?: string;
  is_default?: boolean;
}): Promise<SqlRow | undefined> {
  if (company.is_default) {
    await executeSql(`UPDATE companies SET is_default = FALSE;`);
  }
  const rows = await executeSql(
    `
    INSERT INTO companies (id, name, code, industry_type, description, doc_prefix, is_default)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      code = EXCLUDED.code,
      industry_type = EXCLUDED.industry_type,
      description = EXCLUDED.description,
      doc_prefix = EXCLUDED.doc_prefix,
      is_default = EXCLUDED.is_default
    RETURNING *;
    `,
    [
      company.id,
      company.name,
      company.code,
      company.industry_type,
      company.description || '',
      company.doc_prefix || company.code,
      company.is_default ?? false,
    ]
  );
  return rows[0];
}

export interface SyncJsonPayload {
  organizations: OrganizationInfo[];
  departments: DepartmentItem[];
  jobs: JobPositionItem[];
  activities: JobActivityItem[];
  segs: SimilarExposureGroupItem[];
  workflowCases: HraWorkflowCase[];
  correctiveActions: CorrectiveActionSyncInput[];
  roles: Array<{ key: string }>;
  users: Array<{ username: string }>;
  harmfulAgents?: HarmfulAgentItem[];
  jhaForms?: JhaFormRecord[];
  exposureComplexes?: ExposureComplexItem[];
  exposureUnits?: ExposureUnitItem[];
  exposureJobs?: ExposureJobItem[];
  referenceValues?: ReferenceValueEntry[];
  nioshReferenceTables?: NioshReferenceTableRecord[];
}

let syncQueue: Promise<void> = Promise.resolve();

export async function waitForPendingPostgresSync(): Promise<void> {
  if (initPromise) {
    await initPromise.catch(() => undefined);
  }
  await syncQueue.catch(() => undefined);
}

/**
 * Sync in-memory / JSON database changes into relational PostgreSQL / PGlite tables.
 * Serialized to prevent concurrent writes against PGlite.
 */
export function syncJsonToLocalPostgres(jsonData: SyncJsonPayload): Promise<void> {
  const run = syncQueue.then(() => executeSyncJsonToLocalPostgres(jsonData));
  syncQueue = run.catch(() => undefined);
  return run;
}

async function executeSyncJsonToLocalPostgres(jsonData: SyncJsonPayload): Promise<void> {
  if (!isInitialized) {
    await initLocalPostgresDatabase();
  }

  try {
    const seedManifestPath = path.join(DATA_DIR, 'seed', 'manifest.json');
    if (fs.existsSync(seedManifestPath)) {
      const emptyCheck = await executeSql<{ rfr: number }>(`
        SELECT COUNT(*)::int AS rfr FROM risk_factor_results;
      `).catch(() => [{ rfr: 0 }]);
      if (Number(emptyCheck[0]?.rfr ?? 0) === 0) {
        console.log(
          '[PostgreSQL Auto-Seed] Empty database detected; restoring compressed snapshot from data/seed...'
        );
        const { seedDatabaseFromCompressedFiles } = await import('./seedRestore.ts');
        const report = await seedDatabaseFromCompressedFiles({
          seedDir: path.join(DATA_DIR, 'seed'),
        });
        console.log(
          `[PostgreSQL Auto-Seed] Restored ${report.totalRowsRestored} rows across ${report.tablesRestored} tables in ${report.durationMs} ms.`
        );
        // The compressed seed snapshot already contains all authoritative relational tables;
        // skip redundant JSON re-upsert to speed up cold startup and avoid stale overwrites.
        return;
      }
    }

    for (const org of jsonData.organizations || []) {
      await executeSql(
        `
        INSERT INTO companies (id, name, code, industry_type, description, doc_prefix, is_default)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description;
        `,
        [
          org.id,
          org.name,
          org.code || org.id,
          org.industryType || 'پتروشیمی و پالایشگاه',
          org.description || '',
          org.docPrefix || org.code || 'BIPC-HRA',
          org.id === 'ORG-BIPC',
        ]
      );
    }

    for (const dep of jsonData.departments || []) {
      await executeSql(
        `
        INSERT INTO departments (id, company_id, name, code, supervisor, location, employee_count, description)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          supervisor = EXCLUDED.supervisor,
          employee_count = EXCLUDED.employee_count;
        `,
        [
          dep.id,
          dep.organizationId || 'ORG-BIPC',
          dep.name,
          dep.code,
          dep.supervisor,
          dep.location,
          dep.employeeCount || 0,
          dep.description || '',
        ]
      );
    }

    for (const job of jsonData.jobs || []) {
      await executeSql(
        `
        INSERT INTO jobs (id, company_id, department_id, department_name, title, code, shift_type, worker_count, description)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          worker_count = EXCLUDED.worker_count;
        `,
        [
          job.id,
          'ORG-BIPC',
          job.departmentId,
          job.departmentName,
          job.title,
          job.code,
          job.shiftType || 'نوبت‌کاری',
          job.workerCount || 1,
          job.description || '',
        ]
      );
    }

    for (const seg of jsonData.segs || []) {
      await executeSql(
        `
        INSERT INTO segs (id, company_id, code, name, department_id, department_name, job_ids, job_titles, member_count, risk_profile)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          member_count = EXCLUDED.member_count,
          risk_profile = EXCLUDED.risk_profile;
        `,
        [
          seg.id,
          'ORG-BIPC',
          seg.code,
          seg.name,
          seg.departmentId,
          seg.departmentName,
          JSON.stringify(seg.jobIds || []),
          JSON.stringify(seg.jobTitles || []),
          seg.memberCount || 1,
          JSON.stringify(seg.identifiedHazards || []),
        ]
      );
    }

    for (const wc of jsonData.workflowCases || []) {
      await executeSql(
        `
        INSERT INTO workflow_cases (
          id, company_id, case_number, current_step, status,
          target_selection, hazard_identification, selected_method,
          data_and_measurements, risk_calculation, ai_assistance,
          specialist_approval, action_execution, reassessment, history
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
        ON CONFLICT (id) DO UPDATE SET
          current_step = EXCLUDED.current_step,
          status = EXCLUDED.status,
          risk_calculation = EXCLUDED.risk_calculation,
          ai_assistance = EXCLUDED.ai_assistance,
          updated_at = CURRENT_TIMESTAMP;
        `,
        [
          wc.id,
          wc.organization?.orgId || 'ORG-BIPC',
          wc.caseNumber,
          wc.currentStep,
          wc.status,
          JSON.stringify(wc.organization || {}),
          JSON.stringify(wc.identifiedHazards || {}),
          JSON.stringify(wc.selectedMethod || {}),
          JSON.stringify(wc.dataAndMeasurements || {}),
          JSON.stringify(wc.riskCalculation || {}),
          JSON.stringify(wc.aiAssistance || {}),
          JSON.stringify(wc.specialistApproval || {}),
          JSON.stringify(wc.actionExecution || {}),
          JSON.stringify(wc.reassessment || {}),
          JSON.stringify(wc.history || []),
        ]
      );
    }

    for (const ag of jsonData.harmfulAgents || []) {
      await executeSql(
        `
        INSERT INTO harmful_agents (
          id, code, category, name, english_name, cas_or_standard, oel_limit, unit, exposure_route,
          default_causes, default_consequences, default_sop_controls, default_ppe_controls,
          default_other_controls, default_legal_requirements, default_recommendations,
          reference_chapter, description
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          category = EXCLUDED.category,
          oel_limit = EXCLUDED.oel_limit,
          default_causes = EXCLUDED.default_causes,
          default_consequences = EXCLUDED.default_consequences,
          default_recommendations = EXCLUDED.default_recommendations,
          updated_at = CURRENT_TIMESTAMP;
        `,
        [
          ag.id,
          ag.code,
          ag.category,
          ag.name,
          ag.englishName || '',
          ag.casOrStandard || '',
          ag.oelLimit || '',
          ag.unit || '',
          ag.exposureRoute || '',
          JSON.stringify(ag.defaultCauses || []),
          JSON.stringify(ag.defaultConsequences || []),
          JSON.stringify(ag.defaultSopControls || []),
          JSON.stringify(ag.defaultPpeControls || []),
          JSON.stringify(ag.defaultOtherControls || []),
          JSON.stringify(ag.defaultLegalRequirements || []),
          JSON.stringify(ag.defaultRecommendations || []),
          ag.referenceChapter || 1,
          ag.description || '',
        ]
      );
    }

    for (const jf of jsonData.jhaForms || []) {
      await executeSql(
        `
        INSERT INTO jha_forms (
          id, document_code, organization_id, organization_name, department_id, department_name,
          job_id, job_title, task_id, task_name, task_type, seg_id, seg_code, seg_name,
          assessor_name, assessment_date, hazards
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
        ON CONFLICT (id) DO UPDATE SET
          task_name = EXCLUDED.task_name,
          task_type = EXCLUDED.task_type,
          seg_id = EXCLUDED.seg_id,
          seg_code = EXCLUDED.seg_code,
          seg_name = EXCLUDED.seg_name,
          hazards = EXCLUDED.hazards,
          updated_at = CURRENT_TIMESTAMP;
        `,
        [
          jf.id,
          jf.documentCode,
          jf.organizationId,
          jf.organizationName,
          jf.departmentId,
          jf.departmentName,
          jf.jobId,
          jf.jobTitle,
          jf.taskId || '',
          jf.taskName,
          jf.taskType || 'روتین',
          jf.segId || '',
          jf.segCode || '',
          jf.segName,
          jf.assessorName || '',
          jf.assessmentDate || '',
          JSON.stringify(jf.hazards || []),
        ]
      );
    }

    if (
      (jsonData.exposureComplexes && jsonData.exposureComplexes.length > 0) ||
      (jsonData.exposureUnits && jsonData.exposureUnits.length > 0) ||
      (jsonData.exposureJobs && jsonData.exposureJobs.length > 0)
    ) {
      await upsertExposureHierarchyToPostgres({
        complexes: jsonData.exposureComplexes || [],
        units: jsonData.exposureUnits || [],
        jobs: jsonData.exposureJobs || [],
        pruneMissing: true,
      });
      await syncExposureJobCohraWorksheetsBatchToPostgres({
        complexes: jsonData.exposureComplexes || [],
        units: jsonData.exposureUnits || [],
        jobs: jsonData.exposureJobs || [],
        skipExistingJobs: true,
      });
    }

    if (jsonData.correctiveActions && jsonData.correctiveActions.length > 0) {
      await syncCorrectiveActionsToPostgres(jsonData.correctiveActions);
    }

    for (const rv of jsonData.referenceValues || []) {
      await executeSql(
        `
        INSERT INTO reference_values (
          id, category, factor_type, title, action_limit, oel, unit,
          source, approved_date, approved_by, status, notes, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        ON CONFLICT (id) DO UPDATE SET
          category = EXCLUDED.category,
          factor_type = EXCLUDED.factor_type,
          title = EXCLUDED.title,
          action_limit = EXCLUDED.action_limit,
          oel = EXCLUDED.oel,
          unit = EXCLUDED.unit,
          source = EXCLUDED.source,
          approved_date = EXCLUDED.approved_date,
          approved_by = EXCLUDED.approved_by,
          status = EXCLUDED.status,
          notes = EXCLUDED.notes,
          updated_at = EXCLUDED.updated_at;
        `,
        [
          rv.id,
          rv.category,
          rv.factorType,
          rv.title,
          rv.actionLimit,
          rv.oel,
          rv.unit || 'm/s²',
          rv.source || '',
          rv.approvedDate || '',
          rv.approvedBy || '',
          rv.status || 'unverified',
          rv.notes || '',
          rv.createdAt || new Date().toISOString(),
          rv.updatedAt || new Date().toISOString(),
        ]
      );
    }

    for (const nt of jsonData.nioshReferenceTables || []) {
      await executeSql(
        `
        INSERT INTO niosh_reference_tables (
          id, table_type, title, source, approved_date, approved_by, status, csv_text, rows_json, notes, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12)
        ON CONFLICT (id) DO UPDATE SET
          table_type = EXCLUDED.table_type,
          title = EXCLUDED.title,
          source = EXCLUDED.source,
          approved_date = EXCLUDED.approved_date,
          approved_by = EXCLUDED.approved_by,
          status = EXCLUDED.status,
          csv_text = EXCLUDED.csv_text,
          rows_json = EXCLUDED.rows_json,
          notes = EXCLUDED.notes,
          updated_at = EXCLUDED.updated_at;
        `,
        [
          nt.id,
          nt.tableType,
          nt.title,
          nt.source || '',
          nt.approvedDate || '',
          nt.approvedBy || '',
          nt.status || 'unverified',
          nt.csvText || '',
          JSON.stringify(nt.rows || []),
          nt.notes || '',
          nt.createdAt || new Date().toISOString(),
          nt.updatedAt || new Date().toISOString(),
        ]
      );
    }
  } catch (err) {
    console.warn('[PostgreSQL Sync Warning] Sync error occurred:', err);
  }
}
