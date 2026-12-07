import { createFileRoute, Link } from "@tanstack/react-router";
import { TicksView } from "../live/ticks-view.tsx";
import { ticksSearch } from "../search.ts";

export const Route = createFileRoute("/ticks")({
  validateSearch: ticksSearch,
  component: Ticks,
});

function Ticks() {
  const { rate } = Route.useSearch();
  return (
    <>
      <h1>Ticks</h1>
      <p>
        Rate:{" "}
        {[1, 2, 5, 10, 20].map((r) => (
          <span key={r}>
            <Link to="/ticks" search={{ rate: r }}>
              {r}/s
            </Link>{" "}
          </span>
        ))}
      </p>
      <TicksView rate={rate} />
    </>
  );
}
