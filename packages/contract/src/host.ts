// Messages between the server and the process that started it (Electron main
// over `parentPort`, or any Node parent over IPC). Not part of the wire.

import { z } from "zod";
import { reminded } from "./reminder.ts";
import { language } from "./settings.ts";

/** A Page to take pictures of, as far as the agent that asks sees what is in it. */
export const pageDrawn = z.object({
  kind: z.literal("page"),
  /** The Databases and Custom blocks it may see all of, by their Pages; others are only said to be there. */
  mayDraw: z.array(z.uuid()),
  /** Which part of a long one, from its top. */
  part: z.int().positive(),
});
export type PageDrawn = z.infer<typeof pageDrawn>;

export const serverToHost = z.discriminatedUnion("type", [
  /** Sent once, when the server listens. */
  z.object({ type: z.literal("ready"), port: z.int().positive(), secret: z.string().min(1) }),
  z.object({ type: z.literal("login-code"), requestId: z.string(), code: z.string() }),
  /** The language Loom speaks: first of all, and each time the person picks another. */
  z.object({ type: z.literal("language"), language }),
  /** The server can't start, and starting it again won't help: another server holds its data
   * folder, or its database couldn't be backed up before an update. */
  z.object({ type: z.literal("refused"), reason: z.string() }),
  /** Why a restart now would cut work off, or null when nothing would be. */
  z.object({ type: z.literal("busy"), requestId: z.string(), reason: z.string().nullable() }),
  /** The person's GitHub token from `gh auth token`, or null when gh has none. */
  z.object({
    type: z.literal("github-token"),
    requestId: z.string(),
    token: z.string().nullable(),
  }),
  /** A day is near: for a notification of the system's, whose click opens `path`. */
  z.object({
    type: z.literal("remind"),
    id: reminded.shape.id,
    title: z.string(),
    body: z.string(),
    path: z.string(),
  }),
  /** The clock stands where it was set, and what fell due by then is done. */
  z.object({ type: z.literal("clock"), requestId: z.string() }),
  /** Asks for pictures of a Page, for the agent that wrote it. */
  z.object({
    type: z.literal("draw"),
    requestId: z.string(),
    /** In the place of the launch secret: what it is drawn from, to be read and no more. */
    key: z.string().min(1),
    pageId: z.uuid(),
    what: z.discriminatedUnion("kind", [
      z.object({
        /** A Custom block: what its code draws. */
        kind: z.literal("block"),
        /** The rows it draws (`BlockRows` of `@loom/blocks`) as JSON, as far as that agent sees them; null for none. */
        rows: z.string().nullable(),
      }),
      pageDrawn,
    ]),
  }),
]);
export type ServerToHost = z.infer<typeof serverToHost>;

/** How it looks: in light and in dark, and as narrow as on a phone. */
export const drawnView = z.enum(["light", "dark", "narrow"]);
export type DrawnView = z.infer<typeof drawnView>;

/** What a Page, or the code of a Custom block, draws. */
export const drawn = z.object({
  /** PNGs in base64; none where it drew nothing in time. */
  pictures: z.array(z.object({ view: drawnView, data: z.string() })),
  /** What failed in it, in its own words, each once. */
  troubles: z.array(z.string()),
  /** In how many parts the longest of its views comes; one for a block. */
  parts: z.int().positive(),
});
export type Drawn = z.infer<typeof drawn>;

export const hostToServer = z.discriminatedUnion("type", [
  /** Asks for a one-time login code for "Open in browser". */
  z.object({ type: z.literal("login-code"), requestId: z.string() }),
  /** Asks whether work is under way, before an update restarts the app. */
  z.object({ type: z.literal("busy"), requestId: z.string() }),
  /** Asks for the person's GitHub token, for the updater to read the private
   * releases. */
  z.object({ type: z.literal("github-token"), requestId: z.string() }),
  /** The person opened what a reminder is about. */
  z.object({ type: z.literal("reminder-seen"), id: reminded.shape.id }),
  /** Sets the clock of a server started with `--clock`, for tests; milliseconds since the epoch. */
  z.object({ type: z.literal("clock"), requestId: z.string(), at: z.int() }),
  /** The pictures that `draw` asked for; null when the host couldn't make them. */
  z.object({
    type: z.literal("drawn"),
    requestId: z.string(),
    drawn: drawn.nullable(),
  }),
]);
export type HostToServer = z.infer<typeof hostToServer>;
/** What the desktop app shows of a reminder. */
export type HostReminder = Omit<Extract<ServerToHost, { type: "remind" }>, "type">;

/**
 * `server.json` in the data folder: the server that holds the folder. The
 * server writes it; the `loom` command reads it to find the server and its
 * owner token.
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
