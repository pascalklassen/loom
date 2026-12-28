// The right sidebar of a wide Code: Files, Changes or Search beside the tabs, hidden
// and shown from the top bar, and dragged to size at its edge. The arrow keys
// move the edge too, and a double-click gives it back its first width. A chat
// beside the code takes its place.

import { cn } from "@loom/ui/lib/class-names";
import { useWorkbenchPlace } from "./place.ts";
import { sideWidth, useRightSidebar } from "./right-sidebar-store.ts";
import { sectionAt, SideSections } from "./side-sections.tsx";

/** How far an arrow key moves the edge. */
const step = 16;

export function RightSidebar({ covered }: { covered: boolean }) {
  const place = useWorkbenchPlace();
  const { hidden, section, show, width, setWidth } = useRightSidebar();
  if (hidden) return null;
  return (
    // Out of sight while a chat has its place, and as it was once that closes.
    <div hidden={covered} className="contents">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Width of the right sidebar"
        aria-valuenow={width}
        aria-valuemin={sideWidth.least}
        aria-valuemax={sideWidth.most}
        tabIndex={0}
        className={cn(
          "relative z-10 w-0 shrink-0 cursor-col-resize touch-none outline-none",
          // Wider to grab than the line it shows.
          "after:absolute after:inset-y-0 after:-inset-x-1 touch:after:-inset-x-2",
          "before:absolute before:inset-y-0 before:-left-px before:w-0.5",
          "hover:before:bg-strong focus-visible:before:bg-ring active:before:bg-strong",
        )}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => {
          if (event.buttons !== 1) return;
          const side = event.currentTarget.nextElementSibling;
          if (side) setWidth(side.getBoundingClientRect().right - event.clientX);
        }}
        onDoubleClick={() => setWidth(sideWidth.first)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") setWidth(width + step);
          else if (event.key === "ArrowRight") setWidth(width - step);
          else if (event.key === "Home") setWidth(sideWidth.most);
          else if (event.key === "End") setWidth(sideWidth.least);
          else return;
          event.preventDefault();
        }}
      />
      <section aria-label="Right sidebar" data-right-sidebar className="shrink-0" style={{ width }}>
        <SideSections section={sectionAt(place, section)} show={show} />
      </section>
    </div>
  );
}
