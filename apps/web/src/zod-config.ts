// The CSP (default-src 'self') forbids eval. Zod's JIT probes for it with
// `Function("")` on the first parse, which the browser reports as a violation;
// jitless skips the probe. main.tsx calls this before anything parses.

import { z } from "zod";

export function configureZod(): void {
  z.config({ jitless: true });
}
