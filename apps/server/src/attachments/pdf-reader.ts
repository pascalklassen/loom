// Takes the text out of one PDF, in a process of its own (pdf-text.ts starts it), so
// that a broken, huge or hostile file ends this process and never the server.
//
// The PDF is read in a worker thread, which may loop for good or eat memory. The
// main thread only watches: it sees the memory of the whole process, which a
// thread's own limits don't cover, and ends the process when it takes too much,
// or when the server is gone. How long it may take, the server says and ends.
//
// Built as a file of its own beside main.mjs, so it imports nothing of the server's.

import { constants, setPriority } from "node:os";
import { readFile } from "node:fs/promises";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

/** What this process tells the server, a page at a time. */
export type PdfReaderMessage =
  | { type: "started" }
  /** What it says is tidied already; "" for one that says nothing. */
  | { type: "page"; text: string }
  /** `cut` when there was more than it may take. */
  | { type: "done"; cut: boolean }
  | { type: "failed"; why: "locked" | "broken" | "too-much" };

export interface PdfReaderLimits {
  pages: number;
  /** Of all pages together. */
  characters: number;
  /** Of the whole process. */
  megabytes: number;
}

const lookEveryMs = 50;

if (isMainThread) watch();
else await readAll();

/** From the main thread to the server. */
function tellServer(message: PdfReaderMessage): void {
  process.send!(message);
}

/** From the worker thread to the main one. */
function tell(message: PdfReaderMessage): void {
  // The port of a thread, not a window's: it has no target origin.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  parentPort!.postMessage(message);
}

function watch(): void {
  const [path, limits] = process.argv.slice(2);
  if (!path || !limits || !process.send) throw new Error("Only the server starts this.");
  const { megabytes } = JSON.parse(limits) as PdfReaderLimits;
  /** The last word: nothing the thread still says comes after it. */
  const end = (message: PdfReaderMessage) => {
    worker.removeAllListeners();
    process.send!(message, undefined, undefined, () => process.exit(0));
  };
  process.on("disconnect", () => process.exit(0));
  try {
    setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // It isn't allowed to; then it is as important as any other.
  }
  tellServer({ type: "started" });
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { path, limits: JSON.parse(limits) as PdfReaderLimits },
    resourceLimits: { maxOldGenerationSizeMb: megabytes / 2 },
  });
  worker.on("message", (message: PdfReaderMessage) => {
    if (message.type === "page" || message.type === "started") tellServer(message);
    else end(message);
  });
  worker.on("error", (error: NodeJS.ErrnoException) => {
    const isMemory = error.code === "ERR_WORKER_OUT_OF_MEMORY";
    end({ type: "failed", why: isMemory ? "too-much" : "broken" });
  });
  worker.on("exit", () => end({ type: "failed", why: "broken" }));
  setInterval(() => {
    if (process.memoryUsage.rss() < megabytes * 2 ** 20) return;
    end({ type: "failed", why: "too-much" });
  }, lookEveryMs);
}

async function readAll(): Promise<void> {
  const { path, limits } = workerData as { path: string; limits: PdfReaderLimits };
  try {
    // pdf.js notes what is odd about a PDF, and most are.
    const { getDocument, VerbosityLevel } = await import("unpdf/pdfjs");
    const document = await getDocument({
      data: new Uint8Array(await readFile(path)),
      verbosity: VerbosityLevel.ERRORS,
      // Nothing is drawn, so no picture has to be unpacked and no font made.
      maxImageSize: 0,
      disableFontFace: true,
      useSystemFonts: false,
      enableXfa: false,
    }).promise;
    let left = limits.characters;
    let cut = document.numPages > limits.pages;
    for (let number = 1; number <= Math.min(document.numPages, limits.pages); number += 1) {
      const { text, isWhole } = await pageText(await document.getPage(number), left);
      tell({ type: "page", text: tidied(text) });
      left -= text.length;
      if (isWhole) continue;
      cut = true;
      break;
    }
    tell({ type: "done", cut });
  } catch (error) {
    const isLocked = (error as Error).name === "PasswordException";
    tell({ type: "failed", why: isLocked ? "locked" : "broken" });
  }
}

type PdfPage = Awaited<
  ReturnType<Awaited<ReturnType<typeof import("unpdf/pdfjs").getDocument>["promise"]>["getPage"]>
>;

/** What one page says, line by line, up to `most` characters. One it can't read says nothing. */
async function pageText(page: PdfPage, most: number): Promise<{ text: string; isWhole: boolean }> {
  let text = "";
  const reader = page.streamTextContent().getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const item of value.items) {
        if (!("str" in item)) continue;
        text += item.hasEOL ? `${item.str}\n` : item.str;
      }
      if (text.length > most) {
        await reader.cancel(new Error("That is enough."));
        return { text: text.slice(0, most), isWhole: false };
      }
    }
  } catch {
    // The pages after it may be fine.
  }
  page.cleanup();
  return { text, isWhole: true };
}

/** A page's lines as they read: a word that was split at the end of one is whole again. */
function tidied(text: string): string {
  return (
    text
      .toWellFormed()
      // oxlint-disable-next-line no-control-regex
      .replaceAll(/[\0-\x08\x0b-\x1f\x7f]/g, "")
      // Only from where a run of spaces begins: from each of them takes hours for a long one.
      .replaceAll(/(?<![ \t])[ \t]+$/gm, "")
      // "Vor-" before "und" or "oder" keeps its hyphen, and so does the next line's own word.
      .replaceAll(/(\p{Ll})[-\u00ad]\n(?!(?:und|oder|bzw|and|or)\b)(?=\p{Ll})/gu, "$1")
      .replaceAll(/\n{3,}/g, "\n\n")
      .trim()
  );
}
