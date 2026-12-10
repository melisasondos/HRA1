import React from 'react';
import type { ActiveTab, AssessmentRecord, AuthUser } from '../types';
import { ManagementReportsDashboard } from './ManagementReportsDashboard';

interface AnalyticsProps {
  records?: AssessmentRecord[];
  currentUser?: AuthUser | null;
  onOpenAICopilot?: (prefill: unknown) => void;
  onNavigateToTab: (tab: ActiveTab) => void;
}

export const AnalyticsDashboardView: React.FC<AnalyticsProps> = ({
  currentUser,
  onNavigateToTab,
}) => {
  return (
    <ManagementReportsDashboard
      currentUser={currentUser}
      onNavigateToTab={onNavigateToTab}
    />
  );
};
