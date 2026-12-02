import { describe, expect, it } from "vitest";
import { decodeMentions, encodeMentions, mentionUserId, MENTION_SPLIT } from "../../src/features/comments/mentions";
import type { Member } from "../../src/types/user.types";

const member = (userId: string, name: string): Member => ({
  id: `m_${userId}`, userId, organizationId: "org1", role: "MEMBER", createdAt: "2026-01-01T00:00:00.000Z",
  user: { id: userId, name, email: `${userId}@x.dev` },
});
const members = [member("u1", "Ann"), member("u2", "Ann Lee"), member("u3", "Ada Lovelace"), member("u4", "R. J. (Bob)")];

describe("encodeMentions", () => {
  it("replaces @Name with the @[userId] syntax the API parses", () => {
    expect(encodeMentions("hi @Ada Lovelace, thanks", members)).toBe("hi @[u3], thanks");
  });
  it("prefers the longest matching name (Ann Lee over Ann)", () => {
    expect(encodeMentions("@Ann Lee and @Ann", members)).toBe("@[u2] and @[u1]");
  });
  it("does not mention Ann inside a longer word", () => {
    expect(encodeMentions("@Annabel is not Ann", members)).toBe("@Annabel is not Ann");
  });
  it("escapes regex characters in names", () => {
    expect(encodeMentions("ping @R. J. (Bob)!", members)).toBe("ping @[u4]!");
  });
  it("leaves text without mentions untouched", () => {
    expect(encodeMentions("no mentions here", members)).toBe("no mentions here");
  });
});

describe("decodeMentions", () => {
  it("round-trips encode -> decode", () => {
    const text = "@Ada Lovelace please review, cc @Ann";
    expect(decodeMentions(encodeMentions(text, members), members)).toBe(text);
  });
  it("shows @unknown for users who are no longer members", () => {
    expect(decodeMentions("hello @[gone1]", members)).toBe("hello @unknown");
  });
});

describe("mention parsing helpers", () => {
  it("splits a body into text and mention parts", () => {
    expect("a @[u1] b".split(MENTION_SPLIT)).toEqual(["a ", "@[u1]", " b"]);
  });
  it("extracts the user id only from a whole mention token", () => {
    expect(mentionUserId("@[u1]")).toBe("u1");
    expect(mentionUserId("x@[u1]")).toBeNull();
    expect(mentionUserId("@Ann")).toBeNull();
  });
});
