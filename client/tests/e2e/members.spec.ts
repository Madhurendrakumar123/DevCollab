import { expect, test } from "@playwright/test";
import { login, MEMBER, orgBase, OWNER } from "./helpers";

test("owner invites someone, sees the pending invitation, then revokes it", async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`;
  await login(page, OWNER);
  await page.goto(`${orgBase(page)}/members`);
  await expect(page.getByText("Olivia Owner")).toBeVisible();
  await page.getByRole("button", { name: "Invite member" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Role", { exact: true }).selectOption("VIEWER");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`Invitation sent to ${email}`)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: email })).toBeVisible();
  await page.getByRole("button", { name: `Revoke invitation for ${email}` }).click();
  await expect(page.getByRole("listitem").filter({ hasText: email })).toHaveCount(0);
});

test("inviting an existing member is rejected with the server message", async ({ page }) => {
  await login(page, OWNER);
  await page.goto(`${orgBase(page)}/members`);
  await page.getByRole("button", { name: "Invite member" }).click();
  await page.getByLabel("Email").fill(MEMBER.email);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("alert")).toContainText("already a member");
});

test("a plain member can see the list but not invite or manage anyone", async ({ page }) => {
  await login(page, MEMBER);
  await page.goto(`${orgBase(page)}/members`);
  await expect(page.getByText("Olivia Owner")).toBeVisible();
  await expect(page.getByRole("button", { name: "Invite member" })).toHaveCount(0);
  await expect(page.getByText("Pending invitations")).toHaveCount(0);
  await expect(page.getByLabel("Role for Olivia Owner")).toHaveCount(0);
});
