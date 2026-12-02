import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { MainLayout } from "@/components/layout/MainLayout";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";
import { ProtectedRoute, PublicOnlyRoute } from "./ProtectedRoute";
import { OrgRoute } from "./OrgRoute";
import { RoleGuard } from "./RoleGuard";
import { NotFoundPage } from "./NotFoundPage";
import { useAppSelector } from "@/app/store";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { RegisterPage } from "@/features/auth/pages/RegisterPage";
import { ForgotPasswordPage } from "@/features/auth/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "@/features/auth/pages/ResetPasswordPage";
import { VerifyEmailPage } from "@/features/auth/pages/VerifyEmailPage";
import { CreateOrganizationPage } from "@/features/organizations/pages/CreateOrganizationPage";
import { AcceptInvitePage } from "@/features/organizations/pages/AcceptInvitePage";
import { DashboardPage } from "@/features/organizations/pages/DashboardPage";
import { SettingsPage } from "@/features/organizations/pages/SettingsPage";
import { ProjectsPage } from "@/features/projects/pages/ProjectsPage";
import { ProjectDetailsPage } from "@/features/projects/pages/ProjectDetailsPage";
import { ProjectSettingsPage } from "@/features/projects/pages/ProjectSettingsPage";
import { IssueDetailPage } from "@/features/issues/pages/IssueDetailPage";
import { IssuesPage } from "@/features/issues/pages/IssuesPage";
import { GitHubPage } from "@/features/github/pages/GitHubPage";
import { MembersPage } from "@/features/members/pages/MembersPage";

// recharts is heavy: keep it out of the main bundle.
const AnalyticsPage = lazy(() => import("@/features/analytics/pages/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })));

function RootRedirect() {
  const { organizations, currentOrgId } = useAppSelector((s) => s.organization);
  const target = organizations.find((o) => o.id === currentOrgId) ?? organizations[0];
  return <Navigate to={target ? `/o/${target.id}/dashboard` : "/onboarding"} replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route element={<PublicOnlyRoute />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        </Route>
        {/* Token links must work whether or not the user is signed in. */}
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route element={<AuthLayout />}>
          <Route path="/onboarding" element={<CreateOrganizationPage />} />
          <Route path="/invite" element={<AcceptInvitePage />} />
        </Route>
        <Route path="/" element={<RootRedirect />} />

        <Route path="/o/:orgId" element={<OrgRoute />}>
          <Route element={<MainLayout />}>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:projectId" element={<ProjectDetailsPage />} />
            <Route path="projects/:projectId/settings" element={<RoleGuard min="ADMIN"><ProjectSettingsPage /></RoleGuard>} />
            <Route path="issues" element={<IssuesPage />} />
            <Route path="issues/:issueId" element={<IssueDetailPage />} />
            <Route path="github" element={<GitHubPage />} />
            <Route path="analytics" element={<Suspense fallback={<LoadingSpinner />}><AnalyticsPage /></Suspense>} />
            <Route path="members" element={<MembersPage />} />
            <Route path="settings" element={<RoleGuard min="ADMIN"><SettingsPage /></RoleGuard>} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
