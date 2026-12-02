import { api, orgPath } from "@/services/api";
import type { IssueStatus } from "@/types/issue.types";

export interface AnalyticsDashboard {
  activeProjects: number;
  totalIssues: number;
  byStatus: Record<IssueStatus, number>;
  pendingIssues: number;
  completedIssues: number;
  overdueIssues: number;
  completionRate: number;
  openPullRequests: number;
  workload: { userId: string; name: string; openIssues: number }[];
}

export const analyticsApi = { dashboard: (orgId: string) => api.get<AnalyticsDashboard>(orgPath(orgId, "/analytics")) };
