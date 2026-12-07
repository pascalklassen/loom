import type { Tick, TicksSnapshot } from "@loom/contract";
import { client } from "../rpc/client.ts";
import type { LiveSource } from "./live-store.ts";

export function ticksSource(rate: number): LiveSource<TicksSnapshot, Tick> {
  return {
    key: `system.ticks:${rate}`,
    open: (resumeFrom, signal) => {
      const events = client.system.ticks({ rate }, { lastEventId: resumeFrom, signal });
      return (async function* () {
        yield* await events;
      })();
    },
    apply: (value, tick) => ({ ...value, count: tick.count }),
  };
}
