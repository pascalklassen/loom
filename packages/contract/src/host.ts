// Messages between the server and the process that started it (Electron main
// over `parentPort`, or any Node parent over IPC). Not part of the wire.

import { z } from "zod";

export const serverToHost = z.discriminatedUnion("type", [
  /** Sent once, when the server listens. */
  z.object({ type: z.literal("ready"), port: z.int().positive(), secret: z.string().min(1) }),
  z.object({ type: z.literal("login-code"), requestId: z.string(), code: z.string() }),
  /** The server can't start, and starting it again won't help: another server holds its data folder. */
  z.object({ type: z.literal("refused"), reason: z.string() }),
  /** Why a restart now would cut work off, or null when nothing would be. */
  z.object({ type: z.literal("busy"), requestId: z.string(), reason: z.string().nullable() }),
  /** The person's GitHub token from `gh auth token`, or null when gh has none. */
  z.object({
    type: z.literal("github-token"),
    requestId: z.string(),
    token: z.string().nullable(),
  }),
]);
export type ServerToHost = z.infer<typeof serverToHost>;

export const hostToServer = z.discriminatedUnion("type", [
  /** Asks for a one-time login code for "Open in browser". */
  z.object({ type: z.literal("login-code"), requestId: z.string() }),
  /** Asks whether work is under way, before an update restarts the app. */
  z.object({ type: z.literal("busy"), requestId: z.string() }),
  /** Asks for the person's GitHub token, for the updater to read the private
   * releases (docs/decisions/stack-and-tooling.md, "Packaging"). */
  z.object({ type: z.literal("github-token"), requestId: z.string() }),
]);
export type HostToServer = z.infer<typeof hostToServer>;

/**
 * `server.json` in the data folder (docs/decisions/loopback-security.md,
 * "Credentials"): the server that holds the folder. The server writes it; the
 * `loom` command reads it to find the server and its owner token.
 */
export const serverFile = z.object({
  pid: z.int().positive(),
  /** 0 while the server is starting. */
  port: z.int().nonnegative(),
  contractVersion: z.int(),
  /** The launch secret: the owner's bearer token. Empty while starting. */
  secret: z.string(),
  /** Milliseconds since the epoch. */
  startedAt: z.int().nonnegative(),
});
export type ServerFile = z.infer<typeof serverFile>;

export const serverFileName = "server.json";
