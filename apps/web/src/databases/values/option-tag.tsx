// A value of a Choice, Tags or a Status. A Status has its colours by what it counts as, so
// that what is in progress and what is done stand out; any other has the one the person gave it.

import type { Option, StatusPart } from "@loom/contract";
import { StatusTag } from "@loom/ui/components/status";

const colours: Record<StatusPart, "quiet" | "working" | "ready"> = {
  todo: "quiet",
  doing: "working",
  done: "ready",
};

export function OptionTag({
  option: { name, part, colour },
}: {
  option: Pick<Option, "name" | "part" | "colour">;
}) {
  return (
    <StatusTag
      status={part ? colours[part] : (colour ?? "quiet")}
      className="max-w-full min-w-0 shrink"
    >
      {name}
    </StatusTag>
  );
}
