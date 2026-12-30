// The question before a change that empties values: what it would cost, in a filled group
// where the change was asked for, with the way on beside the way out.

import type { PropertyFit } from "@loom/contract";
import { either, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useEffect, useId, useRef, type ReactNode } from "react";

/** "12 of 58 values of Length don't fit, such as “about 300”." */
export function misfitsInWords({ values, misfits, examples }: PropertyFit, property = ""): string {
  return t("databases.setup.misfits", {
    count: misfits,
    values: property
      ? t("databases.setup.valuesOf", { count: values, property })
      : t("databases.setup.values", { count: values }),
    examples: either(examples.map((title) => t("common.quoted", { title }))),
  });
}

export function AskFirst({
  label,
  children,
  goOn,
  waiting,
  cancel,
  change,
  inset = "p-2.5",
  wordsInset,
}: {
  label: string;
  /** What it would do. */
  children: ReactNode;
  /** What the button that does it says. */
  goOn: string;
  waiting: boolean;
  cancel: () => void;
  change: () => void;
  /** Where it stands under something filled as well, as that has it. */
  inset?: string;
  wordsInset?: string;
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
      className={cn("flex flex-col gap-2.5 rounded-lg bg-chip outline-none", inset)}
    >
      <div id={words} className={cn("flex flex-col gap-1 wrap-anywhere", wordsInset)}>
        {children}
      </div>
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button variant="ghost" size="sm" disabled={waiting} onClick={cancel}>
          {t("common.cancel")}
        </Button>
        <Button variant="outline" size="sm" disabled={waiting} onClick={change}>
          {goOn}
        </Button>
      </div>
    </div>
  );
}
