import { describe, expect, it } from "vitest";
import reducer, { clearSession, dismissSessionNotice, login, logout } from "../../src/features/auth/authSlice";
import type { User } from "../../src/types/user.types";

const user: User = { id: "u1", email: "a@b.co", name: "Ada", emailVerified: true };
const signedIn = { user, status: "authenticated" as const, sessionExpired: false };

describe("authSlice session expiry", () => {
  it("flags the session as expired when a signed-in user loses it", () => {
    const next = reducer(signedIn, clearSession());
    expect(next.status).toBe("unauthenticated");
    expect(next.user).toBeNull();
    expect(next.sessionExpired).toBe(true);
  });
  it("does not flag it when there was never a session (bootstrap without a cookie)", () => {
    const next = reducer({ user: null, status: "loading", sessionExpired: false }, clearSession());
    expect(next.status).toBe("unauthenticated");
    expect(next.sessionExpired).toBe(false);
  });
  it("can be dismissed, and a fresh login or an explicit logout clears it", () => {
    const expired = reducer(signedIn, clearSession());
    expect(reducer(expired, dismissSessionNotice()).sessionExpired).toBe(false);
    expect(reducer(expired, login.fulfilled(user, "req", { email: "a@b.co", password: "x" })).sessionExpired).toBe(false);
    expect(reducer(expired, logout.fulfilled(undefined, "req")).sessionExpired).toBe(false);
  });
});
