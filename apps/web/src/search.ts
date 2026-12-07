// Search params, typed and validated (docs/decisions/frontend-state.md).

import { tickRate } from "@loom/contract";
import { z } from "zod";

/** `/ticks?rate=`: a rate the server accepts; anything else falls back to 5. */
export const ticksSearch = z.object({ rate: z.coerce.number().pipe(tickRate).catch(5) });

/** What the "beside" pane shows: `chat:<id>` for now. More kinds arrive with their screens. */
export const besideTarget = z.string().regex(/^chat:[\w-]+$/);
export type BesideTarget = z.infer<typeof besideTarget>;

/**
 * Search params every place shares. `beside` opens the beside pane and is kept
 * across navigations until it is closed; a malformed value is dropped.
 */
export const shellSearch = z.object({ beside: besideTarget.optional().catch(undefined) });
