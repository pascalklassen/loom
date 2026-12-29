// Whether Loom is there. The computer may be asleep: then a call doesn't fail, it hangs. And
// what answers at its address may be somebody else, such as a tunnel's own error page or a
// hotel's sign-in, also with a 200.

import { z } from "zod";

/** `signed-out`: Loom is there, and doesn't know this device, or no more. */
export type LoomIs = "awake" | "asleep" | "signed-out";

/** Long enough for a phone whose network has to wake up first. */
const thereMs = 6_000;

/** What Loom says to anyone, signed in or not (apps/server/src/front.ts). */
const itsStatus = z.object({ server: z.string().startsWith("Loom"), signedIn: z.boolean() });

export async function isLoomThere(ask: typeof fetch = fetch): Promise<LoomIs> {
  try {
    const signal = AbortSignal.timeout(thereMs);
    const answer = await ask("/auth/status", { cache: "no-store", redirect: "error", signal });
    if (!answer.ok) return "asleep";
    return itsStatus.parse(await answer.json()).signedIn ? "awake" : "signed-out";
  } catch {
    return "asleep";
  }
}
