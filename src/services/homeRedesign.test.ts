import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateTopHighRiskFactors,
  buildComplexAttentionShare,
  buildLevelSourceWarningBanner,
  distributeIntegerPercentages,
  normalizeRiskLevelsSummary,
} from '../server/homeSummaryService.ts';
import {
  getVisibleNavGroups,
  MEGA_MENU_GROUPS,
  reduceMegaMenuOpen,
  resolveHomeCardDestination,
} from '../utils/navigationCatalog.ts';
import type { ActiveTab, AuthUser } from '../types.ts';

test('normalizeRiskLevelsSummary keeps exact sum of counts, 100% invariant, and 5 COHRA levels without custom labels', () => {
  const result = normalizeRiskLevelsSummary(
    [
      { rank: 1, count: 0 },
      { rank: 2, count: 407 },
      { rank: 3, count: 4062 },
      { rank: 4, count: 1492 },
      { rank: 5, count: 68 },
    ],
    [
      { rank: 1, code: 'negligible', labelFa: 'ناچیز' },
      { rank: 2, code: 'low', labelFa: 'پایین' },
      { rank: 3, code: 'moderate', labelFa: 'متوسط' },
      { rank: 4, code: 'very_high', labelFa: 'خیلی بالا' },
    ]
  );

  assert.equal(result.totalRisks, 6029);
  assert.equal(result.levels.length, 5);
  const sumCounts = result.levels.reduce((s, seg) => s + seg.count, 0);
  const sumPercents = result.levels.reduce((s, seg) => s + seg.percent, 0);

  assert.equal(sumCounts, 6029);
  assert.equal(sumPercents, 100);
  assert.deepEqual(
    result.levels.map((l) => l.labelFa),
    ['ناچیز', 'پایین', 'متوسط', 'بالا', 'خیلی بالا']
  );
  assert.deepEqual(
    result.levels.map((l) => l.color),
    ['#4CA66B', '#68A84F', '#E9A23B', '#D1495B', '#8B1E2E']
  );
  for (const seg of result.levels) {
    assert.ok(!['قابل قبول', 'اهمیت کم', 'اهمیت متوسط'].includes(seg.labelFa));
  }

  // Zero-risk edge case
  const zeroRes = normalizeRiskLevelsSummary([], []);
  assert.equal(zeroRes.totalRisks, 0);
  assert.equal(
    zeroRes.levels.reduce((s, seg) => s + seg.percent, 0),
    0
  );

  // Fractional distribution sums to 100
  const pcts = distributeIntegerPercentages([1, 1, 1]);
  assert.equal(pcts.reduce((a, b) => a + b, 0), 100);
});

test('aggregateTopHighRiskFactors merges aliases and returns top 6 descending', () => {
  const top = aggregateTopHighRiskFactors(
    [
      { factorName: 'بنزن', count: 40 },
      { factorName: 'بخار بنزن', count: 15 },
      { factorName: 'صدای محیط کار', count: 80 },
      { factorName: 'صداي صنعتي', count: 25 },
      { factorName: 'تنش حرارتی', count: 30 },
      { factorName: 'ارتعاش کل بدن', count: 12 },
      { factorName: 'روشنایی نامناسب', count: 9 },
      { factorName: 'استرس گرمایی', count: 7 },
      { factorName: 'پرتو فرابنفش', count: 4 },
    ],
    [
      { key: 'benzene', canonicalName: 'بنزن و ترکیبات آروماتیک' },
      { key: 'noise', canonicalName: 'صدا (تراز فشار صوت)' },
    ],
    [
      { agentKey: 'benzene', aliasNorm: 'بنزن' },
      { agentKey: 'benzene', aliasNorm: 'بخاربنزن' },
      { agentKey: 'noise', aliasNorm: 'صدایمحیطکار' },
      { agentKey: 'noise', aliasNorm: 'صدایصنعتی' },
    ],
    6
  );

  assert.equal(top.length, 6);
  assert.equal(top[0].canonicalName, 'صدا (تراز فشار صوت)');
  assert.equal(top[0].count, 105);
  assert.equal(top[1].canonicalName, 'بنزن و ترکیبات آروماتیک');
  assert.equal(top[1].count, 55);
});

test('buildComplexAttentionShare excludes unassessed complexes, sorts descending, and colors by level 4-5 share value', () => {
  const rows = buildComplexAttentionShare([
    { complexId: 'C1', complexName: 'مجتمع الف', totalRisks: 100, attentionRisks: 24 },
    { complexId: 'C2', complexName: 'مجتمع ارزیابی‌نشده', totalRisks: 0, attentionRisks: 0 },
    { complexId: 'C3', complexName: 'مجتمع ب', totalRisks: 50, attentionRisks: 16 },
    { complexId: 'C4', complexName: 'مجتمع ج', totalRisks: 100, attentionRisks: 15 },
  ]);

  assert.equal(rows.length, 3);
  assert.equal(rows[0].complexId, 'C3');
  assert.equal(rows[0].attentionPercent, 32);
  assert.equal(rows[0].color, '#D1495B');
  assert.equal(rows[1].complexId, 'C1');
  assert.equal(rows[1].attentionPercent, 24);
  assert.equal(rows[1].color, '#E9A23B');
  assert.equal(rows[2].complexId, 'C4');
  assert.equal(rows[2].attentionPercent, 15);
  assert.equal(rows[2].color, '#4CA66B');
});

test('home stat cards & bars resolve exact navigation destinations', () => {
  const high = resolveHomeCardDestination('highRisk');
  assert.equal(high.tab, 'corrective-actions');
  assert.equal(high.correctiveDeepLink?.target, 'agent-groups');
  assert.equal(high.correctiveDeepLink?.riskLevel, 'high');

  const noAction = resolveHomeCardDestination('highRiskWithoutAction');
  assert.equal(noAction.tab, 'corrective-actions');
  assert.equal(noAction.correctiveDeepLink?.target, 'top-priorities');

  const inProgress = resolveHomeCardDestination('inProgressActions');
  assert.equal(inProgress.tab, 'corrective-actions');
  assert.equal(inProgress.correctiveDeepLink?.target, 'actions-list');
  assert.equal(inProgress.correctiveDeepLink?.actionStatus, 'in_progress');

  const overdue = resolveHomeCardDestination('overdueWorksheets');
  assert.equal(overdue.tab, 'analytics');
  assert.equal(overdue.reportsDeepLink?.reportId, 'overdue-reviews');

  const factor = resolveHomeCardDestination('topFactor', { factorSearch: 'بنزن' });
  assert.equal(factor.tab, 'corrective-actions');
  assert.equal(factor.correctiveDeepLink?.search, 'بنزن');
});

test('mega-menu has 7 groups, covers all functional tabs uniquely, enforces RBAC, and closes on click/Esc', () => {
  assert.equal(MEGA_MENU_GROUPS.length, 7);

  // Every non-dashboard ActiveTab appears in one unique group
  const expectedTabs: ActiveTab[] = [
    'job-exposure-management',
    'petrochem-cohra',
    'harmful-agents',
    'jha-analysis',
    'physical',
    'chemical',
    'ergonomics',
    'psychosocial',
    'biological',
    'comprehensive',
    'hra-flowchart',
    'occupational-health',
    'corrective-actions',
    'analytics',
    'encyclopedia',
    'rag-assistant',
    'ai-modules',
    'user-management',
  ];

  const tabToGroups = new Map<string, Set<string>>();
  for (const g of MEGA_MENU_GROUPS) {
    for (const item of g.items) {
      if (item.moduleKey === 'companies' || item.moduleKey === 'backup') continue;
      if (!tabToGroups.has(item.moduleKey)) {
        tabToGroups.set(item.moduleKey, new Set());
      }
      tabToGroups.get(item.moduleKey)!.add(g.id);
    }
  }

  for (const tab of expectedTabs) {
    const groups = tabToGroups.get(tab);
    assert.ok(groups && groups.size === 1, `Expected tab ${tab} to appear in exactly 1 group`);
  }

  // Non-admin RBAC hides Group 7 and unauthorized items
  const hygienist: AuthUser = {
    id: 2,
    username: 'hygienist',
    fullName: 'کارشناس',
    roleKey: 'occupational_hygienist',
    roleTitle: 'ارزیاب بهداشت حرفه‌ای',
    allowedTabs: ['dashboard', 'corrective-actions', 'physical', 'encyclopedia'],
    permissions: [],
    isAdmin: false,
  };
  const filteredGroups = getVisibleNavGroups(hygienist, '');
  assert.ok(!filteredGroups.some((g) => g.id === 'system-admin'));
  assert.ok(filteredGroups.some((g) => g.id === 'corrective-actions'));
  assert.ok(!filteredGroups.some((g) => g.id === 'reports-monitoring'));

  // Persian search normalization (Arabic ي/ك -> ی/ک)
  const searchGroups = getVisibleNavGroups(null, 'فيزيكي');
  assert.equal(searchGroups.length, 1);
  assert.equal(searchGroups[0].items[0].moduleKey, 'physical');

  // Mega-menu open/close transitions (click toggle + Esc + click outside)
  let open = false;
  open = reduceMegaMenuOpen(open, { type: 'TOGGLE' });
  assert.equal(open, true);
  open = reduceMegaMenuOpen(open, { type: 'ESCAPE' });
  assert.equal(open, false);
  open = reduceMegaMenuOpen(open, { type: 'TOGGLE' });
  assert.equal(open, true);
  open = reduceMegaMenuOpen(open, { type: 'TOGGLE' });
  assert.equal(open, false);
  open = reduceMegaMenuOpen(open, { type: 'OPEN' });
  assert.equal(open, true);
  open = reduceMegaMenuOpen(open, { type: 'CLICK_OUTSIDE' });
  assert.equal(open, false);
});

test('buildLevelSourceWarningBanner handles missing level_source column, catalog_default count, and clean state', () => {
  const missing = buildLevelSourceWarningBanner({
    hasLevelSourceColumn: false,
    catalogDefaultCount: 0,
  });
  assert.equal(missing.show, true);
  assert.equal(missing.mode, 'missing_column');
  assert.equal(
    missing.message,
    'سطح ریسک‌ها فعلاً بر پایه‌ی مقادیر پیش‌فرض است و هنوز از شناسنامه‌ها محاسبه نشده؛ آمار این صفحه نهایی نیست.'
  );

  const partial = buildLevelSourceWarningBanner({
    hasLevelSourceColumn: true,
    catalogDefaultCount: 42,
  });
  assert.equal(partial.show, true);
  assert.equal(partial.mode, 'catalog_default');
  assert.equal(partial.count, 42);
  assert.equal(
    partial.message,
    '۴۲ ردیف هنوز سطح پیش‌فرض دارند و در آمار سطح‌ها لحاظ نشده‌اند.'
  );

  const clean = buildLevelSourceWarningBanner({
    hasLevelSourceColumn: true,
    catalogDefaultCount: 0,
  });
  assert.equal(clean.show, false);
  assert.equal(clean.mode, 'clean');
  assert.equal(clean.message, null);
});
