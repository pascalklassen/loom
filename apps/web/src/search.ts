// Search params, typed and validated (docs/decisions/frontend-state.md).

import { panelKind, tickRate } from "@loom/contract";
import { z } from "zod";
import { isTab, tabParams } from "./workbench/panel-kinds.ts";

/** `/ticks?rate=`: a rate the server accepts; anything else falls back to 5. */
export const ticksSearch = z.object({ rate: z.coerce.number().pipe(tickRate).catch(5) });

/** A tab's id (`settings`, `file:src/app.ts`); see `panelId` in the workbench. */
export const tabId = z.string().refine((id) => tabParams(id) !== undefined);

/** A dockable panel's kind (`inbox`), as opposed to a tab's. */
export const dockablePanel = panelKind.refine((kind) => !isTab(kind));
export type DockablePanel = z.infer<typeof dockablePanel>;

/**
 * The workbench's search params: `tab` is the active tab, the one thing about
 * the layout the URL holds; `thread` is the Session the Agent panel shows
 * (docs/decisions/sessions-and-transcripts.md); `panel` is a panel a link
 * asked to show, such as the Needs-you inbox (docs/decisions/frontend-state.md).
 * A malformed value is dropped.
 */
export const workbenchSearch = z.object({
  tab: tabId.optional().catch(undefined),
  thread: z.string().min(1).optional().catch(undefined),
  panel: dockablePanel.optional().catch(undefined),
});
export type WorkbenchSearch = z.infer<typeof workbenchSearch>;
