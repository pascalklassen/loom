// What Search finds, the best match first: names before text, a name with a slip
// after the right ones, Pages' text before chats' (issue 40). It is told what
// there is and which texts hold a word, so it is the same over Loom's database, in
// a story, and over the few Pages a Session sees.

import type { SearchNarrowing } from "./search.ts";
import { fold, isLongEnough, matchName, type Named } from "./search-match.ts";

/** One thing with a name; `kind` and `id` together are its step, such as `page:<id>`. */
export interface Findable extends Named {
  kind: "project" | "workspace" | "page" | "chat";
  id: string;
  /** Null for a chat across all Projects. */
  projectId: string | null;
  /** Its Workspace is over: it comes after what matches as well. */
  closed: boolean;
  changedAt: number;
  /** What `FindableTexts` knows its text by; absent without one. */
  textKey?: string;
}

/** The texts, as something that looks words up in them. The words are folded. */
export interface FindableTexts {
  /** The keys of all texts that hold a word long enough (`isLongEnough`). */
  having(word: string): ReadonlySet<string>;
  /** Those of a few texts that hold a word, however short. */
  havingAmong(textKeys: readonly string[], word: string): ReadonlySet<string>;
}

/** Where the person is, what they opened last, the newest first, and what they narrowed Search to. */
export interface SearchedFrom {
  projectId: string | null;
  recent: readonly string[];
  only?: SearchNarrowing;
}

export interface FoundThing<T extends Findable> {
  thing: T;
  /** Its name holds the words, or does but for a slip, or its text is needed too. */
  by: "name" | "typo" | "text";
}

/** Whether Search is narrowed to anything. */
export const isNarrowed = (only: SearchNarrowing): boolean =>
  Object.values(only).some((each) => each !== undefined);

const isLeftBy =
  ({ projectId, kind, changedSince }: SearchNarrowing) =>
  (thing: Findable): boolean =>
    (projectId === undefined || thing.projectId === projectId) &&
    (kind === undefined ||
      thing.kind === kind ||
      (kind === "chat" && thing.kind === "workspace" && thing.textKey !== undefined)) &&
    (changedSince === undefined || thing.changedAt >= changedSince);

/**
 * Every thing that holds all the words, each once, the best match first. Without words,
 * all that a narrowed Search leaves, what was changed last first.
 */
export function findThings<T extends Findable>(
  all: readonly T[],
  words: readonly string[],
  texts: FindableTexts,
  { projectId, recent, only = {} }: SearchedFrom,
): FoundThing<T>[] {
  if (words.length === 0 && !isNarrowed(only)) return [];
  const things = all.filter(isLeftBy(only));
  if (words.length === 0) {
    return things
      .toSorted((a, b) => b.changedAt - a.changedAt)
      .map((thing) => ({ thing, by: "name" }));
  }
  const byName = new Map(things.map((thing) => [thing, matchName(thing, words)] as const));
  const byText = foundByText(
    things.filter((thing) => !byName.get(thing)),
    words,
    texts,
  );
  const whole = words.join(" ");
  const ranked = things.flatMap((thing) => {
    const by = byName.get(thing) ?? (byText.has(thing) ? "text" : null);
    if (!by) return [];
    const opened = recent.indexOf(`${thing.kind}:${thing.id}`);
    const order = [
      by === "name"
        ? Number(fold(thing.name).trim() !== whole)
        : by === "typo"
          ? 2
          : thing.kind === "page"
            ? 3
            : 4,
      Number(thing.closed),
      Number(projectId === null || thing.projectId !== projectId),
      opened === -1 ? recent.length : opened,
      -thing.changedAt,
    ];
    return [{ thing, by, order } as const];
  });
  return ranked
    .toSorted((a, b) => {
      const differs = a.order.findIndex((each, index) => each !== b.order[index]);
      return differs === -1 ? 0 : a.order[differs]! - b.order[differs]!;
    })
    .map(({ thing, by }) => ({ thing, by }));
}

/** The things that hold every word, those their names lack in their text. */
function foundByText<T extends Findable>(
  things: readonly T[],
  words: readonly string[],
  texts: FindableTexts,
): ReadonlySet<T> {
  const long = words.filter(isLongEnough);
  // One or two letters alone would find nearly every text.
  if (long.length === 0) return new Set();
  const short = words.filter((word) => !isLongEnough(word));
  const having = new Map(long.map((word) => [word, texts.having(word)]));
  let found = things.flatMap((thing) => {
    const { textKey, name, project } = thing;
    if (textKey === undefined) return [];
    const own = fold(name);
    const around = project === null ? "" : fold(project);
    const inText = (word: string) => having.get(word)?.has(textKey) ?? false;
    return long.every((word) => inText(word) || own.includes(word) || around.includes(word))
      ? [{ thing, textKey, own, around, inText }]
      : [];
  });
  for (const word of short) {
    const has = texts.havingAmong(
      found.filter(({ own }) => !own.includes(word)).map(({ textKey }) => textKey),
      word,
    );
    having.set(word, has);
    found = found.filter(
      ({ own, around, textKey }) => has.has(textKey) || own.includes(word) || around.includes(word),
    );
  }
  // Not by its Project's name alone.
  return new Set(
    found
      .filter(({ own, inText }) => words.some((word) => own.includes(word) || inText(word)))
      .map(({ thing }) => thing),
  );
}
