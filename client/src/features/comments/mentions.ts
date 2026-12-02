import type { Member } from "@/types/user.types";

// The API stores mentions as @[userId] and notifies only org members.
export const MENTION_SPLIT = /(@\[[a-z0-9]+\])/gi;
const MENTION_ID = /^@\[([a-z0-9]+)\]$/i;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "@Ada Lovelace thanks" -> "@[cuid] thanks" (longest names first so "Ann Lee" wins over "Ann"). */
export function encodeMentions(text: string, members: Member[]): string {
  let out = text;
  for (const m of [...members].sort((a, b) => b.user.name.length - a.user.name.length)) {
    out = out.replace(new RegExp(`@${escapeRegExp(m.user.name)}(?![\\w])`, "g"), `@[${m.userId}]`);
  }
  return out;
}

/** "@[cuid]" -> "@Ada Lovelace" (used when editing an existing comment). */
export function decodeMentions(body: string, members: Member[]): string {
  const names = new Map(members.map((m) => [m.userId, m.user.name]));
  return body.replace(/@\[([a-z0-9]+)\]/gi, (_, id: string) => `@${names.get(id) ?? "unknown"}`);
}

export const mentionUserId = (part: string): string | null => MENTION_ID.exec(part)?.[1] ?? null;
