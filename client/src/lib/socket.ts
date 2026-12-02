import { io, type Socket } from "socket.io-client";
import { tokenStore } from "./axios";

const url = import.meta.env.VITE_SOCKET_URL as string | undefined;
// `auth` is a function so every (re)connect attempt sends the *current* access token.
const opts = { autoConnect: false, withCredentials: true, auth: (cb: (data: object) => void) => cb({ token: tokenStore.get() }) };

export const socket: Socket = url ? io(url, opts) : io(opts);

export const SOCKET_EVENTS = {
  ISSUE_CREATED: "issue:created",
  ISSUE_UPDATED: "issue:updated",
  COMMENT_CREATED: "comment:created",
  PULL_REQUEST_UPDATED: "pullRequest:updated", // emitted by the GitHub webhook pipeline (server Part 8)
} as const;
