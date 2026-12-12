// Doctor: what Loom needs on this machine, opened as a single tab in the
// workbench (plan step 8.3). On the first run it starts with "Before you
// start", which the empty workspace tree points at (plan step 8.18), and it
// ends with the live updates from the server, for diagnosing a connection.

import { Button } from "@loom/ui/components/button";
import { useLive } from "../live/live-store.ts";
import { liveUpdatesSource } from "../live/ticks.ts";
import { useSaveSettings, useSettings } from "../settings/settings-query.ts";
import { TabPage } from "../workbench/tab-page.tsx";
import { DoctorChecks } from "./doctor-checks.tsx";

export function DoctorPage() {
  return (
    <TabPage
      title="Doctor"
      note="What Loom needs on this machine, checked. Each problem comes with a fix."
    >
      <BeforeYouStart />
      <DoctorChecks />
      <LiveUpdates />
    </TabPage>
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
      className="flex items-center gap-3 rounded-lg border bg-card p-4"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 id="before-you-start" className="text-row font-semibold">
          Before you start
        </h2>
        <p className="text-row text-muted-foreground">
          Fix what fails below, or come back to it later from Doctor in the top bar.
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
    </section>
  );
}
