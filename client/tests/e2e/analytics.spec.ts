import { expect, test } from "@playwright/test";
import { login, orgBase } from "./helpers";

test("analytics shows stat cards and charts for the seeded data", async ({ page }) => {
  await login(page);
  await page.goto(`${orgBase(page)}/analytics`);
  for (const label of ["Active projects", "Pending issues", "Completed issues", "Open pull requests", "Overdue issues", "Completion rate"]) {
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(page.getByText("Issues by status")).toBeVisible();
  await expect(page.getByText("Team workload")).toBeVisible();
  await expect(page.locator("svg.recharts-surface").first()).toBeVisible();
  await expect(page.getByText("1 of 4 done")).toBeVisible(); // seed: 4 issues, 1 DONE
});

test("analytics shows an empty state for an organization without data (mocked)", async ({ page }) => {
  await login(page);
  await page.route("**/api/organizations/*/analytics", (route) => route.fulfill({ json: { activeProjects: 0, totalIssues: 0, byStatus: { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 }, pendingIssues: 0, completedIssues: 0, overdueIssues: 0, completionRate: 0, openPullRequests: 0, workload: [] } }));
  await page.goto(`${orgBase(page)}/analytics`);
  await expect(page.getByText("No data to chart yet")).toBeVisible();
});

test("analytics shows an error state and recovers on retry", async ({ page }) => {
  await login(page);
  let fail = true;
  await page.route("**/api/organizations/*/analytics", (route) => (fail ? route.fulfill({ status: 500, json: { error: { message: "nope" } } }) : route.continue()));
  await page.goto(`${orgBase(page)}/analytics`);
  await expect(page.getByText("Couldn’t load this")).toBeVisible({ timeout: 15_000 }); // react-query retries 5xx twice first
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Completion rate")).toBeVisible();
});
