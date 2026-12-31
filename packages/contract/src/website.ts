// What Loom asks a website for, on the person's behalf.

import { z } from "zod";
import { defineContract, procedure } from "./procedure.ts";

/** Longer ones are cut. */
export const longestWebsiteTitle = 300;

export const websiteContract = defineContract({
  /**
   * What the page at an address calls itself, for a link to it. Only for an address the
   * person pastes from elsewhere, never for one that comes from Loom itself, which an agent
   * may have written (docs/adr/0007-agents-see-one-project.md). Null when there is none to be
   * had: the answer doesn't say why, as it would tell of what is there.
   */
  title: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ address: z.string().min(1).max(8000) }))
    .output(z.object({ title: z.string().min(1).max(longestWebsiteTitle).nullable() })),
});
