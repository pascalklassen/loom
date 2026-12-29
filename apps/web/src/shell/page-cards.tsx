// Cards on a page, side by side: what it is, its name and a few quiet words. All of a
// card is pressed; `wholeCard` goes on the link or the button that has its name.

import type { ReactNode } from "react";

export function PageCards({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="grid grid-cols-2 gap-3 pt-0.5 sm:grid-cols-4">
      {children}
    </ul>
  );
}

export const wholeCard =
  "text-left text-row font-medium wrap-anywhere text-strong outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring";

export function PageCard({
  icon,
  mark,
  children,
}: {
  icon: ReactNode;
  /** How it is doing, at the other end of the icon's line. */
  mark?: ReactNode;
  /** Its name, and the words under that. */
  children: ReactNode;
}) {
  return (
    <li className="relative flex min-h-32 min-w-0 flex-col gap-1 rounded-xl p-3.5 shadow-card hover:bg-accent">
      <span className="mb-auto flex items-start justify-between [&>:first-child]:size-5 [&>svg:first-child]:text-muted-foreground">
        {icon}
        {mark}
      </span>
      {children}
    </li>
  );
}
