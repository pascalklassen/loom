import { expect, test } from "vitest";
import { uiKitName } from "./index.ts";

test("uiKitName is loom-ui", () => {
  expect(uiKitName).toBe("loom-ui");
});
