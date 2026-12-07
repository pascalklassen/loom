import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { KitPreview } from "../kit-preview.tsx";
import { TicksView } from "../live/ticks-view.tsx";
import { orpc } from "../rpc/client.ts";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const health = useQuery(orpc.system.health.queryOptions());
  return (
    <div className="flex flex-col gap-4 p-6">
      <h1 className="text-xl font-semibold">Loom</h1>
      <p data-testid="health">
        Server:{" "}
        {health.data
          ? `${health.data.status}, contract v${health.data.contractVersion}`
          : health.isError
            ? "unreachable"
            : "…"}
      </p>
      <TicksView rate={1} />
      <KitPreview />
    </div>
  );
}
