// A View where there is no room for a table: each row its title and up to three of
// its Properties. All of it opens the row, where the values are changed.

import { pageTitle, type Property, type StoredValue } from "@loom/contract";
import { valueInWords } from "@loom/databases";
import { Link } from "@tanstack/react-router";
import { useLinkNames } from "../pages/linked-pages.ts";
import { Emoji } from "../pages/page-icon.tsx";
import { pageLink } from "../shell/links.ts";
import { NewRowTitle, titleMark } from "./new-row.tsx";
import type { ShownRows } from "./view-frame.tsx";

const factsShown = 3;

export function ViewList({ label, rows, properties, valuesOf, today, naming }: ShownRows) {
  const titleOf = useLinkNames();
  if (rows.length === 0 && !naming) return null;
  /** No column says here what a bare number is, nor what is ticked. */
  const fact = (property: Property, value: StoredValue) => {
    if (property.type === "checkbox") return property.name;
    const words = valueInWords(property, value, { today, titleOf });
    return property.type === "number" ? `${property.name} ${words}` : words;
  };
  return (
    <ul aria-label={label} className="flex flex-col border-t">
      {naming && (
        <li className="flex min-h-13 items-center border-b">
          {/* Its words start where the titles under it do. */}
          <div className="-mx-2 flex min-w-0 flex-1">
            <NewRowTitle naming={naming} />
          </div>
        </li>
      )}
      {rows.map((row) => {
        const values = valuesOf(row.id);
        const facts = properties
          .flatMap((property) => {
            const value = values[property.id];
            return (value !== undefined && fact(property, value)) || [];
          })
          .slice(0, factsShown);
        return (
          <li key={row.id} className="border-b">
            <Link
              {...pageLink(row)}
              {...titleMark(row.id)}
              className="-mx-2 flex min-h-13 flex-col justify-center rounded-lg px-2 py-1.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-baseline gap-2 font-medium wrap-anywhere text-strong">
                {row.icon && <Emoji>{row.icon}</Emoji>}
                {pageTitle(row)}
              </span>
              {facts.length > 0 && (
                <span className="line-clamp-2 text-xs wrap-anywhere text-muted-foreground">
                  {facts.join(", ")}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
