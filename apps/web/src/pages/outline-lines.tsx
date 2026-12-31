// The outline of an open Page at its right edge: a thin line for each heading, as long as
// the heading is large, the one the person is reading under in ink. Pointed at or pressed,
// they become the list of the headings, and a press on one goes there. They stay in sight
// as the Page scrolls. A phone has no room for them, nor has a Page with a chat or a row over it:
// there the list is in the Page's "…".

import { t } from "@loom/language";
import { Popover, PopoverContent, PopoverTrigger } from "@loom/ui/components/popover";
import { cn } from "@loom/ui/lib/class-names";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import { goToHeading, useHeadingInSight, useOutline } from "./outline.ts";

/** How long the pointer rests before the list comes, and may be away before it goes. */
const restsMs = 120;
const leavesMs = 250;

export function OutlineLines({ pageId }: { pageId: string }) {
  const outline = useOutline(pageId);
  const wide = useWideScreen();
  return wide && outline ? <Lines {...outline} /> : null;
}

const longAs = ["w-4", "w-3", "w-2"];
const inBy = ["pl-2", "pl-5", "pl-8"];

function Lines(outline: NonNullable<ReturnType<typeof useOutline>>) {
  const { headings, editor } = outline;
  const now = useHeadingInSight(outline);
  /** Pressed, it stays when the pointer goes, and has the focus. */
  const [open, setOpen] = useState<"rested" | "pressed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Where the focus goes as the list closes: to the lines when it was in the list and nothing was picked. */
  const backToLines = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const put = (next: typeof open) => {
    clearTimeout(timer.current);
    if (next) backToLines.current = next === "pressed";
    setOpen(next);
  };
  const rest = {
    onPointerEnter: ({ pointerType, buttons }: PointerEvent) => {
      clearTimeout(timer.current);
      // While something is selected or dragged it would only be in the way.
      if (pointerType === "touch" || buttons !== 0 || open) return;
      timer.current = setTimeout(() => put("rested"), restsMs);
    },
    onPointerLeave: () => {
      clearTimeout(timer.current);
      if (open !== "pressed") timer.current = setTimeout(() => setOpen(null), leavesMs);
    },
  };
  return (
    <div className="pointer-events-none sticky top-1/2 z-10 flex h-0 items-center justify-end pr-1">
      <Popover open={open !== null} onOpenChange={(opens) => put(opens ? "pressed" : null)}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t("pages.outline")}
            className="pointer-events-auto flex max-h-[60svh] flex-col items-end overflow-hidden rounded-lg px-1.5 py-2 focus-visible:ring-2 focus-visible:ring-ring"
            onClick={(event) => {
              // The list is there already, from resting on it: now it stays.
              if (open !== "rested") return;
              event.preventDefault();
              put("pressed");
            }}
            {...rest}
          >
            {headings.map(({ at, depth }, index) => (
              <span key={at} className="flex h-2.5 min-h-0 shrink items-center">
                <span
                  data-now={index === now ? "" : undefined}
                  className={cn(
                    "h-0.5 rounded-full",
                    longAs[depth],
                    index === now ? "bg-strong" : "bg-input",
                  )}
                />
              </span>
            ))}
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="left"
          align="center"
          sideOffset={0}
          variant="list"
          aria-label={t("pages.outline")}
          className="max-h-[60svh] w-64"
          onOpenAutoFocus={(event) => {
            const current = (event.currentTarget as Element).querySelector("[aria-current]");
            current?.scrollIntoView({ block: "nearest" });
            // Only a press moves the focus: whoever rests on the lines may be writing.
            if (open === "rested" || current) event.preventDefault();
            if (open === "pressed" && current) (current as HTMLElement).focus();
          }}
          onCloseAutoFocus={(event) => !backToLines.current && event.preventDefault()}
          {...rest}
        >
          {headings.map((heading, index) => (
            <button
              key={heading.at}
              type="button"
              aria-current={index === now ? "location" : undefined}
              className={cn(
                "flex min-h-row w-full shrink-0 items-center rounded-lg py-1 pr-2 text-left text-row outline-hidden hover:bg-accent focus-visible:bg-chosen touch:min-h-11",
                inBy[heading.depth],
                index === now ? "font-medium text-strong" : "text-muted-foreground",
              )}
              onClick={() => {
                backToLines.current = false;
                put(null);
                goToHeading(editor, heading);
              }}
            >
              <span className="line-clamp-2 min-w-0 wrap-anywhere">{heading.words}</span>
            </button>
          ))}
        </PopoverContent>
      </Popover>
    </div>
  );
}
