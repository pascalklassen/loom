// The day where Loom runs, over the wire, with a clock that is set by hand.

import type { Day } from "@loom/contract";
import { expect, test } from "vitest";
import { spawnServer } from "./testing/spawn-server.ts";
import { connectClient } from "./testing/ws-client.ts";

const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 59);

test("today moves on at midnight, once, and not before", async () => {
  const server = await spawnServer([], { clock: at(28, 9) });
  const loom = await connectClient(server);
  try {
    const days: Day[] = [];
    const stream = await loom.client.system.today();
    const next = async () => {
      const event = await stream.next();
      if (!event.done) days.push(event.value.data);
    };
    await next();
    await server.setClock(at(28, 23));
    await server.setClock(at(29, 0));
    await next();
    // As on a computer that slept through a few of them.
    await server.setClock(at(29, 20));
    await server.setClock(new Date(2027, 0, 2));
    await next();
    expect(days).toEqual(["2026-12-28", "2026-12-29", "2027-01-02"]);
  } finally {
    loom.close();
    await server.stop();
  }
});
