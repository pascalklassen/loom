// The module of each layout a View can have.

import type { ViewLayout } from "@loom/contract";
import { boardLayout } from "./board.tsx";
import { calendarLayout, timelineLayout } from "./days.tsx";
import type { Layout } from "./layout.ts";
import { listLayout, tableLayout } from "./lines.tsx";
import { chartLayout } from "./view-chart.tsx";
import { customLayout } from "./view-custom.tsx";
import { dashboardLayout } from "./view-dashboard.tsx";
import { feedLayout } from "./view-feed.tsx";
import { figuresLayout } from "./view-figures.tsx";
import { galleryLayout } from "./view-gallery.tsx";

export const layouts: Readonly<Record<ViewLayout, Layout>> = {
  table: tableLayout,
  list: listLayout,
  board: boardLayout,
  gallery: galleryLayout,
  calendar: calendarLayout,
  timeline: timelineLayout,
  feed: feedLayout,
  figures: figuresLayout,
  chart: chartLayout,
  dashboard: dashboardLayout,
  custom: customLayout,
};
