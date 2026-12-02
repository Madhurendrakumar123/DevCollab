import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "../../src/features/auth/redirect";

describe("safeRedirectPath", () => {
  it("keeps in-app paths, including query strings (invite links depend on this)", () => {
    expect(safeRedirectPath("/o/abc/projects/p1")).toBe("/o/abc/projects/p1");
    expect(safeRedirectPath("/invite?token=abcdefghij")).toBe("/invite?token=abcdefghij");
  });
  it("falls back for missing or non-string values", () => {
    for (const v of [undefined, null, "", 42, {}]) expect(safeRedirectPath(v)).toBe("/");
  });
  it("rejects external and protocol-relative targets", () => {
    for (const v of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "o/abc"]) expect(safeRedirectPath(v)).toBe("/");
  });
  it("never redirects back into the public-only pages", () => {
    for (const v of ["/login", "/login?x=1", "/register", "/forgot-password"]) expect(safeRedirectPath(v)).toBe("/");
    expect(safeRedirectPath("/loginfo")).toBe("/loginfo");
  });
  it("supports a custom fallback", () => {
    expect(safeRedirectPath(undefined, "/home")).toBe("/home");
  });
});
