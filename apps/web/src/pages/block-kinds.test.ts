import { describe, expect, test } from "vitest";
import { kindsFor } from "./block-kinds.ts";

const names = (words: string) => kindsFor(words).map(({ name }) => name);

describe("what is typed after / finds a kind of block", () => {
  test.each([
    ["head", ["Large heading", "Heading", "Small heading"]],
    ["small h", ["Small heading"]],
    ["TODO", ["Checklist"]],
    ["ist", []],
    // As everywhere in Loom, without regard to accents.
    ["cálloút", ["Callout"]],
  ])("%s", (typed, found) => expect(names(typed)).toEqual(found));
});
