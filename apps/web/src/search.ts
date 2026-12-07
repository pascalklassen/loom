// Search params, typed and validated (docs/decisions/frontend-state.md).

import { tickRate } from "@loom/contract";
import { z } from "zod";

/** `/ticks?rate=`: a rate the server accepts; anything else falls back to 5. */
export const ticksSearch = z.object({ rate: z.coerce.number().pipe(tickRate).catch(5) });
