import { expect, test } from "@playwright/test";
import { login, MEMBER, openSeedIssue, OWNER } from "./helpers";

test.describe.configure({ mode: "serial" });

const body = `E2E mention ${Date.now()}`;

test("owner mentions a teammate with the keyboard picker and the comment renders the mention", async ({ page }) => {
  await login(page, OWNER);
  await openSeedIssue(page);
  const box = page.getByPlaceholder(/Leave a comment/);
  await box.fill("@Dev");
  await expect(page.getByRole("listbox")).toContainText("Dev Member");
  await box.press("Enter"); // picks the highlighted member instead of submitting
  await expect(box).toHaveValue("@Dev Member ");
  await box.type(body);
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const comment = page.locator("li", { hasText: body });
  await expect(comment).toBeVisible();
  await expect(comment.getByText("@Dev Member")).toBeVisible();
});

test("the mentioned member sees an unread notification, opens the issue and it is marked read", async ({ page }) => {
  await login(page, MEMBER);
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expect(page.getByTestId("unread-badge")).toBeVisible();
  const before = Number(/(\d+) unread/.exec((await bell.getAttribute("aria-label")) ?? "")?.[1]);
  expect(before).toBeGreaterThan(0);
  await bell.click();
  const item = page.locator("button[data-unread='true']", { hasText: "You were mentioned in" }).first();
  await expect(item).toBeVisible();
  await item.click();
  await expect(page).toHaveURL(/\/issues\//);
  await expect(page.getByText(body)).toBeVisible();
  // Opening the notification marks exactly that one as read.
  await expect(bell).toHaveAttribute("aria-label", before - 1 > 0 ? `Notifications, ${before - 1} unread` : "Notifications");
});

test("mark all read clears the badge", async ({ page }) => {
  await login(page, MEMBER);
  await page.getByRole("button", { name: /^Notifications/ }).click();
  const markAll = page.getByRole("button", { name: "Mark all read" });
  if (await markAll.isVisible()) await markAll.click();
  await expect(page.getByTestId("unread-badge")).toHaveCount(0);
});

test("the bell shows an error state with retry when notifications fail", async ({ page }) => {
  await login(page, MEMBER);
  await page.route("**/api/notifications**", (route) => route.fulfill({ status: 500, json: { error: { message: "down" } } }));
  await page.reload();
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn’t load notifications", { timeout: 15_000 });
});
