// The right sidebar of a wide Code: Files, Changes or Search beside the tabs, hidden
// and shown from the top bar, and dragged to size at its edge. A chat beside the code
// takes its place.

import { t } from "@loom/language";
import { Fold } from "@loom/ui/components/fold";
import { useRef } from "react";
import { WidthEdge } from "../shell/width-edge.tsx";
import { useWorkbenchPlace } from "./place.ts";
import { sideWidth, useRightSidebar } from "./right-sidebar-store.ts";
import { sectionAt, SideSections } from "./side-sections.tsx";

export function RightSidebar({ covered }: { covered: boolean }) {
  const place = useWorkbenchPlace();
  const { hidden, section, show, width, setWidth } = useRightSidebar();
  const side = useRef<HTMLElement>(null);
  return (
    // Out of sight while a chat has its place, and as it was once that closes.
    <div hidden={covered} className="contents">
      <Fold open={!hidden} along="width" className="flex shrink-0">
        <WidthEdge
          label={t("workbench.rightWidth")}
          of={side}
          width={width}
          range={sideWidth}
          setWidth={setWidth}
          reset={() => setWidth(sideWidth.first)}
          className="relative shrink-0"
        />
        <section
          ref={side}
          aria-label={t("workbench.rightSidebar")}
          data-right-sidebar
          className="shrink-0"
          style={{ width }}
        >
          <SideSections section={sectionAt(place, section)} show={show} />
        </section>
      </Fold>
    </div>
  );
}
