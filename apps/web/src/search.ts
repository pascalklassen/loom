// Search params, typed and validated.

import { z } from "zod";
import { tabParams } from "./workbench/panel-kinds.ts";

/** A tab's id (`file:src/app.ts`); see `panelId` in the workbench. */
const tabId = z.string().refine((id) => tabParams(id) !== undefined);

/**
 * What Code's address says beyond the checkout: `tab` is the active tab, the
 * one thing about the layout it holds; `panel` is the tool of the left area a
 * link asked to show. A malformed value is dropped.
 */
export const codeSearch = z.object({
  tab: tabId.optional().catch(undefined),
  panel: z.enum(["files", "changes"]).optional().catch(undefined),
});
export type CodeSearch = z.infer<typeof codeSearch>;
