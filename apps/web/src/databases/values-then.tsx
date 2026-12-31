// What a row held when a Version of it was made, by the names its Properties had then, with
// what that Version changed marked.

import { type OpenedVersion, type Property, type StoredValue } from "@loom/contract";
import { holdsValues, isReckoned, sameValue, valueInWords } from "@loom/databases";
import { t } from "@loom/language";
import { usePageNames } from "../pages/linked.ts";
import { MarkedWords } from "../pages/marked-text.tsx";
import { TypeSign } from "./property-types.tsx";

/** What was worked out is kept nowhere, and a Button has nothing. */
const isKept = (property: Property) => !isReckoned(property) && holdsValues(property);

/** Nothing for a Page that was no row. */
export function ValuesThen({
  version: { content, before, properties = [], propertiesBefore = [] },
}: {
  version: OpenedVersion;
}) {
  const nameOf = usePageNames();
  const held = content.values ?? {};
  // Nothing is marked in a Page's first Version.
  const heldBefore = before ? (before.values ?? {}) : held;
  const inWords = (property: Property | undefined, value: StoredValue | null) =>
    property ? valueInWords(property, value, { titleOf: nameOf, whole: true }) : "";
  const lines = [
    ...properties.filter(isKept),
    // It went, or the row did, and what it held there with it.
    ...propertiesBefore.filter(
      ({ id }) => id in heldBefore && !properties.some((each) => each.id === id),
    ),
  ].map((property) => {
    const [was, is] = [heldBefore[property.id] ?? null, held[property.id] ?? null];
    const words = inWords(property, is);
    const then = propertiesBefore.find(({ id }) => id === property.id) ?? property;
    return { property, is: words, was: sameValue(was, is) ? words : inWords(then, was) };
  });
  const unnamed = Object.keys(held).filter((id) => !properties.some((each) => each.id === id));
  if (lines.length === 0 && unnamed.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-row">
      {lines.length > 0 && (
        <dl aria-label={t("databases.earlier.properties")}>
          {lines.map(({ property, was, is }) => (
            <div key={property.id} className="flex min-h-7.5 items-baseline gap-1 py-1">
              <dt className="flex w-32 shrink-0 items-baseline gap-1.5 text-muted-foreground">
                <span className="self-center">
                  <TypeSign type={property.type} />
                </span>
                <span className="min-w-0 wrap-anywhere">{property.name}</span>
              </dt>
              <dd className="min-w-0 flex-1 wrap-anywhere">
                <MarkedWords was={was} is={is} />
                {!is && !was && (
                  <span className="text-muted-foreground">{t("databases.cell.empty")}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {unnamed.length > 0 && (
        <p className="text-muted-foreground">
          {t("databases.earlier.gone", { count: unnamed.length })}
        </p>
      )}
    </div>
  );
}
