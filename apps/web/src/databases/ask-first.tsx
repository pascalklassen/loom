// The question before a change that empties values: what it would cost, in a filled group
// where the change was asked for, with the way on beside the way out.

import type { PropertyFit } from "@loom/contract";
import { counted } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { useEffect, useId, useRef, type ReactNode } from "react";

/** "12 of 58 values of Length don't fit, such as “about 300”." */
export function misfitsInWords({ values, misfits, examples }: PropertyFit, property = ""): string {
  const of = property && ` of ${property}`;
  const which = misfits === 1 ? "doesn't fit: " : "don't fit, such as ";
  const said = examples.map((each) => `“${each}”`).join(" or ");
  return `${misfits} of ${counted(values, "value")}${of} ${which}${said}.`;
}

export function AskFirst({
  label,
  children,
  goOn,
  waiting,
  cancel,
  change,
}: {
  label: string;
  /** What it would do. */
  children: ReactNode;
  /** What the button that does it says. */
  goOn: string;
  waiting: boolean;
  cancel: () => void;
  change: () => void;
}) {
  const words = useId();
  const question = useRef<HTMLDivElement>(null);
  // Where it was asked from a menu, that gives the focus back first; from there it goes on here.
  useEffect(() => {
    const later = requestAnimationFrame(() => question.current?.focus());
    return () => cancelAnimationFrame(later);
  }, []);
  return (
    <div
      ref={question}
      role="group"
      tabIndex={-1}
      aria-label={label}
      aria-describedby={words}
      className="flex flex-col gap-2.5 rounded-lg bg-chip p-2.5 outline-none"
    >
      <div id={words} className="flex flex-col gap-1 wrap-anywhere">
        {children}
      </div>
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button variant="ghost" size="sm" disabled={waiting} onClick={cancel}>
          Cancel
        </Button>
        <Button variant="outline" size="sm" disabled={waiting} onClick={change}>
          {goOn}
        </Button>
      </div>
    </div>
  );
}
