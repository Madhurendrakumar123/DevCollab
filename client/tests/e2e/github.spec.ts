import { expect, test } from "@playwright/test";
import { login, orgBase } from "./helpers";

test.describe("GitHub page", () => {
  test("shows the connect card and empty states when nothing is connected", async ({ page }) => {
    await login(page);
    await page.goto(`${orgBase(page)}/github`);
    await expect(page.getByRole("heading", { name: "GitHub", level: 1 })).toBeVisible();
    await expect(page.getByText("No repositories yet")).toBeVisible();
    await expect(page.getByText("No pull requests yet")).toBeVisible();
  });

  test("lists pull requests linked to issues (mocked GitHub data)", async ({ page }) => {
    await login(page);
    const now = new Date().toISOString();
    await page.route("**/api/organizations/*/github/pull-requests**", (route) => route.fulfill({
      json: {
        total: 2, page: 1, limit: 10,
        items: [
          { id: "pr1", repositoryId: "r1", issueId: "i1", number: 7, title: "Add CI pipeline", state: "MERGED", isDraft: false, authorLogin: "octocat", branchName: "feat/dev-1-ci", url: "https://github.com/acme/app/pull/7", mergedAt: now, createdAt: now, updatedAt: now, repository: { fullName: "acme/app" }, issue: { id: "i1", number: 1, title: "Set up CI pipeline", project: { key: "DEV" } } },
          { id: "pr2", repositoryId: "r1", issueId: null, number: 8, title: "Unrelated change", state: "OPEN", isDraft: true, authorLogin: "octocat", branchName: "chore/x", url: "https://github.com/acme/app/pull/8", mergedAt: null, createdAt: now, updatedAt: now, repository: { fullName: "acme/app" }, issue: null },
        ],
      },
    }));
    await page.goto(`${orgBase(page)}/github`);
    await expect(page.getByRole("link", { name: "Add CI pipeline" })).toHaveAttribute("href", "https://github.com/acme/app/pull/7");
    await expect(page.getByRole("link", { name: "DEV-1" })).toBeVisible();
    await expect(page.getByText("not linked")).toBeVisible();
  });

  test("shows an error with retry when the GitHub status call fails", async ({ page }) => {
    await login(page);
    let fail = true;
    await page.route("**/api/organizations/*/github/status", (route) => (fail ? route.fulfill({ status: 500, json: { error: { message: "boom" } } }) : route.continue()));
    await page.goto(`${orgBase(page)}/github`);
    await expect(page.getByText("Couldn’t load this").first()).toBeVisible({ timeout: 15_000 }); // react-query retries 5xx twice first
    fail = false;
    await page.getByRole("button", { name: "Try again" }).first().click();
    await expect(page.getByText("Connect GitHub").or(page.getByText("Add repositories")).first()).toBeVisible();
  });
});
