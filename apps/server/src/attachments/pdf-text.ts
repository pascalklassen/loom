// The text of a PDF, taken out in a process of its own (pdf-reader.ts), which gets
// only so much time and memory. Whatever the PDF does, the server goes on.

import { fork } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cleanEnvironment } from "../processes/process-tree.ts";
import type { PdfReaderLimits, PdfReaderMessage } from "./pdf-reader.ts";

/** A thousand pages of a dense book have about this many letters. */
const limits: PdfReaderLimits = { pages: 3000, characters: 2_000_000, megabytes: 1024 };
/** For the whole PDF, and for one page of it: what takes longer hardly ever ends. */
const allMs = 60_000;
const pageMs = 15_000;

export type PdfText =
  /** `cut` when the PDF has more than that. */
  | { outcome: "text"; text: string; cut: boolean }
  /** Its pages are pictures, as of a scan. */
  | { outcome: "no-text" }
  /** It asks for a password; it isn't a PDF inside; or it takes more than a PDF may. */
  | { outcome: "locked" | "broken" | "too-much" };

/** Built beside main.mjs (vite.config.ts); from source it is the file next to this one. */
const built = fileURLToPath(new URL("./pdf-reader.mjs", import.meta.url));
const source = fileURLToPath(new URL("./pdf-reader.ts", import.meta.url));

/**
 * Reads the PDF at `path`. Throws when that couldn't even begin, or `signal` ended
 * it: neither says anything about the PDF.
 */
export function readPdf(path: string, signal: AbortSignal): Promise<PdfText> {
  return new Promise((resolve, reject) => {
    // Under Electron this process is its binary, which has to be told to be Node.
    const child = fork(existsSync(built) ? built : source, [path, JSON.stringify(limits)], {
      env: { ...cleanEnvironment(), ELECTRON_RUN_AS_NODE: "1" },
      execArgv: [],
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const pages: string[] = [];
    let isStarted = false;
    /** What came before it went too far stays. */
    const soFar = (cut: boolean): PdfText | null => {
      const text = tidied(pages.join("\n\n"));
      return text === "" ? null : { outcome: "text", text, cut };
    };
    const settle = (say: () => void) => {
      clearTimeout(all);
      clearTimeout(page);
      signal.removeEventListener("abort", stopped);
      child.removeAllListeners();
      // It may be gone already, or its end may still be on the way.
      child.on("error", () => {});
      child.kill("SIGKILL");
      say();
    };
    const tooMuch = () => settle(() => resolve(soFar(true) ?? { outcome: "too-much" }));
    const stopped = () => settle(() => reject(new Error("Loom stops")));
    const all = setTimeout(tooMuch, allMs);
    let page = setTimeout(tooMuch, pageMs);
    signal.addEventListener("abort", stopped, { once: true });
    if (signal.aborted) return stopped();

    child.on("message", (message: PdfReaderMessage) => {
      clearTimeout(page);
      page = setTimeout(tooMuch, pageMs);
      if (message.type === "started") isStarted = true;
      else if (message.type === "page") pages.push(message.text);
      else if (message.type === "done") {
        settle(() => resolve(soFar(message.cut) ?? { outcome: "no-text" }));
      } else if (message.why === "too-much") tooMuch();
      else settle(() => resolve({ outcome: message.why }));
    });
    child.on("error", (error) => settle(() => reject(error)));
    // Without a last word: the system took it down, for its memory most likely.
    child.on("exit", (code, by) => {
      if (isStarted) tooMuch();
      else settle(() => reject(new Error(`The PDF reader didn't start (${code ?? by})`)));
    });
  });
}

/** Its lines as they read: a word that was split at the end of one is whole again. */
function tidied(text: string): string {
  return (
    text
      .toWellFormed()
      // oxlint-disable-next-line no-control-regex
      .replaceAll(/[\0-\x08\x0b-\x1f\x7f]/g, "")
      .replaceAll(/[ \t]+$/gm, "")
      // "Vor-" before "und" or "oder" keeps its hyphen, and so does the next line's own word.
      .replaceAll(/(\p{Ll})[-\u00ad]\n(?!(?:und|oder|bzw|and|or)\b)(?=\p{Ll})/gu, "$1")
      .replaceAll(/\n{3,}/g, "\n\n")
      .trim()
  );
}
