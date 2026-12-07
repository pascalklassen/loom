import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { TicksView } from "../live/ticks-view.tsx";
import { orpc } from "../rpc/client.ts";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const health = useQuery(orpc.system.health.queryOptions());
  return (
    <>
      <h1>Loom</h1>
      <p data-testid="health">
        Server:{" "}
        {health.data
          ? `${health.data.status}, contract v${health.data.contractVersion}`
          : health.isError
            ? "unreachable"
            : "…"}
      </p>
      <TicksView rate={1} />
    </>
  );
}
