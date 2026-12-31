import { describe, expect, test } from "vitest";
import { kindsFor, nameOfKind } from "./block-kinds.ts";

const names = (words: string) => kindsFor(words).map(nameOfKind);

describe("what is typed after / finds a kind of block", () => {
  test.each([
    ["head", ["Large heading", "Heading", "Small heading"]],
    ["small h", ["Small heading"]],
    ["TODO", ["Checklist"]],
    ["ist", []],
    // Not those without more words, as "Quote", by what those are called in the code.
    ["pag", ["Page"]],
    // As everywhere in Loom, without regard to accents.
    ["cálloút", ["Callout"]],
  ])("%s", (typed, found) => expect(names(typed)).toEqual(found));
});
