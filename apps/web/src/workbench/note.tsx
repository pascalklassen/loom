// A panel's or a tab's note in place of its content: what it is waiting for,
// why it shows nothing, or what couldn't be read. `busy` marks a wait.

import type { ReactNode } from "react";

export function Note({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p aria-busy={busy || undefined} className="p-4 text-row text-muted-foreground">
      {children}
    </p>
  );
}
