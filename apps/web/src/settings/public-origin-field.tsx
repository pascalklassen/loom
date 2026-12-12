// Settings → Remote access (plan step 6.3): the `https:` origin Tailscale
// Serve reaches this Loom at. The server reads it at start, so a change
// applies the next time Loom starts. The Doctor's "Remote access" check says
// whether it works.

import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { normalizePublicOrigin, publicOriginProblem } from "@loom/contract";
import { useState } from "react";

export function PublicOriginField({
  origins,
  onSave,
}: {
  origins: readonly string[];
  onSave: (origins: string[]) => void;
}) {
  const stored = origins[0] ?? "";
  const [value, setValue] = useState(stored);
  const [tried, setTried] = useState(false);
  const next = normalizePublicOrigin(value);
  const problem = next === "" ? null : publicOriginProblem(next);
  const unchanged = next === stored;
  return (
    <section aria-labelledby="public-origin-label" className="flex flex-col gap-2">
      {/* A label, not only aria-labelledby: axe drops a labelling heading scrolled out of a
          small panel's view (label-title-only); a label counts wherever it sits. */}
      <h2 id="public-origin-label" className="text-row font-medium">
        <label htmlFor="public-origin">Remote access</label>
      </h2>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (problem) return;
          // Keeps any further origins set some other way.
          onSave(next === "" ? origins.slice(1) : [next, ...origins.slice(1)]);
          setValue(next);
        }}
      >
        <Input
          id="public-origin"
          aria-invalid={tried && problem !== null}
          aria-describedby="public-origin-note"
          placeholder="https://your-computer.your-tailnet.ts.net"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setTried(false);
          }}
        />
        <Button type="submit" size="sm" variant="outline" disabled={unchanged}>
          Save
        </Button>
      </form>
      <p id="public-origin-note" className="text-2xs text-muted-foreground">
        {tried && problem
          ? problem
          : "The address Tailscale Serve gives this computer, for opening Loom on your phone. It applies the next time Loom starts. The Doctor checks it."}
      </p>
    </section>
  );
}
