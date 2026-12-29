// Where the files are today that a text links to, asked of git for all of them at once
// and for so long at most. The files themselves are in linked-files.ts.

import { linkAddressOf, type FileNow, type LinesSaid, type LinkTarget } from "@loom/contract";
import type { FileLinkIn } from "@loom/pages";

type FileThere = Extract<FileNow, { state: "there" }>;

/** Where linked files are, by the link (`linkKey`). */
export type FilesNow = ReadonlyMap<string, FileThere>;

/** Links to the same lines may have been made at different times, and mean others today. */
export const linkKey = (to: LinkTarget, words: LinesSaid | null = null): string =>
  JSON.stringify([linkAddressOf(to), words]);

/**
 * Those that `fileNow` says are there. One that takes longer than `forMs`, or isn't
 * there yet when `signal` aborts, is left out, as is one it answers nothing for.
 */
export async function filesNow(
  links: readonly FileLinkIn[],
  fileNow: (link: FileLinkIn) => Promise<FileNow | null> | null,
  { forMs, signal }: { forMs: number; signal?: AbortSignal },
): Promise<FilesNow> {
  const found = new Map<string, FileThere>();
  if (links.length === 0 || forMs <= 0 || signal?.aborted) return found;
  const asked = links.map(async (link) => {
    const file = await fileNow(link);
    if (file?.state === "there") found.set(linkKey(link.to, link.words), file);
  });
  const enough = Promise.withResolvers<void>();
  const timer = setTimeout(enough.resolve, forMs);
  const stop = () => enough.resolve();
  signal?.addEventListener("abort", stop);
  try {
    await Promise.race([Promise.all(asked), enough.promise]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
  // What is found later than this comes too late.
  return new Map(found);
}
