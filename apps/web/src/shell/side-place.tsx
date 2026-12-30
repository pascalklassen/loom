// The place beside a page, for what goes with it while the person stays there:
// the chat Ask Claude opens beside the code. A card at the page's right, 25rem
// wide and never more than 42% of it. A phone has no room beside a page, so there
// it covers the page, which stays as it was under it: the page's root is
// `relative`, and what it covers is `inert`. Elsewhere it is `relative` itself, so its
// edge shows over a positioned page.

import { Button } from "@loom/ui/components/button";
import { X } from "lucide-react";
import type { ReactNode } from "react";

export function SidePlace({
  label,
  title,
  actions,
  close,
  children,
}: {
  /** What it is, for a screen reader and on its Close: "Chat". */
  label: string;
  /** The name of what it shows. */
  title: string;
  /** Buttons about what it shows, before Close. */
  actions?: ReactNode;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      data-side-place
      className="below-notice flex min-h-0 flex-col bg-background max-md:absolute max-md:inset-0 md:relative md:mt-1 md:mr-3 md:mb-3 md:ml-1 md:w-100 md:max-w-[42%] md:shrink-0 md:rounded-xl md:shadow-card"
      onKeyDown={(event) => {
        // A menu opened from here takes its own Esc, though React passes it on.
        const own = event.target instanceof Node && event.currentTarget.contains(event.target);
        if (event.key !== "Escape" || !own || event.defaultPrevented) return;
        if (event.nativeEvent.isComposing) return;
        event.preventDefault();
        close();
      }}
    >
      <header className="flex min-h-11 shrink-0 items-center gap-0.5 pr-2 pl-4">
        <h2 title={title} className="min-w-0 flex-1 truncate text-row font-medium text-strong">
          {title}
        </h2>
        {actions}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Close the ${label.toLowerCase()}`}
          title="Close"
          onClick={close}
        >
          <X />
        </Button>
      </header>
      {children}
    </aside>
  );
}
