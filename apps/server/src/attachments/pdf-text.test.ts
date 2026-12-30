import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { pdfOf } from "../testing/pdf.ts";
import { readPdf } from "./pdf-text.ts";

test("a reader that is gone before Loom gets to its words has still said them all", async () => {
  const folder = mkdtempSync(join(tmpdir(), "loom-pdf-"));
  try {
    const path = join(folder, "Contract.pdf");
    writeFileSync(path, pdfOf(["Page one"], ["Page two"], ["Page three"]));
    const read = readPdf(path, new AbortController().signal);
    // The server is busy with something else until the reader has ended.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4_000);
    expect(await read).toEqual({
      outcome: "text",
      text: "Page one\n\nPage two\n\nPage three",
      cut: false,
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);
