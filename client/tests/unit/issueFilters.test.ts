import { describe, expect, it } from "vitest";
import { hasActiveFilters, parseIssueFilters, parsePage, SEARCH_MAX, withIssueFilters } from "../../src/features/issues/issueFilters";

const qs = (s: string) => new URLSearchParams(s);

describe("parseIssueFilters", () => {
  it("reads valid filters", () => {
    expect(parseIssueFilters(qs("q=login&status=IN_REVIEW&priority=HIGH&assigneeId=u1&labelId=l1"))).toEqual({
      q: "login", status: "IN_REVIEW", priority: "HIGH", assigneeId: "u1", labelId: "l1",
    });
  });
  it("drops invalid enum values instead of sending them to the API (which would 400)", () => {
    expect(parseIssueFilters(qs("status=nope&priority=urgent"))).toEqual({});
  });
  it("trims and caps the search text at the server limit", () => {
    expect(parseIssueFilters(qs("q=%20%20bug%20%20"))).toEqual({ q: "bug" });
    expect(parseIssueFilters(qs(`q=${"x".repeat(300)}`)).q).toHaveLength(SEARCH_MAX);
  });
  it("ignores unrelated params", () => {
    expect(parseIssueFilters(qs("view=list&page=3"))).toEqual({});
  });
});

describe("parsePage", () => {
  it("accepts positive integers only", () => {
    expect(parsePage("3")).toBe(3);
    for (const bad of [null, undefined, "", "0", "-2", "abc", "2.5", "NaN"]) expect(parsePage(bad)).toBe(1);
  });
  it("caps absurd values", () => {
    expect(parsePage("99999999")).toBe(10000);
  });
});

describe("withIssueFilters", () => {
  it("writes filters and page, preserving unrelated params like `view`", () => {
    const next = withIssueFilters(qs("view=list"), { q: "api", priority: "URGENT" }, 2);
    expect(next.get("view")).toBe("list");
    expect(next.get("q")).toBe("api");
    expect(next.get("priority")).toBe("URGENT");
    expect(next.get("page")).toBe("2");
  });
  it("removes empty filters and page 1", () => {
    const next = withIssueFilters(qs("view=list&q=old&status=DONE&page=4"), { status: "" }, 1);
    expect(next.toString()).toBe("view=list");
  });
  it("does not mutate the params it was given", () => {
    const base = qs("q=a");
    withIssueFilters(base, {}, 1);
    expect(base.get("q")).toBe("a");
  });
  it("round-trips through parseIssueFilters", () => {
    const filters = { q: "fix", status: "TODO", priority: "LOW", assigneeId: "u9", labelId: "l2" } as const;
    expect(parseIssueFilters(withIssueFilters(qs(""), filters, 5))).toEqual(filters);
  });
  it("trims search text when writing so typing a trailing space does not change the URL", () => {
    expect(withIssueFilters(qs(""), { q: "foo " }).get("q")).toBe("foo");
  });
});

describe("hasActiveFilters", () => {
  it("is true only when some filter has a value", () => {
    expect(hasActiveFilters({})).toBe(false);
    expect(hasActiveFilters({ q: "", status: "" })).toBe(false);
    expect(hasActiveFilters({ priority: "HIGH" })).toBe(true);
  });
});
