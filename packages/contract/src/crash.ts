// A screen that crashed, as the window that drew it tells the server, and what became of
// the report. The server files it as an issue on Loom's own GitHub repository, which is
// public: what of this goes out is decided there (apps/server/src/crashes/ticket.ts).

import { z } from "zod";
import { defineContract, procedure } from "./procedure.ts";

export const crashReport = z.object({
  /** The error's class, such as "TypeError". */
  name: z.string().max(200),
  message: z.string().max(4_000),
  /** Where it was thrown, without the message that browsers put before it. */
  stack: z.string().max(40_000),
  /** React's own stack: which component was in which. */
  components: z.string().max(40_000),
  /** The route's pattern, "/pages/$pageId/", never the address. Null where there is no route. */
  route: z.string().max(200).nullable(),
  /** What the address asked for besides, by name alone: "history". */
  asked: z.array(z.string().max(100)).max(20),
  window: z.enum(["desktop", "browser"]),
  /** The person wants it filed, whatever Loom this is. */
  insisted: z.boolean(),
});
export type CrashReport = z.infer<typeof crashReport>;

const ticket = { number: z.int().positive(), url: z.url() };

export const crashOutcome = z.discriminatedUnion("state", [
  z.object({ state: z.literal("filed"), ...ticket }),
  /** The same crash has an open issue. */
  z.object({ state: z.literal("known"), ...ticket }),
  /** It has one that is closed, and this Loom is from before that. */
  z.object({ state: z.literal("closed"), ...ticket }),
  /** Not filed by itself: `changed` code isn't what others have, or nothing says which Loom this is. */
  z.object({ state: z.literal("held"), why: z.enum(["changed", "unknown"]) }),
  z.object({ state: z.literal("failed"), why: z.enum(["no-gh", "signed-out", "unreachable"]) }),
]);
export type CrashOutcome = z.infer<typeof crashOutcome>;

export const crashContract = defineContract({
  report: procedure({ permission: "operate", callers: ["person"] })
    .input(crashReport)
    .output(crashOutcome),
});
