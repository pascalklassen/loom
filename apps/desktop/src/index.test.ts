import { expect, test } from "vitest";
import { desktopName } from "./index.ts";

test("desktopName is loom-desktop", () => {
  expect(desktopName).toBe("loom-desktop");
});
