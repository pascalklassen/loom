import { useLive } from "./live-store.ts";
import { ticksSource } from "./ticks.ts";

export function TicksView({ rate }: { rate: number }) {
  const ticks = useLive(ticksSource(rate));
  return (
    <section aria-label="Ticks">
      <p>
        Ticks at {rate}/s: <output data-testid="tick-count">{ticks.value?.count ?? "…"}</output>
      </p>
      <p data-testid="live-status">
        {ticks.status === "reconnecting" ? "reconnecting…" : ticks.status}
      </p>
    </section>
  );
}
