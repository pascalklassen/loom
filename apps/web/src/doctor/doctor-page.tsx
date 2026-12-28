// Doctor: what Loom needs on this machine, a page Settings links to. On the
// first run it starts with "Before you start", which the start page points at,
// and it ends with the server's health and the live updates from it, for
// diagnosing a connection.

import { Button } from "@loom/ui/components/button";
import { useLive } from "../live/live-store.ts";
import { liveUpdatesSource } from "../live/ticks.ts";
import { useSaveSettings, useSettings } from "../settings/settings-query.ts";
import { Page } from "../shell/page.tsx";
import { DoctorChecks } from "./doctor-checks.tsx";
import { ServerStatus } from "./server-status.tsx";

export function DoctorPage() {
  return (
    <Page
      title="Doctor"
      note="What Loom needs on this machine, checked. Each problem comes with a fix."
    >
      <BeforeYouStart />
      <DoctorChecks />
      <LiveUpdates />
    </Page>
  );
}

/** The first run's note: these checks come first, and Done says they've been seen. */
function BeforeYouStart() {
  const settings = useSettings();
  const save = useSaveSettings();
  if (settings?.firstRunDone !== false) return null;
  return (
    <section
      aria-labelledby="before-you-start"
      className="flex items-center gap-3 rounded-xl p-4 shadow-card"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 id="before-you-start" className="text-row font-semibold">
          Before you start
        </h2>
        <p className="text-row text-muted-foreground">
          Fix what fails below, or come back to it later from Doctor in Settings.
        </p>
      </div>
      <Button size="sm" onClick={() => save({ firstRunDone: true })}>
        Done
      </Button>
    </section>
  );
}

/** A test stream from the server, which shows whether this window's live connection holds. */
function LiveUpdates() {
  const ticks = useLive(liveUpdatesSource());
  return (
    <section aria-labelledby="live-updates" className="flex flex-col gap-1">
      <h2 id="live-updates" className="text-row font-medium">
        Live updates
      </h2>
      <p className="text-row text-muted-foreground">
        The server streams every change to each window and browser. Its test stream has ticked{" "}
        <output data-testid="tick-count">{ticks.value?.count ?? "…"}</output> times here.
      </p>
      <p className="text-row">
        Connection:{" "}
        <span data-testid="live-status">
          {ticks.status === "reconnecting" ? "reconnecting…" : ticks.status}
        </span>
      </p>
      <ServerStatus />
    </section>
  );
}
