import { useQuery } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";

/** The server's health: on Doctor, and in Code's status bar. */
export function ServerStatus() {
  const health = useQuery(orpc.system.health.queryOptions());
  const state = health.data ? "ok" : health.isError ? "unreachable" : "checking";
  return (
    <p className="flex items-center gap-2 text-2xs text-muted-foreground">
      <span
        aria-hidden
        className={`size-1.5 rounded-full ${state === "ok" ? "bg-ok" : state === "unreachable" ? "bg-destructive" : "bg-muted-foreground"}`}
      />
      <span data-testid="health">
        {health.data
          ? `Server ${health.data.status}, contract v${health.data.contractVersion}`
          : health.isError
            ? "Server unreachable"
            : "Checking server…"}
      </span>
    </p>
  );
}
