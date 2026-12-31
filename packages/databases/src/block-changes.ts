// What a Custom block may change of the rows it draws, and how what it asks for is read: by
// the names it was given (docs/adr/0016-a-custom-block-runs-in-a-locked-frame.md).

import type { BlockRows, BlockValues } from "@loom/blocks";
import type { DatabaseSetup, Day, RowValues } from "@loom/contract";
import { oneCalled, typeName } from "@loom/formula";
import { isSettable } from "./buttons.ts";
import { keepingReminder } from "./dates.ts";
import type { WorkedOut } from "./formulas.ts";
import { hasOptions } from "./options.ts";
import { isMirror, propertiesOf } from "./properties.ts";
import { fittingValue, listIn, readValue, shownType, type ReadValue } from "./values.ts";
import type { GivenValues } from "./views.ts";

/**
 * Whether what these rows hold, or their Formulas give, comes from Pages that are elsewhere:
 * a block that is told it changes nothing, as it could carry it to where others read it.
 */
export function readsElsewhere(
  worked: Pick<WorkedOut, "setup" | "valuesOf" | "seenBy">,
  rowIds: readonly string[],
  isElsewhere: (pageId: string) => boolean,
): boolean {
  const properties = propertiesOf(worked.setup);
  const linking = properties.filter((property) => shownType(property) === "pages");
  const formulas = properties.filter(({ type }) => type === "formula");
  const within = worked.seenBy((pageId) => !isElsewhere(pageId));
  return (
    formulas.some(({ id }) => within.namesUnseen(id).problem) ||
    rowIds.some(
      (rowId) =>
        linking.some(({ id }) => listIn(worked.valuesOf(rowId)[id]).some(isElsewhere)) ||
        formulas.some(({ id }) => within.failureOf(rowId, id)?.hidden),
    )
  );
}

/**
 * The values a block gives a row, by Property. What can't be read is `trouble`, in a sentence
 * for the agent that wrote its code.
 */
export function blockValues(
  { properties }: Pick<DatabaseSetup, "properties">,
  values: BlockValues,
  { given, held = {}, today }: { given: BlockRows; held?: RowValues; today: Day },
): { values: GivenValues } | { trouble: string } {
  const all = propertiesOf({ properties });
  const read: GivenValues = {};
  for (const [name, value] of Object.entries(values)) {
    const property = oneCalled(
      all,
      Object.hasOwn(given.renamed, name) ? given.renamed[name]! : name,
    );
    if (!property) return { trouble: `There is no Property called “${name}”.` };
    const { id, type } = property;
    if (isMirror(property)) {
      return {
        trouble: `“${name}” shows which rows link here, and can only be changed in those.`,
      };
    }
    if (!isSettable(property)) {
      return { trouble: `“${name}” is a ${typeName(type)}, which can't be set.` };
    }
    if (type === "status" && (value === null || value === "")) {
      return { trouble: `“${name}” is a Status, which is never empty.` };
    }
    if (type === "files" && value !== null) {
      return { trouble: `“${name}” holds files, which a block can only take out, with null.` };
    }
    const links = () => [
      ...given.rows.map((row) => row.id),
      ...given.rows.flatMap((row) => Object.values(row.links).flat()),
    ];
    let found: ReadValue;
    if (type !== "pages" || value === null) found = readGiven(property, value, today);
    else if (![value].flat().every((each) => links().includes(String(each)))) {
      return { trouble: `“${name}” takes ids: of rows, or out of their links.` };
    } else {
      const fitting = fittingValue(property, [value].flat().map(String), held[id] ?? null);
      found =
        fitting === undefined ? { trouble: "it links to one Page at most" } : { value: fitting };
    }
    if ("trouble" in found) {
      return { trouble: `“${name}” can't be ${JSON.stringify(value)}: ${found.trouble}` };
    }
    // The block is not told of a row's own reminder, so it can't mean to take it away.
    read[id] =
      type === "date" && typeof found.value === "string"
        ? keepingReminder(found.value, held[id])
        : found.value;
  }
  return { values: read };
}

/** A value as code or an agent gives it: options by their names, anything else as it is kept or in words. */
function readGiven(
  property: Parameters<typeof readValue>[0],
  given: BlockValues[string],
  today: Day,
): ReadValue {
  if (given === null) return { value: null };
  if (!hasOptions(property.type)) {
    const value = fittingValue(property, given);
    return value === undefined ? readValue(property, String(given), today) : { value };
  }
  // Each by itself, as a name can have a comma.
  const names = Array.isArray(given) ? given : [String(given)];
  const ids: string[] = [];
  for (const name of names) {
    const read = readValue(property, name, today);
    if ("trouble" in read) return read;
    ids.push(...[read.value ?? []].flat().map(String));
  }
  const isOne = property.type !== "tags" && ids.length < 2;
  const value = fittingValue(property, isOne ? (ids[0] ?? null) : ids);
  return value === undefined ? { trouble: "it takes one value" } : { value };
}
