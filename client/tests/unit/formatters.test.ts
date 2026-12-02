import { describe, expect, it } from "vitest";
import { branchNameFor, initials, slugify } from "../../src/utils/formatters";
import { canAssignRole } from "../../src/utils/constants";

describe("formatters", () => {
  it("builds branch names from issue key and title", () => {
    expect(branchNameFor("DEV", 12, "Add OAuth login!")).toBe("feat/dev-12-add-oauth-login");
  });
  it("slugifies and takes initials", () => {
    expect(slugify("  Hello,  World  ")).toBe("hello-world");
    expect(initials("Ada Lovelace")).toBe("AL");
  });
});

describe("canAssignRole (mirrors server policy)", () => {
  it("lets owners do anything and viewers/members nothing", () => {
    expect(canAssignRole("OWNER", "ADMIN", "OWNER")).toBe(true);
    expect(canAssignRole("MEMBER", "VIEWER", "MEMBER")).toBe(false);
  });
  it("stops admins from touching admins/owners or granting owner", () => {
    expect(canAssignRole("ADMIN", "MEMBER", "VIEWER")).toBe(true);
    expect(canAssignRole("ADMIN", "MEMBER", "OWNER")).toBe(false);
    expect(canAssignRole("ADMIN", "ADMIN", "MEMBER")).toBe(false);
    expect(canAssignRole("ADMIN", "OWNER", "MEMBER")).toBe(false);
  });
});
