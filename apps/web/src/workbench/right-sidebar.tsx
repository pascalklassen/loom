// The right sidebar of a wide Code: Files, Changes or Search beside the tabs, as high as
// the window. It hides itself, is shown again from the top bar, and is dragged to size at its edge. A chat beside the code
// takes its place.

import { t } from "@loom/language";
import { Fold } from "@loom/ui/components/fold";
import { useRouter } from "@tanstack/react-router";
import { useRef } from "react";
import { WidthEdge } from "../shell/width-edge.tsx";
import { toggleRightSidebar } from "./open-tab.ts";
import { useWorkbenchPlace } from "./place.ts";
import { focusItsButton, sideWidth, useRightSidebar } from "./right-sidebar-store.ts";
import { sectionAt, SideSections } from "./side-sections.tsx";

export function RightSidebar({ covered }: { covered: boolean }) {
  const place = useWorkbenchPlace();
  const { hidden, section, show, width, setWidth } = useRightSidebar();
  const side = useRef<HTMLElement>(null);
  const router = useRouter();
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
          className="shrink-0 border-l"
          style={{ width }}
        >
          <SideSections
            section={sectionAt(place, section)}
            show={show}
            hide={() => {
              toggleRightSidebar(router);
              focusItsButton();
            }}
          />
        </section>
      </Fold>
    </div>
  );
}
