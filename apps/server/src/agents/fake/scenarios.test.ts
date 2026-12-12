import { expect, test } from "vitest";
import { fakeTurn } from "./scenarios.ts";

test("the words after a message's context mentions pick its turn", () => {
  expect(fakeTurn('@notes.txt#L1\n@"my file.md"\n\nwrite notes.txt second draft')).toEqual(
    fakeTurn("write notes.txt second draft"),
  );
});

test("a message of mentions alone is echoed whole", () => {
  expect(fakeTurn("@notes.txt#L1")).toEqual([{ kind: "say", text: "You said: @notes.txt#L1" }]);
});
