import { maxPdfBytes, maxTextFileBytes } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { beforeEach, expect, test, vi } from "vitest";
import { useComposerStore } from "./composer-store.ts";
import type { ContextChip } from "./context-chips.ts";
import { chipsOfContent, readIntoComposer } from "./content-chips.ts";

// What a chat that opens no files gets of a file from the person's computer.

const refused = vi.spyOn(toast, "error").mockReturnValue(0);
beforeEach(() => refused.mockClear());

const reasons = () => refused.mock.calls.map(([words]) => words);
const read = (name: string, inside: BlobPart, type = "") =>
  chipsOfContent([new File([inside], name, { type })], []);

test("an image, a PDF and text go with what is in them", async () => {
  expect(await read("bed.png", new Uint8Array([1, 2, 3]), "image/png")).toEqual([
    { kind: "picture", name: "bed.png", mediaType: "image/png", data: "AQID" },
  ]);
  expect(await read("rules", "%PDF-1.7\n")).toEqual([
    { kind: "content", file: { kind: "pdf", name: "rules", data: "JVBERi0xLjcK" } },
  ]);
  expect(await read("seeds.csv", "käse,12")).toEqual([
    { kind: "content", file: { kind: "text", name: "seeds.csv", text: "käse,12" } },
  ]);
  // As older programs on Windows save it.
  expect(await read("old.txt", new Uint8Array([0x6b, 0xe4, 0x73, 0x65]))).toEqual([
    { kind: "content", file: { kind: "text", name: "old.txt", text: "käse" } },
  ]);
  expect(reasons()).toEqual([]);
});

test("a file it can't take is left out, and says why", async () => {
  expect(await read("plan.docx", new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toEqual([]);
  expect(await read("nothing.txt", "")).toEqual([]);
  expect(await read("log.txt", "x".repeat(maxTextFileBytes + 1))).toEqual([]);
  expect(await read("book.pdf", "%PDF-".padEnd(maxPdfBytes + 1))).toEqual([]);
  expect(reasons()).toEqual([
    "Claude can't read plan.docx in this chat. It takes images, PDFs and text.",
    "nothing.txt is empty",
    "log.txt is longer than 256 KB, too long to send",
    "book.pdf is larger than 10 MB, too large to send",
  ]);
});

const pdf = (name: string) => new File(["%PDF-".padEnd(8 * 1024 * 1024)], name);

test("a message takes 20 MB of files, those it holds already among them", async () => {
  const held = await chipsOfContent([pdf("a.pdf"), pdf("b.pdf")], []);
  expect(held).toHaveLength(2);
  expect(await chipsOfContent([pdf("c.pdf")], held)).toEqual([]);
  expect(reasons()).toEqual(["c.pdf doesn't fit: a message takes 20 MB of files"]);
});

test("a composer's files are read when its chat goes to a Project without a repository", async () => {
  const seeds = new File(["kale,12"], "seeds.csv");
  const picture: ContextChip = {
    kind: "picture",
    name: "bed.png",
    mediaType: "image/png",
    data: "AQID",
  };
  useComposerStore
    .getState()
    .addChips("home", [
      { kind: "attached", name: "seeds.csv", path: "/tmp/seeds.csv", file: seeds },
      picture,
      { kind: "file", path: "src/app.ts" },
    ]);
  await readIntoComposer("home");
  expect(useComposerStore.getState().chips.home).toEqual([
    picture,
    { kind: "content", file: { kind: "text", name: "seeds.csv", text: "kale,12" } },
  ]);
  expect(reasons()).toEqual(["app.ts is left out: this Project has no repository"]);
});
