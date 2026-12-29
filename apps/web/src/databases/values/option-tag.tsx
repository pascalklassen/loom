// A value of a Choice, Tags or a Status. Only a Status has colours, by what it counts
// as, so that what is in progress and what is done stand out.

import type { Option, StatusPart } from "@loom/contract";
import { StatusTag } from "@loom/ui/components/status";

const colours: Record<StatusPart, "quiet" | "working" | "ready"> = {
  todo: "quiet",
  doing: "working",
  done: "ready",
};

export function OptionTag({ option: { name, part } }: { option: Pick<Option, "name" | "part"> }) {
  return (
    <StatusTag status={part ? colours[part] : "quiet"} className="max-w-full min-w-0 shrink">
      {name}
    </StatusTag>
  );
}
