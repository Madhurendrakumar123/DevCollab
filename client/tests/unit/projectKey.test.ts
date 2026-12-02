import { describe, expect, it } from "vitest";
import { isValidProjectKey, sanitizeProjectKey, suggestProjectKey } from "../../src/features/projects/projectKey";

describe("suggestProjectKey", () => {
  it("uses initials for multi-word names", () => {
    expect(suggestProjectKey("Website redesign")).toBe("WR");
    expect(suggestProjectKey("Acme Mobile App Rewrite Phase Two")).toBe("AMAR");
  });
  it("uses the first letters of a single word (a 1-char key is rejected by the API)", () => {
    expect(suggestProjectKey("Website")).toBe("WEB");
    expect(suggestProjectKey("Payments")).toBe("PAY");
    expect(suggestProjectKey("API")).toBe("API");
  });
  it("never starts with a digit", () => {
    expect(suggestProjectKey("3D Viewer")).toBe("VIE");
    expect(suggestProjectKey("2024 Roadmap Planning")).toBe("RP");
  });
  it("returns an empty suggestion when nothing valid can be derived", () => {
    expect(suggestProjectKey("")).toBe("");
    expect(suggestProjectKey("123")).toBe("");
    expect(suggestProjectKey("X")).toBe("");
    expect(suggestProjectKey("プロジェクト")).toBe("");
  });
  it("handles punctuation and accents", () => {
    expect(suggestProjectKey("  Q&A   tool!! ")).toBe("QAT");
    expect(suggestProjectKey("Café Orders")).toBe("CO");
  });
  it("always produces a key the server accepts, or nothing", () => {
    for (const name of ["Website", "3D Viewer", "a b c d e f g", "ÀÉÎ ÕÜ", "x-y", "9 lives", "Backend (v2)"]) {
      const key = suggestProjectKey(name);
      expect(key === "" || isValidProjectKey(key)).toBe(true);
    }
  });
});

describe("isValidProjectKey / sanitizeProjectKey (mirror the server regex)", () => {
  it("accepts 2-6 uppercase letters/digits starting with a letter", () => {
    for (const k of ["AB", "WEB", "A1", "ABCDEF", "A12345"]) expect(isValidProjectKey(k)).toBe(true);
  });
  it("rejects everything else", () => {
    for (const k of ["", "A", "1A", "abc", "ABCDEFG", "A-B", "A B"]) expect(isValidProjectKey(k)).toBe(false);
  });
  it("sanitizes typed input", () => {
    expect(sanitizeProjectKey("web-app!")).toBe("WEBAPP");
    expect(sanitizeProjectKey("abcdefghij")).toBe("ABCDEF");
  });
});
