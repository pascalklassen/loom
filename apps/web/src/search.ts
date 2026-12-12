// Search params, typed and validated (docs/decisions/frontend-state.md).

import { tickRate } from "@loom/contract";
import { z } from "zod";
import { tabParams } from "./workbench/panel-kinds.ts";

/** `/ticks?rate=`: a rate the server accepts; anything else falls back to 5. */
export const ticksSearch = z.object({ rate: z.coerce.number().pipe(tickRate).catch(5) });

/** A tab's id (`settings`, `file:src/app.ts`); see `panelId` in the workbench. */
export const tabId = z.string().refine((id) => tabParams(id) !== undefined);

/**
 * The workbench's search params: `tab` is the active tab, the one thing about
 * the layout the URL holds. A malformed value is dropped.
 */
export const workbenchSearch = z.object({ tab: tabId.optional().catch(undefined) });
export type WorkbenchSearch = z.infer<typeof workbenchSearch>;
