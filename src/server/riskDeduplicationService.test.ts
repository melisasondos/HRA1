import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareRfrRepresentativePriority,
  type RfrPriorityCandidate,
} from './riskDeduplicationService.ts';

function mk(overrides: Partial<RfrPriorityCandidate>): RfrPriorityCandidate {
  return {
    rfrId: 1,
    assessmentId: 1,
    assessmentVersion: 1,
    initialLevelRank: 2,
    measuredValue: null,
    measuredText: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

test('priority (a): assessed row beats unassessed row even if unassessed is newer and has text measurement', () => {
  const assessed = mk({ rfrId: 10, initialLevelRank: 2, measuredValue: null, createdAt: '2026-01-01T00:00:00.000Z' });
  const unassessed = mk({ rfrId: 20, initialLevelRank: null, measuredText: '30', createdAt: '2026-12-10T00:00:00.000Z' });
  const sorted = [unassessed, assessed].sort(compareRfrRepresentativePriority);
  assert.equal(sorted[0].rfrId, 10);
});

test('priority (b): higher risk level (worst case) beats lower risk level even if lower has measurement or is newer', () => {
  const level5 = mk({ rfrId: 100, initialLevelRank: 5, measuredValue: null, createdAt: '2026-01-01T00:00:00.000Z' });
  const level3WithMeas = mk({ rfrId: 200, initialLevelRank: 3, measuredValue: '84.5', createdAt: '2026-12-18T00:00:00.000Z' });
  const sorted = [level3WithMeas, level5].sort(compareRfrRepresentativePriority);
  assert.equal(sorted[0].rfrId, 100);
});

test('priority (c): measured row beats unmeasured row when risk level is equal', () => {
  const withMeas = mk({ rfrId: 1, initialLevelRank: 4, measuredValue: '32', createdAt: '2026-01-01T00:00:00.000Z' });
  const noMeas = mk({ rfrId: 2, initialLevelRank: 4, measuredValue: null, createdAt: '2026-12-18T00:00:00.000Z' });
  const sorted = [noMeas, withMeas].sort(compareRfrRepresentativePriority);
  assert.equal(sorted[0].rfrId, 1);
});

test('priority (d): newer row (then higher version/id) wins ties', () => {
  const older = mk({ rfrId: 1, initialLevelRank: 4, measuredValue: '32', createdAt: '2026-01-01T00:00:00.000Z' });
  const newer = mk({ rfrId: 2, initialLevelRank: 4, measuredValue: '32', createdAt: '2026-06-01T00:00:00.000Z' });
  const sorted = [older, newer].sort(compareRfrRepresentativePriority);
  assert.equal(sorted[0].rfrId, 2);
});
