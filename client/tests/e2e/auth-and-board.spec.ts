import { expect, test } from "@playwright/test";

// Uses the account created by `npm run db:seed` in /server.
const EMAIL = process.env.E2E_EMAIL ?? "owner@devcollab.dev";
const PASSWORD = process.env.E2E_PASSWORD ?? "Password123!";

test("rejects a wrong password with the server message", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill("definitely-wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Invalid email or password");
});

test("signs in, opens a project board and sees the four columns", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/o\/.+\/dashboard/);
  await page.getByRole("link", { name: "Projects" }).click();
  await page.locator("a[href*='/projects/']").first().click();
  for (const col of ["Todo", "In Progress", "In Review", "Done"]) await expect(page.getByRole("region", { name: col })).toBeVisible();
});

test("session survives a reload (refresh cookie)", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
  await page.reload();
  await expect(page).toHaveURL(/dashboard/);
});
