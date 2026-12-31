// The rows a figure or a part of a chart is made of, in a panel at it: each the way to its
// page, with what it adds at the end.

import { pageTitle, type Day, type Page, type Property } from "@loom/contract";
import { valueInWords } from "@loom/databases";
import { t } from "@loom/language";
import { Panel } from "@loom/ui/components/panel";
import { Link } from "@tanstack/react-router";
import { RowIcon } from "../pages/page-icon.tsx";
import { pageLink } from "../shell/links.ts";
import type { OpenDatabase } from "./database-query.ts";
import { titleMark } from "./new-row.tsx";
import { ShowMoreRows, useMost } from "./show-more-rows.tsx";

const rowsAtOnce = 20;

/** What was pressed, and what it is made of. */
export interface Behind {
  at: HTMLElement;
  /** "Hours: 31.5" */
  title: string;
  rows: readonly Page[];
  /** Whose value each row says; null where the rows are counted. */
  property: Property | null;
  /** What each says in place of its value where it can't be worked out: "#DIV/0!". */
  failure?: string | undefined;
}

export function RowsBehind({
  behind,
  close,
  viewId,
  ...of
}: {
  /** Null while it is shut. */
  behind: Behind | null;
  close: () => void;
  viewId: string;
  valuesOf: OpenDatabase["valuesOf"];
  today: Day;
}) {
  return (
    <Panel
      open={behind !== null}
      anchor={behind?.at ?? null}
      title={behind?.title ?? ""}
      kind="lines"
      onClose={close}
    >
      {behind && <Rows {...of} {...behind} of={`${viewId} behind ${behind.title}`} />}
    </Panel>
  );
}

function Rows({
  rows,
  property,
  title,
  failure,
  valuesOf,
  today,
  of,
}: Behind & { valuesOf: OpenDatabase["valuesOf"]; today: Day; of: string }) {
  const most = useMost(of, rowsAtOnce);
  if (rows.length === 0)
    return <p className="px-1 text-muted-foreground">{t("databases.view.noneAdds")}</p>;
  return (
    <>
      <ul aria-label={title} className="flex flex-col">
        {rows.slice(0, most).map((row) => (
          <li key={row.id}>
            <Link
              {...pageLink(row)}
              {...titleMark(row.id)}
              className="flex min-h-list-row items-center gap-3 rounded-lg px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 flex-1 items-baseline gap-2 font-medium wrap-anywhere text-strong">
                {row.icon && <RowIcon icon={row.icon} />}
                {pageTitle(row)}
              </span>
              {property && (
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {failure ??
                    valueInWords(property, valuesOf(row.id)[property.id] ?? null, { today })}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      <ShowMoreRows
        of={of}
        hidden={rows.slice(most).map(({ id }) => id)}
        atOnce={rowsAtOnce}
        inLine
      />
    </>
  );
}
