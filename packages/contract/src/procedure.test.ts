import { oc } from "@orpc/contract";
import { expect, test } from "vitest";
import { z } from "zod";
import { callerAllowed, defineContract, procedure } from "./procedure.ts";

const output = z.object({ ok: z.boolean() });

test("a procedure without Loom's metadata fails typecheck", () => {
  defineContract({
    // @ts-expect-error built from `oc` directly: no permission, no callers
    bare: oc.output(output),
  });

  defineContract({
    nested: {
      // @ts-expect-error built from `oc` directly, one level down
      bare: oc.input(output).output(output),
    },
  });

  // @ts-expect-error callers missing
  procedure({ permission: "read" });

  // @ts-expect-error permission missing
  procedure({ callers: ["person"] });

  // @ts-expect-error callers may not be empty
  procedure({ permission: "read", callers: [] });

  // @ts-expect-error unknown tier
  procedure({ permission: "root", callers: ["person"] });

  const ok = defineContract({
    fine: procedure({ permission: "read", callers: ["person"] }).output(output),
  });
  expect(ok.fine["~orpc"].meta).toEqual({ permission: "read", callers: ["person"] });
});

test("callerAllowed follows the procedure's callers", () => {
  const meta = { permission: "operate", callers: ["person"] } as const;
  expect(callerAllowed(meta, "person")).toBe(true);
  expect(callerAllowed(meta, "agent")).toBe(false);
});
