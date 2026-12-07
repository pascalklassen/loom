import { expect, test } from "vitest";
import { webName } from "./index.ts";

test("webName is built from contract and ui", () => {
  expect(webName).toBe("loom-web (contract v0, loom-ui)");
});
