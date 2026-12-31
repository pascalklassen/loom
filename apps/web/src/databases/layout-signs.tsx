// The sign of each layout a View can have, wherever one is picked.

import type { ViewLayout } from "@loom/contract";
import {
  CalendarDays,
  ChartColumn,
  ChartNoAxesGantt,
  Hash,
  LayoutDashboard,
  LayoutGrid,
  List,
  Newspaper,
  Shapes,
  SquareKanban,
  Table2,
} from "lucide-react";

const signs: Record<ViewLayout, typeof Table2> = {
  table: Table2,
  list: List,
  board: SquareKanban,
  gallery: LayoutGrid,
  calendar: CalendarDays,
  timeline: ChartNoAxesGantt,
  feed: Newspaper,
  figures: Hash,
  chart: ChartColumn,
  dashboard: LayoutDashboard,
  custom: Shapes,
};

export function LayoutSign({ layout }: { layout: ViewLayout }) {
  const Sign = signs[layout];
  return <Sign aria-hidden />;
}
