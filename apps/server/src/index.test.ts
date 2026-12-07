import { expect, test } from "vitest";
import { serverName } from "./index.ts";

test("serverName is built from the contract version", () => {
  expect(serverName).toBe("loom-server (contract v0)");
});
