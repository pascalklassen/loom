// Settings → Remote access: the `https:` origin Tailscale Serve reaches this
// Loom at. The server reads it at start, so a change applies the next time Loom
// starts. Doctor's "Remote access" check says whether it works.

import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { normalizePublicOrigin, publicOriginProblem } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { useState } from "react";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

export function RemoteAccessSection() {
  const settings = useSettings();
  const save = useSaveSettings();
  if (!settings) return null;
  return (
    // A label, not only aria-labelledby: axe drops a labelling heading scrolled out of a
    // small panel's view (label-title-only); a label counts wherever it sits.
    <Section id="remote-access" title={<label htmlFor="public-origin">Remote access</label>}>
      <PublicOriginField
        key={`origins ${settings.publicOrigins.join(" ")}`}
        origins={settings.publicOrigins}
        onSave={(publicOrigins) => save({ publicOrigins })}
      />
    </Section>
  );
}

function PublicOriginField({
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
    <div className="flex flex-col gap-2">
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
      <p
        id="public-origin-note"
        className={cn("text-2xs", tried && problem ? "text-destructive" : "text-muted-foreground")}
      >
        {tried && problem
          ? problem
          : "The address Tailscale Serve gives this computer, for opening Loom on your phone. It applies the next time Loom starts. Doctor, below, checks it."}
      </p>
    </div>
  );
}
