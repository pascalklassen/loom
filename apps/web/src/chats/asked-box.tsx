// What an approval asks for, in the card: it scrolls by itself, so that the answers stay in
// reach, and says so while there is more of it below. Nobody should allow what they can't see.

import { t } from "@loom/language";
import { ChevronDown } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { useOutOfView } from "../use-out-of-view.ts";

export function AskedBox({ label, children }: { label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const more = useOutOfView(end, box);
  return (
    <div className="relative overflow-hidden rounded-lg">
      <div
        ref={box}
        // No landmark: several cards may wait at once, each with one.
        role="group"
        aria-label={label}
        // It scrolls by itself, so the keyboard has to reach it.
        tabIndex={0}
        className="max-h-72 overflow-auto rounded-lg bg-background px-4 py-3 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {children}
        <span ref={end} aria-hidden className="block h-px" />
      </div>
      {more && (
        // Over the last line, so that nothing moves when it goes. A screen reader has all of it.
        <p
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-linear-to-t from-background from-60% to-transparent pt-8 pb-2 text-xs text-muted-foreground"
        >
          <ChevronDown className="size-3.5" />
          {t("chats.asked.moreBelow")}
        </p>
      )}
    </div>
  );
}
