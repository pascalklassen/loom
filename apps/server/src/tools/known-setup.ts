// How a Database is set up as one Session's agent knows it, part by part: whether a part
// still stands as it read it, and what it knows once a call has changed some of them.

import { isDeepStrictEqual } from "node:util";
import type { DatabaseSetup, RowValues } from "@loom/contract";

/** What of a setup is changed by itself: each Property, View and Template's repeat, and each setting. */
export type SetupPart = keyof DatabaseSetup;

/** Refuses to change a part of one Database that isn't as the agent knows it (`Known.mayChange`). */
export type MayChange = (part: SetupPart, id?: string) => void;

/** A Database as it stands at one moment. */
export interface DatabaseAt {
  setup: DatabaseSetup;
  /** What each of its rows and Templates holds, by their ids, those that hold nothing too. */
  rows: ReadonlyMap<string, RowValues>;
}

/** What an agent is told that asks for a part which isn't as it read it. */
export const changedSince: Record<SetupPart, string> = {
  properties: "One of these Properties was changed since you read it. Read the Database again.",
  views: "One of these Views was changed since you read it. Read the Database again.",
  repeats: "When this Template makes rows was changed since you read it. Read the Database again.",
  titleName: "The rows' titles were renamed since you read this. Read the Database again.",
  dueDate: "Another Property is the due date since you read this. Read the Database again.",
  waits: "How rows wait for each other was changed since you read this. Read the Database again.",
  quickEntry: "What Quick note asks for was changed since you read this. Read the Database again.",
  everyTemplate:
    "Which Template every new row starts from was changed since you read it. Read the Database again.",
};

/** Whether a part is set up the same in both; of those there are several of, the one of this id. */
export const isSamePart = (
  one: DatabaseSetup,
  other: DatabaseSetup,
  part: SetupPart,
  id?: string,
): boolean => isDeepStrictEqual(partIn(one, part, id), partIn(other, part, id));

/**
 * What the agent knows after its call, which found the Database as `was` and left it as `now`:
 * each part as it is now, but for those it knew otherwise before. Those stay as it read them,
 * so it goes on not knowing them, and `isAll` is false.
 */
export function setupLearnt(
  known: DatabaseSetup,
  was: DatabaseSetup,
  now: DatabaseSetup,
): { setup: DatabaseSetup; isAll: boolean } {
  let isAll = true;
  const learnt = (part: SetupPart, id?: string): unknown => {
    if (isSamePart(known, was, part, id)) return partIn(now, part, id);
    isAll = false;
    return partIn(known, part, id);
  };
  const parts = Object.keys(changedSince) as SetupPart[];
  const setup = parts.flatMap((part) => {
    if (!isList(part)) return [[part, learnt(part)]];
    const all = [now, was, known].flatMap((each) => listIn(each, part).map(idOf));
    const list = [...new Set(all)].flatMap((id) => learnt(part, id) ?? []);
    return [[part, part === "repeats" && list.length === 0 ? undefined : list]];
  });
  return {
    setup: Object.fromEntries(setup.filter(([, value]) => value !== undefined)) as DatabaseSetup,
    isAll,
  };
}

type ListPart = "properties" | "views" | "repeats";
type Listed = NonNullable<DatabaseSetup[ListPart]>[number];

const isList = (part: SetupPart): part is ListPart =>
  part === "properties" || part === "views" || part === "repeats";

const listIn = (setup: DatabaseSetup, part: ListPart): readonly Listed[] => setup[part] ?? [];

/** A repeat goes by its Template. */
const idOf = (each: Listed): string => ("template" in each ? each.template : each.id);

const partIn = (setup: DatabaseSetup, part: SetupPart, id?: string): unknown =>
  isList(part) ? listIn(setup, part).find((each) => idOf(each) === id) : setup[part];
