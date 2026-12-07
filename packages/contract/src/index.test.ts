import { expect, test } from "vitest";
import { contractVersion } from "./index.ts";

test("contractVersion is version 0", () => {
  expect(contractVersion).toBe(0);
});
