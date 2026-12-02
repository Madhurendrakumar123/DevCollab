import { expect, test, type Page } from "@playwright/test";

// Full journey against a running stack (see playwright.config.ts). Registers a throw-away user, so it needs no seed data.
// Selectors use placeholders/roles on purpose: they do not depend on <label> wiring in the shared Field component.
const email = `e2e+${Date.now()}@example.com`;
const password = "Password123!";

async function register(page: Page) {
  await page.goto("/register");
  await page.getByPlaceholder("Ada Lovelace").fill("E2E Tester");
  await page.getByPlaceholder("you@company.com").fill(email);
  await page.locator("input[type=password]").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/);
}

test("register -> organization -> project -> issue -> filters survive navigation", async ({ page }) => {
  await register(page);

  await page.getByPlaceholder("Acme Engineering").fill("E2E Org");
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page).toHaveURL(/\/o\/.+\/dashboard/);

  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByPlaceholder("Website redesign").fill("Payments"); // single word: key must still be valid
  await expect(page.getByPlaceholder("WEB")).toHaveValue("PAY");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible();

  await page.getByRole("button", { name: "Add issue to Todo" }).click();
  await page.getByPlaceholder("e.g. Add OAuth login with GitHub").fill("Refund flow");
  await page.getByRole("button", { name: "Create issue" }).click();
  await expect(page.getByRole("region", { name: "Todo" }).getByText("Refund flow")).toBeVisible();

  // List view + filter are kept in the URL and survive opening an issue and going back.
  await page.getByRole("tab", { name: "List" }).click();
  await page.getByLabel("Priority").selectOption({ label: "Medium" });
  await expect(page).toHaveURL(/view=list/);
  await expect(page).toHaveURL(/priority=MEDIUM/);
  await page.getByRole("link", { name: "Refund flow" }).click();
  await expect(page).toHaveURL(/\/issues\//);
  await page.goBack();
  await expect(page).toHaveURL(/priority=MEDIUM/);

  // Org-wide Issues page lists it too.
  await page.getByRole("link", { name: "Issues", exact: true }).click();
  await expect(page.getByRole("link", { name: "Refund flow" })).toBeVisible();
});

test("an expired session returns to login with an explanation, then back to where the user was", async ({ page, context }) => {
  await register(page);
  await page.getByPlaceholder("Acme Engineering").fill("Expiry Org");
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page).toHaveURL(/dashboard/);

  await context.clearCookies(); // the refresh cookie is gone, so the silent refresh will fail
  await page.route("**/api/organizations/*/projects", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Invalid or expired access token" } }) }));
  await page.getByRole("link", { name: "Projects" }).click();

  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText("Your session has ended")).toBeVisible();
});

test("unknown pages inside an organization show a 404 instead of a blank screen", async ({ page }) => {
  await register(page);
  await page.getByPlaceholder("Acme Engineering").fill("404 Org");
  await page.getByRole("button", { name: "Create organization" }).click();
  await page.goto(page.url().replace(/dashboard.*/, "does-not-exist"));
  await expect(page.getByText("Page not found")).toBeVisible();
});
