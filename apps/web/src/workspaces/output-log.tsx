// A command's output, as the setup and check panels show it.

import { cn } from "@loom/ui/lib/class-names";
import { useEffect, useRef } from "react";

/** A command's output, kept scrolled to the end while it grows. */
export function OutputLog({
  label,
  output,
  short = false,
}: {
  label: string;
  output: string;
  /** Keeps the box low, for a panel above a Chat. */
  short?: boolean;
}) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [output]);
  return (
    <pre
      ref={ref}
      aria-label={label}
      className={cn(
        "min-h-24 overflow-auto rounded-lg border bg-card p-3 font-mono text-2xs whitespace-pre-wrap",
        short ? "max-h-56" : "max-h-[60vh]",
      )}
    >
      {output}
    </pre>
  );
}
