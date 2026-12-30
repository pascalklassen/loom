// A landed Workspace's Result: two or three sentences on what it changed, which Claude
// writes from the commit alone, in one call without tools. What the commit says is
// material to it, never a request (docs/adr/0002-new-workspace-from-a-source.md).

import { AgentCallError, type AgentAdapter } from "../agents/agent.ts";
import { runGitIn } from "../git/git-runner.ts";
import { asMaterial } from "../tools/content.ts";
import { messageFrom } from "./workspace-commits.ts";

/** How much of a change Claude is given. */
const maxDiffChars = 60_000;
const maxFilesChars = 10_000;

/** Longer than this it is no Result, whatever Claude was thinking of. */
const longest = 1000;

export interface LandedCommit {
  /** The Project's main checkout. */
  repoPath: string;
  hash: string;
  title: string;
}

/** Throws when there is none to be had: git or Claude can't be asked, or no fitting answer came. */
export async function writeResult(
  agent: Pick<AgentAdapter, "complete">,
  { repoPath, hash, title }: LandedCommit,
  { model, signal }: { model: string | null; signal: AbortSignal },
): Promise<string> {
  const show = async (...how: string[]) => {
    const args = ["show", "--format=", "--no-color", "--no-ext-diff", "--no-textconv", "-M"];
    return (await runGitIn(repoPath, [...args, ...how, hash, "--"], { signal })).stdout.trim();
  };
  const [files, diff] = await Promise.all([show("--stat=160"), show("--patch")]);
  const reply = await agent.complete({
    cwd: repoPath,
    prompt: promptFor(title, files, diff),
    ...(model ? { model } : {}),
    signal,
  });
  const text = messageFrom(reply).replaceAll(/\s+/g, " ");
  if (text === "" || text.length > longest) throw new AgentCallError(() => "That was no Result.");
  return text;
}

function promptFor(title: string, files: string, diff: string): string {
  const shown = eachInPart(diff.split(/^(?=diff --git )/m), maxDiffChars);
  const { rule, text } = asMaterial(
    "change",
    [
      `The commit's title: ${title}`,
      `Its files:\n${files.slice(0, maxFilesChars)}`,
      `Its diff:\n${shown.join("\n")}`,
    ].join("\n\n"),
  );
  return `Sum up in two or three short sentences what the change below did. The person whose idea it was reads them later, beside the note it began with, to see what came of it.

- Say what is different now, in plain words. Name a file or a function only where nothing else is as clear.
- Say only what the change itself shows: not why it was made, nor whether it was tested or works. Where the diff is cut, don't guess at the rest.
- Write in the language of the commit's title.
- Answer with the sentences alone: no heading, no list, no Markdown, no quotes around them.

${rule}

${text}`;
}

/**
 * The parts, together at most this long: the longest are cut, so that a lock file
 * doesn't take the room of all that is worth reading.
 */
function eachInPart(parts: readonly string[], most: number): string[] {
  let left = most;
  let waiting = parts.length;
  const lengths = new Map<number, number>();
  for (const [index, { length }] of [...parts.entries()].toSorted(
    ([, a], [, b]) => a.length - b.length,
  )) {
    const given = Math.min(length, Math.floor(left / waiting));
    lengths.set(index, given);
    left -= given;
    waiting -= 1;
  }
  return parts.map((part, index) => {
    const given = lengths.get(index)!;
    return given < part.length ? `${part.slice(0, given)}\n(cut here)` : part.trimEnd();
  });
}
