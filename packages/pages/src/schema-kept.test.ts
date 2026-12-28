// A format as it is kept beside the Pages: a later build that no longer knows
// its blocks can still take apart and apply the changes made in it.

import { Schema } from "@tiptap/pm/model";
import { ReplaceStep, Step } from "@tiptap/pm/transform";
import { expect, test } from "vitest";
import { schemaOf, schemaToKeep } from "./schema-kept.ts";

test("a kept format reads and changes texts of blocks today's no longer has", () => {
  const old = new Schema({
    nodes: {
      doc: { content: "block+" },
      rule: { group: "block" },
      callout: {
        group: "block",
        content: "text*",
        attrs: { mood: { default: "calm" }, by: {}, until: { default: undefined } },
        toDOM: () => ["aside", 0],
      },
      text: {},
    },
    marks: { loud: {} },
  });
  const callout = old.nodes["callout"]!.create(
    { by: "me" },
    old.text("Mind the gap", [old.marks["loud"]!.create()]),
  );
  const doc = old.nodes["doc"]!.create(null, [old.nodes["rule"]!.create(), callout]);
  // Behind the rule, which is one long, and into the callout: "Mind ".
  const step = new ReplaceStep(2, 7, doc.slice(0, 0));

  const again = schemaOf(JSON.parse(JSON.stringify(schemaToKeep(old))));
  const read = again.nodeFromJSON(JSON.parse(JSON.stringify(doc)));
  expect(read.textContent).toBe("Mind the gap");
  const after = Step.fromJSON(again, step.toJSON()).apply(read).doc!;
  after.check();
  expect(after.textContent).toBe("the gap");
  expect(after.child(1).attrs).toEqual({ mood: "calm", by: "me", until: null });
});
