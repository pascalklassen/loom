import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { writeFileAtomic } from "./atomic-file.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "loom-atomic-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("writes a new file and replaces an existing one, leaving no temp file", async () => {
  const path = join(dir, "config.json");
  await writeFileAtomic(path, "one");
  expect(readFileSync(path, "utf8")).toBe("one");
  await writeFileAtomic(path, new TextEncoder().encode("two"));
  expect(readFileSync(path, "utf8")).toBe("two");
  expect(readdirSync(dir)).toEqual(["config.json"]);
});

test("a write interrupted after the temp file is written leaves the original intact", async () => {
  const path = join(dir, "config.json");
  writeFileSync(path, "original");
  let tempContent = "";

  const write = writeFileAtomic(path, "replacement", {
    beforeRename: (tempPath) => {
      tempContent = readFileSync(tempPath, "utf8");
      throw new Error("the process died here");
    },
  });

  await expect(write).rejects.toThrow("the process died here");
  expect(tempContent).toBe("replacement");
  expect(readFileSync(path, "utf8")).toBe("original");
  expect(readdirSync(dir)).toEqual(["config.json"]);
});
