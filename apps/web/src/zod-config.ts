// The CSP (default-src 'self') forbids eval. Zod's JIT probes for it with
// `Function("")` when it builds an object schema, and modules build schemas as
// they load (the contract, route search params). So this runs as a side effect
// and main.tsx imports it first, before any module that defines a schema.

import { z } from "zod";

z.config({ jitless: true });
