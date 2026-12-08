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
]);
export type ServerToHost = z.infer<typeof serverToHost>;

export const hostToServer = z.discriminatedUnion("type", [
  /** Asks for a one-time login code for "Open in browser". */
  z.object({ type: z.literal("login-code"), requestId: z.string() }),
  /** Asks whether work is under way, before an update restarts the app. */
  z.object({ type: z.literal("busy"), requestId: z.string() }),
]);
export type HostToServer = z.infer<typeof hostToServer>;
