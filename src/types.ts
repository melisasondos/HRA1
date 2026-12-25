export type ActiveTab = 
  | 'dashboard'
  | 'hra-flowchart'
  | 'corrective-actions'
  | 'petrochem-cohra'
  | 'ergonomics'
  | 'chemical'
  | 'physical'
  | 'occupational-health'
  | 'ai-modules'
  | 'encyclopedia'
  | 'psychosocial'
  | 'biological'
  | 'comprehensive'
  | 'analytics'
  | 'user-management'
  | 'rag-assistant'
  | 'harmful-agents'
  | 'jha-analysis'
  | 'job-exposure-management';

export interface RoleDefinition {
  id?: number;
  key: string;
  title: string;
  description?: string;
  allowedTabs: string[]; // List of ActiveTab IDs allowed for this role
  permissions: string[];
  modulePermissions?: Record<string, number>;
  isSystem?: boolean;
}

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  email?: string;
  phone?: string;
  department?: string;
  roleKey: string;
  roleTitle: string;
  allowedTabs: string[];
  permissions: string[];
  modulePermissions?: Record<string, number>;
  allComplexes?: boolean;
  complexIds?: string[];
  mustChangePassword?: boolean;
  isDevAccount?: boolean;
  devDefaultAdminActive?: boolean;
  idleTimeoutMinutes?: number;
  lastLoginAt?: string | null;
  isAdmin: boolean;
}

export interface UserAccount {
  id: number;
  username: string;
  fullName: string;
  email?: string;
  phone?: string;
  department?: string;
  roleKey: string;
  roleTitle?: string;
  isActive: boolean;
  allComplexes?: boolean;
  complexIds?: string[];
  mustChangePassword?: boolean;
  isDevAccount?: boolean;
  failedLoginAttempts?: number;
  lockedUntil?: string | null;
  isLocked?: boolean;
  lastLoginAt?: string | null;
  passwordChangedAt?: string | null;
  createdAt?: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
  lastLogin?: string;
}

export type HazardCategory = 'chemical' | 'physical' | 'ergonomic' | 'biological' | 'psychosocial' | 'comprehensive';

export type AlarpStatus = 'غیرقابل تحمل' | 'محدوده ALARP' | 'قابل تحمل' | 'پذیرفتنی';

export interface AssessmentRecord {
  id: string;
  workerId?: string;
  workerName?: string;
  createdAt: string;
  unit: string;
  jobTitle: string;
  taskName: string;
  assessorName?: string;
  assessorId?: string;
  methodName: string;
  chapterNumber: number;
  outsideBook?: boolean;
  hazardCategory: HazardCategory;
  inputs: Record<string, any>;
  results: {
    score: string | number;
    riskLevel: string;
    actionPriority: string;
    recommendedControls: string[];
    details?: string;
  };
  alarpStatus: AlarpStatus;
}

export interface WorkerRecord {
  id: string;
  nationalCode: string;
  name: string;
  unit: string;
  jobTitle: string;
  jobDescription?: string;
  hireDate: string;
  phone: string;
  email: string;
  age: number;
  workYears: number;
  audiogramLeft: number[];
  audiogramRight: number[];
  spirometry: {
    fvc: number;
    fev1: number;
    ratio: number;
  };
  biologicalMonitoring: {
    chemical: string;
    biomarker: string;
    value: string;
    status: 'نرمال' | 'هشدار' | 'بحرانی';
  };
  fitnessStatus: 'مناسب برای کار (Fit)' | 'مشروط با محدودیت شغلی' | 'نامناسب برای کار موقت (Unfit)';
  examDate: string;
}

export type ControlHierarchyType =
  | 'حذف خطر (Elimination)'
  | 'جایگزینی (Substitution)'
  | 'کنترل‌های مهندسی و فنی (Engineering)'
  | 'کنترل‌های مدیریتی و اجرایی (Administrative)'
  | 'تجهیزات حفاظت فردی (PPE)'
  | 'پایش و اندازه‌گیری (Monitoring)';

export type ControlHierarchyCode =
  | 'eliminate'
  | 'substitute'
  | 'engineering'
  | 'administrative'
  | 'ppe'
  | 'monitoring';

export type CorrectiveActionScopeType = 'job' | 'unit' | 'complex';

export type CorrectiveActionStatusCode =
  | 'proposed'
  | 'approved'
  | 'in_progress'
  | 'done'
  | 'rejected';

export type NormalizedActionStatus = 'open' | 'in_progress' | 'done' | 'overdue';

export interface ControlRuleRecord {
  id: number;
  code: string;
  title: string;
  conditionJson: Record<string, unknown>;
  messageFa: string;
  kind: 'requirement' | 'restriction';
  appliesTo: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ControlRuleViolation {
  ruleId?: number;
  ruleCode: string;
  ruleTitle: string;
  kind: 'requirement' | 'restriction';
  appliesTo: string;
  factorResultId?: number | null;
  factorName?: string | null;
  messageFa: string;
  blocking: boolean;
}

export interface ActionRiskLinkRecord {
  id?: number;
  actionId: string;
  factorResultId: number | null;
  jobId: string | null;
  jobTitle?: string | null;
  unitName?: string | null;
  complexId?: string | null;
  complexName?: string | null;
  factorName?: string | null;
  category?: string | null;
  initialScore?: number | null;
  initialLevelRank?: number | null;
  note?: string;
  createdAt?: string;
}

export interface ResidualRiskRecord {
  id?: number;
  actionId: string;
  factorResultId: number | null;
  er: number;
  hr: number;
  score: number;
  levelRank: 1 | 2 | 3 | 4 | 5;
  levelLabelFa?: string;
  alarpWarning: boolean;
  alarpWarningMessage?: string | null;
  measuredAt: string;
  source: 'expert' | 'measurement';
  notes?: string;
  createdAt?: string;
}

export interface AuditLogRecord {
  id: number;
  entity: string;
  entityId: string;
  action: string;
  fieldName?: string | null;
  actorRole: string;
  actorUserId?: number | null;
  actorUsername?: string | null;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown> | null;
  reason?: string | null;
  origin: 'human' | 'llm' | 'system';
  batchId?: string | null;
  createdAt: string;
}

export interface CorrectiveActionItem {
  id: string;
  chapterNumber: number;
  chapterTitle: string;
  hazardCategory: HazardCategory;
  hazardSource: string;
  controlLevel: ControlHierarchyType | string;
  controlLevelCode?: ControlHierarchyCode;
  scopeType?: CorrectiveActionScopeType;
  scopeId?: string | null;
  scopeLabel?: string | null;
  title: string;
  description: string;
  responsibleParty: string;
  responsibleRole?: string;
  responsibleRoleLabel?: string;
  targetTimeline: string;
  dueDateAuto?: string | null;
  estimatedCost: 'پایین (OPEX)' | 'متوسط (سرمایه‌ای محدود)' | 'بالا (CAPEX)' | string;
  riskReductionPercent: number;
  alarpImpact: string;
  status:
    | 'برنامه‌ریزی‌شده'
    | 'در حال اجرا'
    | 'تکمیل‌شده'
    | 'نیاز به تأیید بودجه'
    | 'پیشنهادی'
    | 'تأییدشده'
    | 'انجام‌شده'
    | 'تأییدنشده'
    | string;
  statusCode?: CorrectiveActionStatusCode;
  approvedByRole?: string | null;
  approvedAt?: string | null;
  referenceStandard: string;
  initialRiskScore?: string;
  residualRiskScore?: string;
  disproportionFactor?: string; // Gross Disproportion Ratio
  aiRationale?: string; // AI Decision-support justification
  sourceAssessmentId?: string;
  jobId?: string;
  factorResultId?: number;
  dueDate?: string;
  completedAt?: string;
  annualCostSavingEstimate?: string;
  dalySaved?: string;
  isDemo?: boolean;
  links?: ActionRiskLinkRecord[];
  residualRisks?: ResidualRiskRecord[];
  ruleViolations?: ControlRuleViolation[];
  createdAt?: string;
  updatedAt?: string;
}

export interface RiskMapCellCount {
  high: number;
  total: number;
}

export interface RiskMapUnitRow {
  unitId: string;
  unitName: string;
  complexId: string;
  complexName: string;
  totalJobs: number;
  assessedJobs: number;
  hasAssessments: boolean;
  categories: Record<FiveHazardCategory, RiskMapCellCount>;
  totalHigh: number;
  totalFactors: number;
}

export interface RiskMapComplexGroup {
  complexId: string;
  complexName: string;
  themeColor: string;
  totalUnits: number;
  assessedUnitsCount: number;
  unassessedUnitsCount: number;
  totalJobs: number;
  assessedJobs: number;
  hasAssessments: boolean;
  categories: Record<FiveHazardCategory, RiskMapCellCount>;
  totalHigh: number;
  totalFactors: number;
  units: RiskMapUnitRow[];
}

export interface RiskMapResponse {
  complexes: RiskMapComplexGroup[];
  summary: {
    totalComplexes: number;
    totalUnits: number;
    assessedUnitsCount: number;
    unassessedUnitsCount: number;
    totalJobs: number;
    assessedJobs: number;
    totalRiskRows: number;
    totalHighRows: number;
    unmappedCategoriesCount: number;
    queryDurationMs: number;
  };
}

export interface RiskRowListItem {
  factorResultId: number;
  jobId: string;
  jobTitle: string;
  unitId: string;
  unitName: string;
  complexId: string;
  complexName: string;
  category: FiveHazardCategory;
  categoryLabelFa: string;
  factorKey: string;
  factorName: string;
  initialEr: number | null;
  initialHr: number | null;
  initialScore: number | null;
  initialLevelRank: 1 | 2 | 3 | 4 | 5 | null;
  initialLevelFa: string;
  levelSource?: RiskLevelSource | null;
  levelBasis?: string | null;
  workerCount: number;
  measuredValue: number | null;
  measuredText: string | null;
  oel: number | null;
  unitOfMeasure: string | null;
  exposureToOelRatio: number | null;
  hasAction: boolean;
  actionsCount: number;
  latestActionStatusCode: CorrectiveActionStatusCode | null;
  mcdmScore?: number | null;
}

export type TopPriorityMethod = 'mcdm' | 'simple';

export interface TopPriorityRiskResponse {
  items: RiskRowListItem[];
  sortCriteriaLabel: string;
  method?: TopPriorityMethod;
}

export type McdmCriterionKey =
  | 'riskReduction'
  | 'hierarchy'
  | 'coverage'
  | 'feasibility'
  | 'speed'
  | 'cost';

export type McdmMethod = 'wsm' | 'topsis';

export type SuggestionSourceType = 'library' | 'rule' | 'profile' | 'book';

export type SuggestionReferenceStatus = 'verified' | 'not_found' | 'not_applicable';

export interface McdmWeightsConfig {
  weights: Record<McdmCriterionKey, number>;
  labels: Record<McdmCriterionKey, string>;
  directions: Record<McdmCriterionKey, 'benefit' | 'cost'>;
  updatedAt: string | null;
  updatedByRole: string | null;
}

export type ControlActionLibraryStatus = 'active' | 'draft' | 'inactive';

export interface ControlActionAgentRecord {
  key: string;
  category: FiveHazardCategory;
  canonicalName: string;
  aliases: string[];
}

export interface ControlActionLibraryItem {
  id: number;
  category: FiveHazardCategory;
  agentKey: string | null;
  agentCanonicalName?: string | null;
  factorKey: string | null;
  factorName: string | null;
  title: string;
  description: string;
  controlLevelCode: ControlHierarchyCode;
  controlLevelLabelFa: string;
  suggestedScopeType: CorrectiveActionScopeType;
  erReduction: number;
  hrReduction: number;
  feasibility: number;
  speed: number;
  relativeCost: number;
  referenceChapter: number | null;
  referenceChunkId: number | null;
  status: ControlActionLibraryStatus;
  updatedByRole: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlActionLibraryInput {
  category: FiveHazardCategory;
  agentKey?: string | null;
  factorKey?: string | null;
  factorName?: string | null;
  title: string;
  description: string;
  controlLevelCode: ControlHierarchyCode;
  suggestedScopeType?: CorrectiveActionScopeType;
  erReduction?: number;
  hrReduction?: number;
  feasibility?: number;
  speed?: number;
  relativeCost?: number;
  referenceChapter?: number | null;
  referenceChunkId?: number | null;
  status?: ControlActionLibraryStatus;
}

export interface ControlLevelReductionDefaultItem {
  controlLevelCode: ControlHierarchyCode;
  labelFa: string;
  sortOrder: number;
  erReduction: number;
  hrReduction: number;
  feasibility: number;
  speed: number;
  relativeCost: number;
  updatedByRole: string | null;
  updatedAt: string | null;
}

export interface ActionSuggestionCandidate {
  id: number | string;
  targetType: 'risk_row' | 'agent_group';
  factorResultId: number | null;
  title: string;
  description: string;
  controlLevelCode: ControlHierarchyCode;
  controlLevelLabelFa: string;
  suggestedScopeType: CorrectiveActionScopeType;
  sourceType: SuggestionSourceType;
  sourceLabelFa: string;
  chunkId: number | null;
  chapterNumber: number | null;
  referenceStatus: SuggestionReferenceStatus;
  erReduction: number;
  hrReduction: number;
  feasibility: number;
  speed: number;
  relativeCost: number;
  coverageCount: number;
  rationale: string;
  ruleWarnings: string[];
  forbiddenByRules: boolean;
  createdAt?: string;
}

export interface RagRetrievedChunkPreview {
  id: number;
  chapterNumber: number;
  chapterTitle: string;
  sectionPath: string | null;
  sectionTitle?: string | null;
  label: string | null;
  score: number;
  contentPreview: string;
}

export interface SuggestionsGenerationResponse {
  targetType: 'risk_row' | 'agent_group';
  targetKey: string;
  items: ActionSuggestionCandidate[];
  retrievedChunksPreview: RagRetrievedChunkPreview[];
  ragQuery: string;
  llmStatus: 'offline';
  fallbackNotice: null;
  cached: boolean;
  generatedAt: string;
  modelVersion: string | null;
  rateLimitRemaining?: number;
}

export interface McdmCriterionContribution {
  key: McdmCriterionKey;
  labelFa: string;
  direction: 'benefit' | 'cost';
  rawValue: number;
  normalizedValue: number;
  weight: number;
  weightedContribution: number;
}

export interface McdmRankedCandidate {
  candidate: ActionSuggestionCandidate;
  rank: number;
  score: number;
  initialEr: number;
  initialHr: number;
  initialScore: number;
  predictedResidualEr: number;
  predictedResidualHr: number;
  predictedResidualScore: number;
  predictedResidualLevelFa: string;
  expectedRiskReduction: number;
  alarpWarning: boolean;
  complementaryActionHint: string | null;
  criterionContributions: McdmCriterionContribution[];
}

export interface McdmRankingResponse {
  method: McdmMethod;
  weights: Record<McdmCriterionKey, number>;
  labels: Record<McdmCriterionKey, string>;
  directions: Record<McdmCriterionKey, 'benefit' | 'cost'>;
  rankedItems: McdmRankedCandidate[];
}

export interface AgentRiskGroupSummary {
  factorName: string;
  category: FiveHazardCategory;
  categoryLabelFa: string;
  totalCount: number;
  highCount: number;
  moderateCount: number;
  hasAction: boolean;
  actionsCount: number;
}

export interface AgentGroupsResponse {
  groups: AgentRiskGroupSummary[];
  totalGroups: number;
  totalMatchingRows: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AgentGroupRowsResponse {
  factorName: string;
  category: FiveHazardCategory;
  rows: RiskRowListItem[];
  totalRows: number;
  page: number;
  pageSize: number;
  totalPages: number;
  suggestedScope: {
    scopeType: CorrectiveActionScopeType;
    scopeId: string | null;
    scopeLabel: string | null;
  };
}

export interface RiskRowPassportControlItem {
  activityTitle: string;
  taskType: string;
  durationText: string | null;
  existingControls: string | null;
  requiredControls: string | null;
  evaluationText: string | null;
}

export interface RiskRowDetailResponse {
  riskRow: RiskRowListItem & {
    al: number | null;
    shiftHours: string | null;
    segCode: string;
    exposureDurationText: string | null;
    hazardCode: string | null;
    hazardGroup: string | null;
    consequence: string | null;
    recommendedControls: string | null;
    existingControlsFromJob: string | null;
  };
  passportControls: RiskRowPassportControlItem[];
  ruleEvaluation: {
    violations: ControlRuleViolation[];
    applicableRules: ControlRuleRecord[];
  };
  linkedActions: CorrectiveActionItem[];
}


// =========================================================================
// ORGANIZATIONAL HIERARCHY & FLOWCHART DOMAIN MODELS
// =========================================================================

export interface OrganizationInfo {
  id: string;
  name: string;
  code: string;
  industryType?: string;
  description: string;
  docPrefix?: string;
  isDefault?: boolean;
  logo?: string;
  hsePolicy?: string;
}

export interface DepartmentItem {
  id: string;
  organizationId: string;
  name: string;
  code: string;
  supervisor: string;
  location: string;
  employeeCount: number;
  description?: string;
  createdAt: string;
}

export interface JobPositionItem {
  id: string;
  departmentId: string;
  departmentName: string;
  title: string;
  code: string;
  shiftType: string;
  workerCount: number;
  description?: string;
  createdAt: string;
}

export interface JobActivityItem {
  id: string;
  jobId: string;
  jobTitle: string;
  departmentId: string;
  name: string;
  taskType?: 'روتین' | 'غیرروتین' | 'اضطراری';
  segId?: string;
  segCode?: string;
  segName?: string;
  frequency: 'مداوم' | 'روزانه' | 'هفتگی' | 'دوره‌ای / تعمیراتی';
  durationMinutes: number;
  description?: string;
  createdAt: string;
}

export interface SimilarExposureGroupItem {
  id: string;
  code: string;
  name: string;
  departmentId: string;
  departmentName: string;
  jobIds: string[];
  jobTitles: string[];
  memberCount: number;
  identifiedHazards: string[];
  description: string;
  createdAt: string;
}

export type HraFlowchartStepKey =
  | 'step1_org_definition'        // تعریف سازمان، واحد و شغل
  | 'step2_activities_seg'        // ثبت فعالیت‌ها و گروه‌های دارای مواجهه مشابه (SEG)
  | 'step3_hazard_identification' // شناسایی عوامل زیان‌آور
  | 'step4_method_selection'      // انتخاب روش ارزیابی مناسب
  | 'step5_data_measurement'      // ثبت داده‌ها، اندازه‌گیری‌ها و کنترل‌های موجود
  | 'step6_data_completeness'     // داده‌های لازم کامل است؟ (بله / خیر)
  | 'step6_missing_action'        // تعیین اطلاعات یا اندازه‌گیری موردنیاز (در صورت خیر)
  | 'step7_risk_calculation'      // محاسبه و تعیین سطح ریسک طبق روش
  | 'step8_risk_acceptability'    // کنترل مؤثر و ریسک قابل قبول است؟ (بله / خیر)
  | 'step9_periodic_monitoring'   // بستن اقدام و برنامه‌ریزی پایش دوره‌ای (در صورت بله)
  | 'step10_ai_recommendation'    // پیشنهاد اقدامات کنترلی با کمک هوش مصنوعی (در صورت خیر)
  | 'step11_specialist_review'    // بررسی و تأیید کارشناس بهداشت حرفه‌ای
  | 'step12_action_assignment'    // تعیین مسئول، مهلت و ثبت اجرای اقدام
  | 'step13_reassessment';        // ارزیابی مجدد و بررسی اثربخشی

export interface HraWorkflowCase {
  id: string;
  caseNumber: string;
  title: string;
  currentStep: HraFlowchartStepKey;
  status: 'active' | 'need_data' | 'need_controls' | 'in_execution' | 'closed_monitored';
  
  // 1. تعریف سازمان، واحد و شغل
  organization: {
    orgId: string;
    orgName: string;
    departmentId: string;
    departmentName: string;
    jobId: string;
    jobTitle: string;
    shiftType?: string;
    workersCount?: number;
  };

  // 2. فعالیت‌ها و گروه‌های مواجهه مشابه (SEG)
  activitiesAndSeg: {
    activityId?: string;
    activityName: string;
    segId?: string;
    segCode: string;
    segName: string;
    similarExposedWorkers: number;
    routineness: 'روتین' | 'غیرروتین / تعمیراتی';
  };

  // 3. شناسایی عوامل زیان‌آور
  identifiedHazards: {
    category: HazardCategory;
    hazardName: string;
    hazardSources: string;
    exposureRoute: string;
  };

  // 4. انتخاب روش ارزیابی مناسب
  selectedMethod: {
    methodId: string;
    methodName: string;
    referenceChapter: number;
    chapterTitle: string;
    evaluationStandard: string;
  };

  // 5. ثبت داده‌ها، اندازه‌گیری‌ها و کنترل‌های موجود
  dataAndMeasurements: {
    measuredValue: string;
    unit: string;
    oelStandardLimit: string;
    measurementDevice?: string;
    measurementDate?: string;
    existingControls: string[];
    controlEffectivenessScore: number; // 0 to 100%
  };

  // 6. بررسی کامل بودن داده‌ها
  dataCompleteness: {
    isComplete: boolean;
    missingDetails?: string;
    requiredSamplingPlan?: {
      samplingParameter: string;
      sampleCount: number;
      responsibleLaboratory: string;
      dueDate: string;
      notes: string;
    };
  };

  // 7. محاسبه و تعیین سطح ریسک طبق روش
  riskCalculation: {
    score: number | string;
    riskLevel: 'بسیار بالا' | 'بالا' | 'متوسط' | 'پایین' | 'ناچیز';
    alarpZone: 'غیرقابل تحمل' | 'محدوده ALARP' | 'قابل قبول / پذیرفتنی';
    priorityRank: 'اولویت ۱ (فوری)' | 'اولویت ۲ (متوسط)' | 'اولویت ۳ (پایش)';
    isControlEffective: boolean;
    isRiskAcceptable: boolean;
    calculatedAt: string;
  };

  // 8. در صورت بله: بستن اقدام و برنامه‌ریزی پایش دوره‌ای
  periodicMonitoringPlan?: {
    monitoringCycleMonths: number;
    nextMonitoringDate: string;
    responsiblePerson: string;
    samplingProtocol: string;
    closedBySpecialist: string;
    closedAt: string;
    closureNote: string;
  };

  // 9. در صورت خیر: پیشنهاد اقدامات کنترلی با کمک هوش مصنوعی
  aiAssistance?: {
    generatedAt: string;
    recommendedActions: Array<{
      level: ControlHierarchyType;
      actionTitle: string;
      description: string;
      expectedRiskReductionPercent: number;
      disproportionRatio: string;
      standardReference: string;
    }>;
    modelRationale: string;
  };

  // 10. بررسی و تأیید کارشناس بهداشت حرفه‌ای
  specialistApproval?: {
    specialistName: string;
    specialistLicense: string;
    isApproved: boolean;
    approvalDate: string;
    technicalComments: string;
  };

  // 11. تعیین مسئول، مهلت و ثبت اجرای اقدام
  actionExecution?: {
    assignedDepartment: string;
    responsiblePerson: string;
    targetDeadline: string;
    allocatedBudget: string;
    executionProgressPercent: number;
    status: 'تعیین مسئول' | 'در حال اجرا' | 'خاتمه‌یافته' | 'در انتظار قطعات/بودجه';
    completionDate?: string;
  };

  // 12. ارزیابی مجدد و بررسی اثربخشی
  reassessment?: {
    reassessmentDate: string;
    newMeasuredValue: string;
    newRiskScore: number | string;
    newRiskLevel: 'بسیار بالا' | 'بالا' | 'متوسط' | 'پایین' | 'ناچیز';
    isResidualRiskAcceptable: boolean;
    reassessorName: string;
    effectivenessVerdict: 'اثربخش کامل (هدایت به پایش دوره‌ای)' | 'اثربخشی ناقص (نیاز به کنترل مجدد)';
    nextActionDecision: 'بستن اقدام و پایش دوره‌ای' | 'ارجاع مجدد به حلقه هوش مصنوعی و تدابیر اصلاحی';
  };

  history: Array<{
    step: string;
    timestamp: string;
    user: string;
    actionNote: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

// =========================================================================
// 5-CATEGORY HARMFUL AGENTS CATALOG & JOB HAZARD ANALYSIS (JHA) MODELS
// =========================================================================

export type FiveHazardCategory =
  | 'chemical'
  | 'physical'
  | 'ergonomic'
  | 'biological'
  | 'psychosocial';

export interface HarmfulAgentItem {
  id: string;
  code: string;
  category: FiveHazardCategory;
  name: string;
  englishName?: string;
  casOrStandard?: string;
  oelLimit?: string;
  unit?: string;
  exposureRoute?: string;
  defaultCauses: string[];
  defaultConsequences: string[];
  defaultSopControls: string[];
  defaultPpeControls: string[];
  defaultOtherControls: string[];
  defaultLegalRequirements: string[];
  defaultRecommendations: string[];
  referenceChapter: number;
  description?: string;
  isSystemDefault?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface JhaConsequenceRow {
  id: string;
  consequence: string;
  severity: number;    // S (1-10)
  probability: number; // P (1-10)
  riskScore: number;   // R = P * S
  riskZone: 'low' | 'moderate' | 'high' | 'critical';
}

export interface JhaHazardEntry {
  id: string;
  agentId?: string;
  category: FiveHazardCategory;
  hazardTitle: string;
  causes: string[];
  consequences: JhaConsequenceRow[];
  existingControls: {
    sop: string[];
    ppe: string[];
    other: string[];
  };
  legalRequirements: string[];
  recommendations: string[];
}

export interface JhaFormRecord {
  id: string;
  documentCode: string;
  organizationId: string;
  organizationName: string;
  departmentId: string;
  departmentName: string;
  jobId: string;
  jobTitle: string;
  taskId?: string;
  taskName: string;
  taskType: 'روتین' | 'غیرروتین' | 'اضطراری';
  segId?: string;
  segCode?: string;
  segName: string;
  assessorName: string;
  assessmentDate: string;
  hazards: JhaHazardEntry[];
  createdAt: string;
  updatedAt: string;
}

// =========================================================================
// JOB EXPOSURE MANAGEMENT (COMPLEX -> UNIT -> JOB & EXPOSURE SPECS)
// =========================================================================

export type ComplexThemeColor =
  | 'crimson'
  | 'emerald'
  | 'purple'
  | 'amber'
  | 'teal'
  | 'magenta'
  | 'blue'
  | 'slate';

export interface ExposureComplexItem {
  id: string;
  name: string;
  themeColor: ComplexThemeColor;
  isActive?: boolean;
  mergedIntoComplexId?: string | null;
  isOfficial?: boolean;
  createdAt: string;
}

export interface ExposureUnitItem {
  id: string;
  complexId: string;
  name: string;
  isActive?: boolean;
  mergedIntoUnitId?: string | null;
  isOfficial?: boolean;
  source?: string;
  createdAt: string;
}

export interface ActivityExposureItem {
  id: string;
  category: FiveHazardCategory;
  catalogKey?: string;
  agentName: string;
  unit?: string;
  sourceOrDetails?: string;
  consequence?: string;
  exposureDurationText?: string;
  exposureDurationHours?: number | null;
  exposureAmount?: string;
  oelLimit?: string;
  evaluation?: string;
  existingControls?: string;
  requiredControls?: string;
  needsReview?: boolean;
  isCustomAgent?: boolean;
  metadata?: Record<string, unknown>;
}

export interface ExposureJobActivity {
  id: string;
  title: string;
  taskType: 'روتین' | 'غیرروتین' | 'اضطراری';
  frequency: 'مداوم' | 'روزانه' | 'هفتگی' | 'دوره‌ای / تعمیراتی';
  durationMinutes: number;
  description?: string;
  sourceTag?: string;
  sourceUnitName?: string | null;
  importFlags?: string[];
  metadata?: Record<string, unknown>;
  exposures: ActivityExposureItem[];
  createdAt: string;
  updatedAt?: string;
  isDemo?: boolean;
}

export type CohraRiskLevel = 'خیلی بالا' | 'بالا' | 'متوسط' | 'پایین' | 'ناچیز';

export type RiskLevelSource = 'catalog_default' | 'measured' | 'imported' | 'manual';

export interface CohraWorksheetRowValues {
  consequence?: string;
  recommendedControls?: string;
  isManualAssessment?: boolean;
  levelSource?: RiskLevelSource;
  levelBasis?: string;

  // Physical & Ergonomic
  unit?: string;
  measuredExposure?: string;
  oelTwa?: string;
  alTwa?: string;
  initialER?: number;
  initialHR?: number;
  initialRR?: number;
  initialRL?: CohraRiskLevel;
  residualER?: number;
  residualHR?: number;
  residualRR?: number;
  residualRL?: CohraRiskLevel;

  // Chemical (CB)
  hazardCode?: string;
  boilingPoint?: string;
  usageAmount?: string;
  volatility?: string;
  hr?: number;
  er?: number;
  initialScore?: number;
  initialLevel?: CohraRiskLevel;
  residualScore?: number;
  residualLevel?: CohraRiskLevel;

  // Biological
  severity?: number;
  probability?: number;
  bioInitialScore?: number;
  bioInitialRL?: CohraRiskLevel;
  residualSeverity?: number;
  residualProbability?: number;
  bioResidualScore?: number;
  bioResidualRL?: CohraRiskLevel;

  // Psychosocial Stress
  stressRiskRank?: number;
  stressUnfavorableScore?: number;
  stressInitialRL?: CohraRiskLevel;
  stressResidualScore?: number;
  stressResidualRL?: CohraRiskLevel;
}

export type CohraAssessmentStatus = 'draft' | 'reviewed' | 'approved';

export interface JobCohraWorksheetData {
  shiftHours: string;
  workNature: string;
  workerCountOverride?: number;
  segCode: string;
  assessmentDate: string;
  status?: CohraAssessmentStatus;
  rowsByKey: Record<string, CohraWorksheetRowValues>;
  trainingCourses: string[];
  preparedByName: string;
  preparedByDate: string;
  reviewedByName: string;
  reviewedByDate: string;
  approvedByName: string;
  approvedByDate: string;
  updatedAt?: string;
  isDemo?: boolean;
}

export interface ExposureJobItem {
  id: string;
  complexId: string;
  unitId: string;
  title: string;
  roleType: string;
  workType: string;
  workerCount: number;
  officialWorkerCount?: number;
  contractorWorkerCount?: number;
  subcontractorWorkerCount?: number;
  dailyWorkHours?: number;
  segGroup?: string;
  exposureAgents?: string[];
  exposureDurationHours?: string;
  existingControls?: string;
  exposureNotes?: string;
  activities?: ExposureJobActivity[];
  cohraWorksheet?: JobCohraWorksheetData;
  isActive?: boolean;
  mergedIntoJobId?: string | null;
  isOfficial?: boolean;
  source?: string;
  profileHeadcount?: number | null;
  headcountSource?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type HsePdfPreviewStatus =
  | 'ready'
  | 'no_duties'
  | 'no_exposures'
  | 'needs_review'
  | 'error';

export interface HsePdfSpecialConditionEntry {
  factor: string;
  existingControls?: string;
  requiredControls?: string;
}

export interface HsePdfFormMetadata {
  formCode: string;
  weeklyWorkHours?: number | null;
  unitWorkType?: string;
  ppeItems?: string[];
  workClothes?: string;
  mainAccidentFactor?: string;
  measurementReference?: string;
  measurementCompany?: string;
  measurementDate?: string;
  occupationalDiseaseSummary?: string;
  nonOccupationalDiseaseSummary?: string;
  preparedDate?: string;
  lastReviewDate?: string;
  specialConditions?: HsePdfSpecialConditionEntry[];
}

export interface HsePdfExtractedExposure {
  id: string;
  category: FiveHazardCategory;
  agentName: string;
  catalogKey?: string;
  isCustomAgent: boolean;
  unit?: string;
  exposureType?: string;
  durationText?: string;
  durationHours?: number | null;
  exposureAmount?: string;
  oelLimit?: string;
  evaluation?: string;
  existingControls?: string;
  requiredControls?: string;
  needsReview?: boolean;
  reviewReason?: string;
  rowNumber?: number;
}

export interface HsePdfPreviewJobItem {
  fileId: string;
  fileName: string;
  fileTitleCleaned: string;
  usedFormTitleFallback: boolean;
  formJobTitle: string;
  jobTitle: string;
  existingJobId?: string;
  existingJobWillReuse: boolean;
  workerCount: number | null;
  officialWorkers: number | null;
  contractorWorkers: number | null;
  subcontractorWorkers: number | null;
  dailyWorkHours: number | null;
  dutiesText: string;
  activityTitle: string;
  splitActivityTitles: string[];
  status: HsePdfPreviewStatus;
  flags: string[];
  errorMessage?: string;
  skip: boolean;
  exposures: HsePdfExtractedExposure[];
  categoryCounts: Record<FiveHazardCategory, number>;
  metadata: HsePdfFormMetadata;
}

export interface HsePdfUnitCandidate {
  unitId: string;
  unitName: string;
  similarityScore: number;
}

export interface HsePdfUnitResolution {
  requestedName: string;
  normalizedName: string;
  matchType: 'exact' | 'approximate' | 'new';
  exactUnitId?: string;
  exactUnitName?: string;
  candidates: HsePdfUnitCandidate[];
}

export interface HsePdfPreviewResponse {
  complexId: string;
  complexName: string;
  unitResolution: HsePdfUnitResolution;
  splitByDash: boolean;
  items: HsePdfPreviewJobItem[];
}

export interface HsePdfCommitItemReport {
  fileId: string;
  fileName: string;
  jobTitle: string;
  jobId?: string;
  action: 'created' | 'updated' | 'skipped' | 'failed';
  activitiesSaved: number;
  exposuresAdded: number;
  exposuresUpdated: number;
  customAgents: Array<{ category: FiveHazardCategory; agentName: string }>;
  reviewItemsCount: number;
  flags: string[];
  errorMessage?: string;
}

export interface HsePdfCommitReport {
  complexId: string;
  complexName: string;
  unitId: string;
  unitName: string;
  unitCreated: boolean;
  jobsCreated: number;
  jobsReused: number;
  jobsSkipped: number;
  jobsFailed: number;
  activitiesCreated: number;
  activitiesUpdated: number;
  exposuresTotal: number;
  exposuresByCategory: Record<FiveHazardCategory, number>;
  customAgents: Array<{ category: FiveHazardCategory; agentName: string; jobTitle: string }>;
  reviewItems: Array<{ jobTitle: string; agentName: string; category: FiveHazardCategory; reason: string }>;
  failedJobs: Array<{ fileName: string; jobTitle: string; error: string }>;
  itemReports: HsePdfCommitItemReport[];
}

export interface BiApiTokenSummary {
  id: string;
  name: string;
  tokenPrefix: string;
  createdBy: string;
  isActive: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export type ReferenceValueCategory = 'vibration' | 'chemical_toxicity' | 'mdosh_rr' | 'other';
export type ReferenceValueStatus = 'verified_book' | 'admin_verified' | 'unverified';

export interface ReferenceValueEntry {
  id: string;
  category: ReferenceValueCategory;
  factorType: string;
  title: string;
  actionLimit: number | null;
  oel: number | null;
  unit: string;
  source: string;
  approvedDate: string;
  approvedBy: string;
  status: ReferenceValueStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type NioshReferenceTableType = 'FM' | 'CM';
export type NioshFmDurationCategory = 'short' | 'moderate' | 'long';
export type NioshVRegion = 'v_lt_75' | 'v_ge_75';
export type NioshCouplingType = 'good' | 'fair' | 'poor';

export interface NioshFmRow {
  freqLiftsPerMin: number;
  durationCategory: NioshFmDurationCategory;
  vRegion: NioshVRegion;
  fmValue: number;
}

export interface NioshCmRow {
  couplingType: NioshCouplingType;
  vRegion: NioshVRegion;
  cmValue: number;
}

export interface NioshReferenceTableRecord {
  id: NioshReferenceTableType;
  tableType: NioshReferenceTableType;
  title: string;
  source: string;
  approvedDate: string;
  approvedBy: string;
  status: ReferenceValueStatus;
  csvText: string;
  rows: Array<NioshFmRow | NioshCmRow>;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type HomePortfolioSegmentKey =
  | 'negligible'
  | 'low'
  | 'moderate'
  | 'high'
  | 'veryHigh';

export type HomePortfolioSegmentColor =
  | '#4CA66B'
  | '#68A84F'
  | '#E9A23B'
  | '#D1495B'
  | '#8B1E2E';

export interface HomePortfolioSegment {
  key: HomePortfolioSegmentKey;
  labelFa: string;
  sourceLabelFa: string;
  rank: number;
  count: number;
  percent: number;
  color: HomePortfolioSegmentColor;
  opacity?: number;
}

export interface HomeComplexAttentionItem {
  complexId: string;
  complexName: string;
  totalRisks: number;
  attentionRisks: number;
  attentionPercent: number;
  color: '#D1495B' | '#E9A23B' | '#4CA66B';
}

export interface HomeTopHighRiskFactorItem {
  agentKey: string | null;
  canonicalName: string;
  searchQuery: string;
  count: number;
  percentOfHighRisks: number;
}

export interface HomeLevelSourceWarning {
  show: boolean;
  mode: 'missing_column' | 'catalog_default' | 'clean';
  count: number;
  message: string | null;
}

export interface OrgSummaryComplexRowDto {
  id: number;
  complex: string;
  matchedComplexId: string | null;
  jobsUpdated: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  levelSum: number;
  levelSumDiff: number;
  acceptablePct: number;
  lowPct: number;
  mediumPct: number;
  source: string | null;
  updatedAt: string | null;
  archiveJobsUpdated?: number;
  archiveRisksTotal?: number;
  archiveAcceptable?: number;
  archiveLow?: number;
  archiveMedium?: number;
}

export interface OrgSummaryComplexTotalsDto {
  jobsUpdated: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  levelSum: number;
  levelSumDiff: number;
  acceptablePct: number;
  lowPct: number;
  mediumPct: number;
  complexCount: number;
}

export interface OrgSummaryAuditEntryDto {
  id: number;
  batchId: string | null;
  entityId: string;
  action: string;
  actorRole: string;
  reason: string | null;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown> | null;
  createdAt: string;
  isRolledBack: boolean;
}

export interface OrgSummaryComplexReportDto {
  sourceTable: 'org_summary_assessment';
  archiveSourceLabel: string;
  rows: OrgSummaryComplexRowDto[];
  totals: OrgSummaryComplexTotalsDto;
  filteredTotals: OrgSummaryComplexTotalsDto;
  archiveRows: OrgSummaryComplexRowDto[];
  archiveTotals: OrgSummaryComplexTotalsDto;
  lastUpdatedAt: string | null;
  lastEditedBy: string | null;
  lastEditBatchId: string | null;
  recentEdits: OrgSummaryAuditEntryDto[];
}

export interface OrgSummaryAssessmentRowDto {
  id: number;
  complex: string;
  unit: string | null;
  job: string;
  matchedComplexId: string | null;
  matchedUnitId: string | null;
  matchedJobId: string | null;
  matchStatus: string;
  employeesOfficial: number;
  employeesContract: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  levelSum: number;
  levelSumDiff: number;
  source: string | null;
  updatedAt: string | null;
}

export interface HomeMissingProfileUnitGroup {
  unitId: string;
  unitName: string;
  count: number;
  jobTitles: string[];
}

export interface HomeMissingProfileComplexGroup {
  complexId: string;
  complexName: string;
  count: number;
  units: HomeMissingProfileUnitGroup[];
}

export interface HomeOfficialViewDto {
  source: 'org_summary_assessment';
  archiveSourceLabel: string;
  complexFilterId: string | null;
  totalRisks: number;
  acceptable: number;
  low: number;
  medium: number;
  levelSum: number;
  levelSumDiff: number;
  acceptablePct: number;
  lowPct: number;
  mediumPct: number;
  complexCount: number;
  complexes: OrgSummaryComplexRowDto[];
  archiveTotals: OrgSummaryComplexTotalsDto;
  jobs: {
    officialActive: number;
    nonOfficialActive: number;
    officialWithProfile: number;
    officialMissingProfile: number;
    profileCoveragePercent: number;
  };
  missingProfilesByComplex: HomeMissingProfileComplexGroup[];
  lastUpdatedAt: string | null;
  lastEditedBy: string | null;
  lastEditBatchId: string | null;
  recentEdits: OrgSummaryAuditEntryDto[];
}

export type OelSuspectRuleKey =
  | 'nh3_wrong_oel'
  | 'amine_wrong_oel'
  | 'hcl_wrong_oel'
  | 'h2s_unit_ug'
  | 'oel_version_conflict';

export interface HomeCohraTopRatioItem {
  factorResultId: number;
  complexId: string;
  complexName: string;
  unitName: string;
  jobTitle: string;
  factorName: string;
  category: string;
  measuredValue: number;
  oel: number;
  unitOfMeasure: string | null;
  ratio: number;
  levelRank: number;
  oelGroup: 'above_oel' | 'near_oel';
}

export interface HomeCohraViewDto {
  source: 'vw_fact_risk';
  subtitleFa: string;
  totalRepresentatives: number;
  assessedCount: number;
  unassessedCount: number;
  coveragePercent: number;
  levels: HomePortfolioSegment[];
  highRiskSplit: {
    total: number;
    aboveOelCount: number;
    nearOelCount: number;
    aboveOelPercent: number;
    nearOelPercent: number;
  };
  topRatioQueue: HomeCohraTopRatioItem[];
  unassessedBreakdown: {
    nonCohraCategory: { count: number; labelFa: string };
    missingMeasurement: { count: number; labelFa: string };
    unknownAgentOrMissingOel: { count: number; labelFa: string };
  };
  oelSuspect: {
    count: number;
    summaryByRule: Array<{ ruleKey: OelSuspectRuleKey; labelFa: string; count: number }>;
    bannerMessage: string | null;
  };
}

export interface OelSuspectRowItem {
  factorResultId: number;
  complexId: string;
  complexName: string;
  unitName: string;
  jobTitle: string;
  factorName: string;
  category: string;
  measuredValue: number | null;
  measuredText: string | null;
  oel: number | null;
  unitOfMeasure: string | null;
  initialLevelRank: number | null;
  levelSource: string | null;
  oel_suspect: true;
  ruleKey: OelSuspectRuleKey;
  ruleLabelFa: string;
  reasonFa: string;
}

export interface HomeSummaryDto {
  companyName: string;
  lastUpdatedAt: string | null;
  lastUpdatedJalali: string | null;
  levelSourceWarning: HomeLevelSourceWarning;
  portfolio: {
    totalRisks: number;
    assessedComplexesCount: number;
    levels: HomePortfolioSegment[];
  };
  jobProgress: {
    assessedJobs: number;
    totalJobs: number;
    coveragePercent: number;
    assessedUnits: number;
    totalUnits: number;
    unassessedUnits: number;
  };
  stats: {
    highRiskCount: number;
    highRiskWithoutActionCount: number;
    inProgressActionsCount: number;
    pendingApprovalActionsCount: number;
    overdueWorksheetsCount: number;
  };
  complexAttentionShare: HomeComplexAttentionItem[];
  topHighRiskFactors: HomeTopHighRiskFactorItem[];
  officialView: HomeOfficialViewDto;
  cohraView: HomeCohraViewDto;
  generatedAt: string;
}

export interface CorrectiveActionsDeepLink {
  nonce: number;
  target:
    | 'risk-map'
    | 'top-priorities'
    | 'actions-list'
    | 'agent-groups'
    | 'library'
    | 'rules'
    | 'create';
  riskLevel?: 'all' | 'high' | 'moderate';
  actionStatus?: string;
  search?: string;
  withoutActionOnly?: boolean;
  complexId?: string;
}

export interface ReportsDeepLink {
  nonce: number;
  reportId?: string;
  openFullPrint?: boolean;
}

export interface UserManagementDeepLink {
  nonce: number;
  subTab: 'users' | 'roles' | 'password' | 'audit-log' | 'bi-tokens';
}

export interface SetupStatusResponse {
  needsBootstrap: boolean;
  devDefaultAdminActive: boolean;
  devFlagEnabled: boolean;
  sessionIdleTimeoutMinutes: number;
}

