// Messages between the server and the process that started it (Electron main
// over `parentPort`, or any Node parent over IPC). Not part of the wire.

import { z } from "zod";

export const serverToHost = z.discriminatedUnion("type", [
  /** Sent once, when the server listens. */
  z.object({ type: z.literal("ready"), port: z.int().positive(), secret: z.string().min(1) }),
  z.object({ type: z.literal("login-code"), requestId: z.string(), code: z.string() }),
]);
export type ServerToHost = z.infer<typeof serverToHost>;

export const hostToServer = z.discriminatedUnion("type", [
  /** Asks for a one-time login code for "Open in browser". */
  z.object({ type: z.literal("login-code"), requestId: z.string() }),
]);
export type HostToServer = z.infer<typeof hostToServer>;
