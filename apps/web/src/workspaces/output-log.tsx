// A command's output, as the setup's card and the Check show it.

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
  /** Keeps the box low, where it takes its room from the chat. */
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
      role="region"
      aria-label={label}
      // It scrolls by itself, so the keyboard has to reach it.
      tabIndex={0}
      className={cn(
        "overflow-auto rounded-lg border bg-background px-3 py-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
        short ? "max-h-56" : "max-h-[60svh]",
      )}
    >
      {output}
    </pre>
  );
}
