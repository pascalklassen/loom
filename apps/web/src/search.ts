// Search params, typed and validated.

import { linesFrom } from "@loom/contract";
import { z } from "zod";
import { tabParams } from "./workbench/panel-kinds.ts";
import { sideSections } from "./workbench/right-sidebar-store.ts";

/** A tab's id (`file:src/app.ts`); see `panelId` in the workbench. */
const tabId = z.string().refine((id) => tabParams(id) !== undefined);

/**
 * What Code's address says beyond the checkout: `tab` is the active tab, the
 * one thing about the layout it holds; `lines` are lines of its file that a link asked
 * for (`L40-L52`), `rewritten` once they are only near the ones it meant; `panel` is Files, Changes or Search, when a
 * link asked for one; `chat` is the chat beside the code, a Session's id or `new`. A
 * malformed value is dropped.
 */
export const codeSearch = z.object({
  tab: tabId.optional().catch(undefined),
  lines: z
    .string()
    .refine((lines) => linesFrom(lines) !== null)
    .optional()
    .catch(undefined),
  rewritten: z.literal(true).optional().catch(undefined),
  panel: z.enum(sideSections).optional().catch(undefined),
  chat: z.string().min(1).optional().catch(undefined),
});
export type CodeSearch = z.infer<typeof codeSearch>;

/**
 * What a Page's address says beyond the Page: `history` is its history beside it,
 * the list alone (`all`) or with the Version of that id in the Page's place; `chat` is
 * the chat beside it, a Session's id or `new`. With both, the history shows. `view` is
 * the View of a Database that shows, when it isn't the first; `row` is a row of a View on it
 * that shows beside it, in the chat's place, or with `rowIn` over it, in the center.
 */
export const pageSearch = z.object({
  history: z
    .union([z.literal("all"), z.coerce.number().int().positive()])
    .optional()
    .catch(undefined),
  chat: z.string().min(1).optional().catch(undefined),
  view: z.string().min(1).optional().catch(undefined),
  row: z.string().min(1).optional().catch(undefined),
  rowIn: z.literal("center").optional().catch(undefined),
});
export type PageSearch = z.infer<typeof pageSearch>;
