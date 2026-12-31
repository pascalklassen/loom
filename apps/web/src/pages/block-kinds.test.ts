import { describe, expect, test } from "vitest";
import { kindsFor, nameOfKind } from "./block-kinds.ts";

const names = (words: string) => kindsFor(words).map(nameOfKind);

const plain = ["Large heading", "Heading", "Small heading"];
const folding = ["Large folding heading", "Folding heading", "Small folding heading"];

describe("what is typed after / finds a kind of block", () => {
  test.each([
    ["head", [...plain, ...folding]],
    ["small h", ["Small heading"]],
    ["fold", ["Folding section", ...folding]],
    ["toggle h2", ["Folding heading"]],
    ["TODO", ["Checklist"]],
    ["ist", []],
    // Not those without more words, as "Quote", by what those are called in the code.
    ["pag", ["Page"]],
    ["tabs", ["Tabs"]],
    // As everywhere in Loom, without regard to accents.
    ["cálloút", ["Callout"]],
  ])("%s", (typed, found) => expect(names(typed)).toEqual(found));
});
