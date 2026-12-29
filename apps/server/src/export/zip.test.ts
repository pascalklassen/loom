// The zip file by itself, where it needs more files than a wire test can make.

import { expect, test } from "vitest";
import { readZip } from "../testing/read-zip.ts";
import { zipOf } from "./zip.ts";

test("more files than the first form of a zip file counts are all in it", async () => {
  const many = 65_600;
  async function* files() {
    for (let index = 0; index < many; index += 1) {
      yield { path: `rows/Task ${index}.md`, content: `# ${index}\n` };
    }
  }
  const parts: Uint8Array[] = [];
  for await (const part of zipOf(files(), new Date(2026, 11, 28))) parts.push(part);
  const read = readZip(Buffer.concat(parts));
  expect(read.size).toBe(many);
  expect(read.get("rows/Task 65599.md")?.toString()).toBe("# 65599\n");
}, 60_000);
