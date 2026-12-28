import type { ReactNode } from "react";

/**
 * What a menu's disabled item says: its words faded, over why it can't be
 * picked now, which stays readable. (The item fades whole without it.)
 */
export function Withheld({ why, children }: { why: string; children: ReactNode }) {
  return (
    <span data-slot="withheld" className="flex flex-col">
      <span className="opacity-50">{children}</span>
      <span className="text-2xs text-muted-foreground">{why}</span>
    </span>
  );
}
