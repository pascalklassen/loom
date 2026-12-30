// The first rows of a file as they will be in the Database: a table, or where that has no
// room each row with its values under the title, as a Database is a list there.

import type { CsvValue, Day } from "@loom/contract";
import { optionNamed, valueInWords, type CsvPlan } from "@loom/databases";
import { t } from "@loom/language";
import { cn } from "@loom/ui/lib/class-names";
import { OptionTag } from "../databases/values/option-tag.tsx";
import { useNarrow } from "../databases/use-narrow.ts";

const shownAtFirst = 5;

const title = (words: string) =>
  words || <span className="text-muted-foreground">{t("common.untitled")}</span>;

type Shown = CsvPlan["shown"][number];

function Value({ of, value, today }: { of: Shown; value: CsvValue | null; today: Day }) {
  if (value === null) return null;
  if (of.type === "choice" || of.type === "tags" || of.type === "status") {
    return (
      <span className="flex min-w-0 flex-wrap gap-1">
        {[value].flat().map((name) => {
          const option = optionNamed(of, String(name));
          return <OptionTag key={String(name)} option={option ?? { name: String(name) }} />;
        })}
      </span>
    );
  }
  return valueInWords(of, value, { today });
}

export function ImportPreview({
  plan,
  titleName,
  today,
}: {
  plan: CsvPlan;
  /** What the column of the titles is called. */
  titleName: string;
  today: Day;
}) {
  const { ref, narrow } = useNarrow();
  const { shown } = plan;
  const rows = plan.rows.slice(0, shownAtFirst);
  return (
    <div ref={ref} className="min-w-0">
      {narrow ? (
        <ul
          aria-label={t("imports.firstRowsLabel")}
          className="flex flex-col divide-y rounded-lg border px-3"
        >
          {rows.map(({ line, title: words, values }) => (
            <li key={line} className="flex flex-col gap-1 py-2">
              <span className="font-medium wrap-anywhere text-strong">{title(words)}</span>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
                {shown.map((of, index) =>
                  values[index] === null ? null : (
                    <div key={of.name} className="contents">
                      <dt className="max-w-28 truncate text-muted-foreground">{of.name}</dt>
                      <dd className="wrap-anywhere">
                        <Value of={of} value={values[index]!} today={today} />
                      </dd>
                    </div>
                  ),
                )}
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        // Its own to scroll, for a file with many columns, and by the keyboard too.
        <div
          role="region"
          aria-label={t("imports.firstRowsLabel")}
          tabIndex={0}
          className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <table className="w-full text-left">
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                {[{ name: titleName, type: "text" }, ...shown].map(({ name, type }, index) => (
                  <th
                    key={index}
                    scope="col"
                    className={cn(
                      "px-3 py-1.5 font-medium whitespace-nowrap",
                      type === "number" && "text-right",
                    )}
                  >
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ line, title: words, values }) => (
                <tr key={line} className="border-b last:border-b-0">
                  <th
                    scope="row"
                    className="max-w-64 truncate px-3 py-1.5 font-medium text-strong"
                    title={words || undefined}
                  >
                    {title(words)}
                  </th>
                  {shown.map((of, index) => (
                    <td
                      key={index}
                      className={
                        of.type === "number"
                          ? "px-3 py-1.5 text-right whitespace-nowrap tabular-nums"
                          : "max-w-56 truncate px-3 py-1.5"
                      }
                    >
                      <Value of={of} value={values[index]!} today={today} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
