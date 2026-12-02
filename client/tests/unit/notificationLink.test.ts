import { describe, expect, it } from "vitest";
import { notificationTarget } from "../../src/features/notifications/notificationLink";
import { describeNotification } from "../../src/utils/formatters";
import type { AppNotification } from "../../src/types/user.types";

const n = (payload: AppNotification["payload"], type = "COMMENT"): AppNotification => ({ id: "n1", type, payload, readAt: null, createdAt: "2026-01-01T00:00:00.000Z" });

describe("notificationTarget", () => {
  it("falls back to the current organization when the API sends no organizationId", () => {
    expect(notificationTarget(n({ issueId: "i1" }), "org1")).toEqual({ href: "/o/org1/issues/i1", crossOrg: false });
  });
  it("uses the notification's own organization when present", () => {
    expect(notificationTarget(n({ issueId: "i1", organizationId: "org2" }), "org1", ["org1", "org2"])).toEqual({ href: "/o/org2/issues/i1", crossOrg: true });
  });
  it("uses the notification row's organizationId (what the API sends) over the payload", () => {
    expect(notificationTarget({ ...n({ issueId: "i1" }), organizationId: "org2" }, "org1", ["org1", "org2"])).toEqual({ href: "/o/org2/issues/i1", crossOrg: true });
  });
  it("refuses to link into an organization the user is no longer a member of", () => {
    expect(notificationTarget(n({ issueId: "i1", organizationId: "org9" }), "org1", ["org1"])).toEqual({ href: null, crossOrg: true });
  });
  it("has no target without an issue", () => {
    expect(notificationTarget(n({}), "org1")).toEqual({ href: null, crossOrg: false });
  });
  it("encodes path segments", () => {
    expect(notificationTarget(n({ issueId: "a/b" }), "org1").href).toBe("/o/org1/issues/a%2Fb");
  });
});

describe("describeNotification", () => {
  it("describes each known type and falls back for unknown ones", () => {
    expect(describeNotification(n({ title: "Fix login" }, "MENTION"))).toBe("You were mentioned in “Fix login”");
    expect(describeNotification(n({}, "COMMENT"))).toBe("New comment on an issue");
    expect(describeNotification(n({}, "SOMETHING_NEW"))).toBe("something new");
  });
});
