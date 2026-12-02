import { expect, type Page } from "@playwright/test";

// Accounts created by `npm run db:seed` in /server.
export const OWNER = { email: process.env.E2E_EMAIL ?? "owner@devcollab.dev", password: process.env.E2E_PASSWORD ?? "Password123!" };
export const MEMBER = { email: process.env.E2E_MEMBER_EMAIL ?? "dev@devcollab.dev", password: process.env.E2E_PASSWORD ?? "Password123!" };

export async function login(page: Page, who: { email: string; password: string } = OWNER) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/o\/[^/]+\/dashboard/);
}

/** `/o/<id>` of the organization the user landed in after login. */
export function orgBase(page: Page): string {
  const m = /\/o\/[^/]+/.exec(new URL(page.url()).pathname);
  if (!m) throw new Error(`Not inside an organization: ${page.url()}`);
  return m[0];
}

/** Opens the seeded issue "Set up CI pipeline" (DEV-1) from the project board. */
export async function openSeedIssue(page: Page, title = "Set up CI pipeline") {
  await page.goto(`${orgBase(page)}/projects`);
  await page.locator("a[href*='/projects/']").first().click();
  await page.getByText(title).first().click();
  await expect(page).toHaveURL(/\/issues\//);
}
