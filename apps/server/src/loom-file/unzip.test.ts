// Zip files read from the disk: those Loom writes, those others write, and those that
// aren't whole, which never come out as if they were.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { zipOf } from "../export/zip.ts";
import { DamagedZipError, Unzip } from "./unzip.ts";

let folder: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "loom-unzip-"));
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

async function zipped(files: Iterable<[path: string, content: string]>): Promise<Buffer> {
  const each = (async function* () {
    for (const [path, content] of files) yield { path, content };
  })();
  const parts: Uint8Array[] = [];
  for await (const part of zipOf(each, new Date("2027-01-10T08:00:00"))) parts.push(part);
  return Buffer.concat(parts);
}

async function opened<T>(bytes: Uint8Array, work: (zip: Unzip) => Promise<T>): Promise<T> {
  const path = join(folder, "a.zip");
  writeFileSync(path, bytes);
  const file = await open(path, "r");
  try {
    return await work(await Unzip.of(file));
  } finally {
    await file.close();
  }
}
const most = 1_000_000;
const bothTexts = async (zip: Unzip) => [await zip.text("a", most), await zip.text("b/c", most)];

const long = "Water the beans. ".repeat(20_000);
const two: [string, string][] = [
  ["a", "Beds"],
  ["b/c", long],
];

test("what was written is read again, a file at a time", async () => {
  await opened(await zipped(two), async (zip) => {
    expect(await bothTexts(zip)).toEqual(["Beds", long]);
    expect(zip.sizeOf("b/c")).toBe(long.length);
    expect(zip.sizeOf("c")).toBeNull();
    await expect(zip.text("c", most)).rejects.toThrow(DamagedZipError);
    await expect(zip.text("b/c", 100)).rejects.toThrow(DamagedZipError);
  });
});

test("one with more files than the first form of a zip file counts is read whole", async () => {
  const many = Array.from({ length: 0x10000 + 5 }, (_, index): [string, string] => [
    `${index}`,
    "",
  ]);
  many.push(["last", "here"]);
  await opened(await zipped(many), async (zip) =>
    expect(await zip.text("last", most)).toBe("here"),
  );
}, 60_000);

test("one that was cut off anywhere is refused", async () => {
  const bytes = await zipped([
    ["a", "Beds"],
    ["b/c", "Paths"],
  ]);
  for (let length = 0; length < bytes.length; length += 1) {
    await expect(opened(bytes.subarray(0, length), bothTexts)).rejects.toThrow(DamagedZipError);
  }
});

test("one with any byte changed is refused, or says the same", async () => {
  const bytes = await zipped([
    ["a", "Beds"],
    ["b/c", "Paths"],
  ]);
  for (let at = 0; at < bytes.length; at += 1) {
    const other = Buffer.from(bytes);
    other[at] = other[at]! ^ 0xff;
    const read = await opened(other, bothTexts).catch((error: unknown) => error);
    const isRefused = read instanceof DamagedZipError;
    expect(isRefused ? ["Beds", "Paths"] : read).toEqual(["Beds", "Paths"]);
  }
});

test("one that holds more than it says is read no further", async () => {
  const bytes = await zipped([["a", long]]);
  const list = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  bytes.writeUInt32LE(10, list + 24);
  await opened(bytes, async (zip) => {
    let size = 0;
    const read = async () => {
      for await (const chunk of zip.read("a")) size += chunk.length;
    };
    await expect(read()).rejects.toThrow(DamagedZipError);
    expect(size).toBe(0);
  });
});
