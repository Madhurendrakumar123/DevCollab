import { expect, test } from "@playwright/test";
import { login, MEMBER, orgBase, OWNER } from "./helpers";

test("owner renames the organization and restores the name", async ({ page }) => {
  await login(page, OWNER);
  await page.goto(`${orgBase(page)}/settings`);
  const name = page.getByLabel("Name", { exact: true });
  const original = await name.inputValue();
  await name.fill(`${original} E2E`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Organization renamed")).toBeVisible();
  await name.fill(original);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Organization renamed").first()).toBeVisible();
});

test("roles tab lists the permission matrix", async ({ page }) => {
  await login(page, OWNER);
  await page.goto(`${orgBase(page)}/settings`);
  await page.getByRole("tab", { name: "Roles & permissions" }).click();
  await expect(page.getByText("Delete the organization")).toBeVisible();
});

test("a failed organization delete is reported and keeps the dialog open (mocked)", async ({ page }) => {
  await login(page, OWNER);
  await page.route("**/api/organizations/*", (route) => (route.request().method() === "DELETE" ? route.fulfill({ status: 500, json: { error: { message: "cannot delete right now" } } }) : route.fallback()));
  await page.goto(`${orgBase(page)}/settings`);
  await page.getByRole("button", { name: "Delete organization" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete organization" }).click();
  await expect(page.getByText("cannot delete right now")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("members are blocked from organization settings", async ({ page }) => {
  await login(page, MEMBER);
  await page.goto(`${orgBase(page)}/settings`);
  await expect(page.getByText("You don’t have access to this page")).toBeVisible();
});

test("project settings: edit description and archive/unarchive", async ({ page }) => {
  await login(page, OWNER);
  await page.goto(`${orgBase(page)}/projects`);
  await page.locator("a[href*='/projects/']").first().click();
  await page.goto(`${page.url().replace(/\/$/, "")}/settings`);
  const description = `E2E ${Date.now()}`;
  await page.getByLabel("Description").fill(description);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Project updated")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Description")).toHaveValue(description);
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unarchive" })).toBeVisible();
  await page.getByRole("button", { name: "Unarchive" }).click();
  await expect(page.getByRole("button", { name: "Archive", exact: true })).toBeVisible();
});
