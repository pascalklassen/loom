import { createFileRoute, Link } from "@tanstack/react-router";
import { TicksView } from "../live/ticks-view.tsx";
import { ticksSearch } from "../search.ts";
import { PageFrame } from "../workbench/page-frame.tsx";
import { PlaceholderPage } from "../workbench/placeholder-page.tsx";

// Diagnostics: the phase 1 live stream, kept for the e2e journeys.
export const Route = createFileRoute("/ticks")({
  validateSearch: ticksSearch,
  component: Ticks,
});

function Ticks() {
  const { rate } = Route.useSearch();
  return (
    <PageFrame>
      <PlaceholderPage title="Ticks" note="A live stream from the server, for diagnostics.">
        <p className="flex gap-3 text-row">
          Rate:
          {[1, 2, 5, 10, 20].map((r) => (
            <Link
              key={r}
              to="/ticks"
              search={(prev) => ({ ...prev, rate: r })}
              className="underline-offset-4 hover:underline data-[status=active]:font-semibold"
              activeOptions={{ includeSearch: true }}
            >
              {r}/s
            </Link>
          ))}
        </p>
        <div className="text-row">
          <TicksView rate={rate} />
        </div>
      </PlaceholderPage>
    </PageFrame>
  );
}
