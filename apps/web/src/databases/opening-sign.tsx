// The sign of each way a row opens, wherever one is picked.

import type { RowOpening } from "@loom/contract";
import { Maximize2, PanelRight, SquareSquare } from "lucide-react";

const signs: Record<RowOpening, typeof PanelRight> = {
  side: PanelRight,
  center: SquareSquare,
  page: Maximize2,
};

export function OpeningSign({ opens }: { opens: RowOpening }) {
  const Sign = signs[opens];
  return <Sign aria-hidden />;
}
