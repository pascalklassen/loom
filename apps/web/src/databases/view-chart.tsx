// A View as a chart: what its totals come to for each of its groups, drawn. What is in it is
// worked out in `@loom/databases` (charts.ts). A press on a bar or a point leads to the rows
// it is made of. The same numbers stand in a table: always for a screen reader, and in place
// of the drawing for whoever asks for it.

import { chartKinds, type Day, type Page } from "@loom/contract";
import {
  chartAsTable,
  chartName,
  chartOf,
  failedInChart,
  figureName,
  groupsFrom,
  rowsBehind,
  totalsIn,
  type Chart,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useState } from "react";
import { usePageNames } from "../pages/linked.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { ChartAlong } from "./chart-along.tsx";
import { ChartDown, ChartParts } from "./chart-down.tsx";
import { seriesColours, type DrawnChart } from "./chart-points.ts";
import type { OpenDatabase } from "./database-query.ts";
import { groupItems } from "./group-items.ts";
import { standsByNothing, type Layout, type ToDraw } from "./layout.ts";
import { NoRows } from "./no-rows.tsx";
import { NothingToGoBy } from "./nothing-to-go-by.tsx";
import { useSetupStays } from "./only-to-read.ts";
import { RowsBehind, type Behind } from "./rows-behind.tsx";
import { withoutRows } from "./rows-in-order.ts";
import type { ViewHandle } from "./view-changes.ts";
import { AddTotal } from "./view-panels.tsx";

export function ViewChart({
  label,
  view,
  database,
  rows,
  today,
  narrow,
  asTable,
  isTile,
  change,
}: ViewHandle & {
  /** What it is called, for a screen reader. */
  label: string;
  database: OpenDatabase;
  /** All that fit. */
  rows: readonly Page[];
  today: Day;
  narrow: boolean;
  /** Its numbers in place of the drawing. */
  asTable: boolean;
  /** On a dashboard, where nothing is set up. */
  isTile: boolean;
}) {
  const stays = useSetupStays();
  const [behind, setBehind] = useState<Behind | null>(null);
  const titleOf = usePageNames();
  const { setup, valuesOf, failureOf } = database;
  const chart = chartOf(rows, { setup, view, valuesOf, failureOf, today, titleOf });
  const failed = chart && failedInChart(chart);
  const slow = useAfter(failed?.waits === true, spinnerAfterMs);
  if (!chart || rows.length === 0) return null;
  if (failed?.waits) {
    return (
      <p className="min-h-60 py-3 text-row text-muted-foreground">
        {slow && t("databases.view.workingNumbers")}
      </p>
    );
  }
  const { refused, places, running } = chart;
  const open: DrawnChart["open"] = (at, place, series) => {
    const { came, words } = place.points[series]!;
    setBehind({
      at,
      title: t("databases.view.figureAt", {
        place: place.name,
        total: figureName(came),
        value: words,
      }),
      property: came.property,
      failure: "failure" in came ? words : undefined,
      rows: rowsBehind(place.rows, came, valuesOf),
    });
  };
  const drawn = { chart, open, narrow };
  const notes = [...(failed && !refused ? [failed.note] : []), ...chart.notes];
  const isDrawn = !refused && places.length > 0;
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-3 pt-1 pb-2">
      {refused && (
        <div className="flex flex-col items-start gap-2 text-row">
          <p className="wrap-anywhere text-muted-foreground">{refused}</p>
          {!stays && chart.kind === "parts" && (
            <Button
              variant="outline"
              onClick={() => change({ chart: { ...view.chart, kind: "bars" } })}
            >
              {t("databases.view.drawBars")}
            </Button>
          )}
        </div>
      )}
      {isDrawn && (
        <>
          {/* The table has its own heads, and no colours. */}
          {asTable ? (
            running && (
              <p className="text-row text-muted-foreground">{t("databases.view.addedUp")}.</p>
            )
          ) : (
            <Legend chart={chart} />
          )}
          <ChartTable label={label} chart={chart} shows={asTable} />
          {asTable ? null : chart.kind === "parts" ? (
            <ChartParts {...drawn} of={view.id} />
          ) : chart.kind === "line" || chart.from.step ? (
            <ChartAlong {...drawn} />
          ) : (
            <ChartDown {...drawn} of={view.id} />
          )}
        </>
      )}
      {notes.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          {notes.map((note) => (
            <li key={note} className="wrap-anywhere">
              {note}
            </li>
          ))}
        </ul>
      )}
      {totalsIn(setup, view).length === 0 && !stays && !isTile && (
        <div className="text-row">
          <p className="text-muted-foreground">{t("databases.view.chartCountsRows")}</p>
          <AddTotal setup={setup} view={view} change={change} />
        </div>
      )}
      <RowsBehind
        behind={behind}
        close={() => setBehind(null)}
        viewId={view.id}
        valuesOf={valuesOf}
        today={today}
      />
    </div>
  );
}

/** What is drawn: one total by its name, several each beside its colour. */
function Legend({ chart: { series, running, whole } }: { chart: Chart<Page> }) {
  if (series.length === 1) {
    const total = figureName(series[0]!);
    const drawn = running ? t("databases.view.drawnAddedUp", { total }) : total;
    return (
      <p className="text-row text-muted-foreground">
        {whole === undefined ? drawn : t("databases.view.inAll", { total: drawn, whole })}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1 text-row text-muted-foreground">
      <ul aria-label={t("databases.view.drawn")} className="flex flex-wrap gap-x-4 gap-y-1">
        {series.map((total, index) => (
          <li key={index} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("size-2.5 rounded-sm", seriesColours[index]!.bg)} />
            {figureName(total)}
          </li>
        ))}
      </ul>
      {running && <p>{t("databases.view.addedUp")}</p>}
    </div>
  );
}

function ChartTable({
  label,
  chart,
  shows,
}: {
  label: string;
  chart: Chart<Page>;
  /** Else it is for a screen reader alone. */
  shows: boolean;
}) {
  const { head, lines } = chartAsTable(chart);
  const table = (
    <table className={cn("text-row", !shows && "sr-only")}>
      <caption className="sr-only">{label}</caption>
      <thead>
        <tr className="border-b text-left text-muted-foreground">
          {head.map((name, index) => (
            <th
              key={index}
              scope="col"
              className={cn("px-2 py-1.5 font-normal", index > 0 && "pl-6 text-right")}
            >
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lines.map(([name, ...cells], index) => (
          <tr key={index} className="border-b">
            <th scope="row" className="max-w-80 px-2 py-1.5 text-left font-normal wrap-anywhere">
              {name}
            </th>
            {cells.map((words, at) => (
              <td key={at} className="px-2 py-1.5 pl-6 text-right text-strong tabular-nums">
                {words}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return shows ? (
    // Four long numbers are wider than a phone.
    <div className="self-start overflow-x-auto max-w-full">{table}</div>
  ) : (
    table
  );
}

function DrawChart(of: ToDraw) {
  const { page, database, view, change, today, narrow, asTable, isTile, none } = of;
  const { setup } = database;
  const grouped = groupsFrom(setup, view);
  if (!grouped.by) {
    return (
      <NothingToGoBy
        {...{ layout: "chart", setup, view, change, narrow }}
        databaseId={page.id}
        lost={grouped.lost}
      />
    );
  }
  return (
    <>
      <ViewChart
        key={view.id}
        label={view.name}
        view={view}
        database={database}
        rows={of.rows.fitting}
        today={today}
        narrow={narrow}
        asTable={asTable}
        isTile={isTile}
        change={change}
      />
      <NoRows why={none} />
    </>
  );
}

export const chartLayout: Layout = {
  stands: ({ setup, view }) => ({ ...standsByNothing, asks: groupsFrom(setup, view).by }),
  through: withoutRows,
  settings: (of) => {
    const { view, change } = of;
    const { chart } = view;
    return [
      {
        label: t("databases.view.drawAs"),
        choices: chartKinds.map((kind) => ({
          label: chartName(kind),
          picked: kind === chart.kind,
          run: () => kind !== chart.kind && change({ chart: { ...chart, kind } }),
        })),
      },
      ...(chart.kind === "parts"
        ? []
        : [
            {
              label: t("databases.view.addedUp"),
              picked: chart.running,
              run: () => change({ chart: { ...chart, running: !chart.running } }),
            },
          ]),
      ...groupItems(of, { label: t("databases.view.goesBy"), hasNone: false }),
    ];
  },
  looks: ({ asTable, showAsTable }) => [
    {
      label: t(asTable ? "databases.view.asDrawing" : "databases.view.asTable"),
      run: () => showAsTable(!asTable),
    },
  ],
  hasNoColours: true,
  Draw: DrawChart,
};
