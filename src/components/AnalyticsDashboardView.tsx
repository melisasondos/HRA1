import React from 'react';
import type { ActiveTab, AssessmentRecord, AuthUser, ReportsDeepLink } from '../types';
import { ManagementReportsDashboard } from './ManagementReportsDashboard';

interface AnalyticsProps {
  records?: AssessmentRecord[];
  currentUser?: AuthUser | null;
  onOpenAICopilot?: (prefill: unknown) => void;
  onNavigateToTab: (tab: ActiveTab) => void;
  deepLink?: ReportsDeepLink | null;
}

export const AnalyticsDashboardView: React.FC<AnalyticsProps> = ({
  currentUser,
  onNavigateToTab,
  deepLink,
}) => {
  return (
    <ManagementReportsDashboard
      currentUser={currentUser}
      onNavigateToTab={onNavigateToTab}
      deepLink={deepLink}
    />
  );
};
