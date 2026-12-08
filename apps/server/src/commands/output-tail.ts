// What Loom keeps of a command's output (plan step 5.5): the last 100 lines,
// plus earlier lines that look like errors, within 16 KiB. That is what a
// person reads first when a check fails, and what goes to the agent.

export const tailLines = 100;
export const maxTailBytes = 16 * 1024;

const errorLine =
  /\b(error|errors|failed|failure|fatal|panic|exception|traceback)\b|^\s*(FAIL|✗|×)\s|(^|\s)E\d{3,5}\b/i;

/** What a kept line costs in the budget, with its newline. */
const bytes = (line: string) => Buffer.byteLength(line, "utf8") + 1;
/** An earlier error line also costs the gap note before it. */
const errorCost = (line: string) => bytes(line) + 32;

/** Lines `count` long, phrased for a gap. */
const gap = (count: number) => `… ${count} line${count === 1 ? "" : "s"} left out`;

export function trimOutput(text: string): string {
  // Carriage returns redraw a line in place: keep only the last drawing.
  const lines = text
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line) => line.slice(line.lastIndexOf("\r") + 1));
  if (lines.at(-1) === "") lines.pop();

  const tailStart = Math.max(0, lines.length - tailLines);
  const tail = lines.slice(tailStart);
  const earlierErrors = lines
    .slice(0, tailStart)
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => errorLine.test(line));

  // Earlier errors get up to a quarter of the budget, the latest of them
  // first, so a long tail can't crowd them out. The tail gets the rest, and
  // what the tail leaves goes to older errors.
  let budget = maxTailBytes;
  let errorShare = maxTailBytes / 4;
  let firstKeptError = earlierErrors.length;
  while (firstKeptError > 0) {
    const cost = errorCost(earlierErrors[firstKeptError - 1]!.line);
    if (cost > errorShare) break;
    errorShare -= cost;
    budget -= cost;
    firstKeptError -= 1;
  }
  const keptTail: string[] = [];
  for (let i = tail.length - 1; i >= 0; i -= 1) {
    const cost = bytes(tail[i]!);
    if (cost > budget) {
      // One huge line: keep its end.
      if (keptTail.length === 0) keptTail.unshift(cutFromStart(tail[i]!, budget - 64));
      break;
    }
    budget -= cost;
    keptTail.unshift(tail[i]!);
  }
  if (keptTail.length === tail.length) {
    while (firstKeptError > 0) {
      const cost = errorCost(earlierErrors[firstKeptError - 1]!.line);
      if (cost > budget) break;
      budget -= cost;
      firstKeptError -= 1;
    }
  }
  const keptErrors = earlierErrors.slice(firstKeptError);

  const out: string[] = [];
  let next = 0;
  for (const { line, index } of keptErrors) {
    if (index > next) out.push(gap(index - next));
    out.push(line);
    next = index + 1;
  }
  const keptTailStart = lines.length - keptTail.length;
  if (keptTailStart > next) out.push(gap(keptTailStart - next));
  out.push(...keptTail);
  return out.join("\n");
}

function cutFromStart(line: string, maxBytes: number): string {
  let cut = line;
  while (Buffer.byteLength(cut, "utf8") > maxBytes) cut = cut.slice(Math.ceil(cut.length / 8));
  return `…${cut}`;
}

/**
 * Gathers a running command's output for `trimOutput`, within bounded memory:
 * once the text passes 4 MiB, the older half shrinks to its error lines.
 */
export class OutputCollector {
  static readonly maxChars = 4 * 1024 * 1024;
  #earlier: string[] = [];
  #text = "";

  push(text: string): void {
    this.#text += text;
    if (this.#text.length <= OutputCollector.maxChars) return;
    const cut = this.#text.indexOf("\n", this.#text.length / 2);
    if (cut < 0) {
      this.#text = this.#text.slice(-OutputCollector.maxChars / 2);
      return;
    }
    const older = this.#text.slice(0, cut).split("\n");
    this.#text = this.#text.slice(cut + 1);
    const errors = older.filter((line) => errorLine.test(line));
    this.#earlier.push(...errors, gap(older.length - errors.length));
    // Earlier errors past a few hundred would never fit the 16 KiB anyway.
    if (this.#earlier.length > 400) this.#earlier = this.#earlier.slice(-400);
  }

  trimmed(): string {
    const earlier = this.#earlier.length > 0 ? `${this.#earlier.join("\n")}\n` : "";
    return trimOutput(earlier + this.#text);
  }
}
