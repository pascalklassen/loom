// A path of a checkout, a Workspace's Worktree or a Project's main checkout,
// checked the one way everything that reads or writes a checkout's files does:
// relative, never `..` out of it, and inside it once links are followed. A file
// read for a diff is read as git sees it: a link is its own text, never the
// file it points at, and only a regular file's bytes are read, so a device or a
// pipe is never opened.

import { constants } from "node:fs";
import { lstat, mkdir, open, readlink, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, normalize, sep } from "node:path";
import { t } from "@loom/language";
import { isInsideOrSame } from "../paths.ts";
import { WorkspaceError } from "../workspaces/workspace-error.ts";

/** Files larger than this are shown as too large, not diffed. */
export const maxDiffBytes = 2 * 1024 * 1024;

export type Text = { kind: "text"; text: string } | { kind: "binary" } | { kind: "too-large" };

/**
 * `path` as given, once it is known to be checkout-relative; refused with
 * `outside-checkout` when it leaves the checkout. Git takes it as it is.
 */
export function checkoutRelative(path: string): string {
  const clean = normalize(path);
  if (isAbsolute(clean) || clean === ".." || clean.startsWith(`..${sep}`)) throw outside(path);
  return path;
}

/**
 * The real path of `path` in `root`, links followed, or null when nothing is
 * there; refused when it leaves the checkout.
 */
export async function insideCheckout(root: string, path: string): Promise<string | null> {
  const clean = checkoutRelative(path);
  let real: string;
  try {
    real = await realpath(join(root, clean));
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  if (!isInsideOrSame(await realpath(root), real)) throw outside(path);
  return real;
}

/**
 * Where a file that isn't there yet goes. Its folder must stay inside the
 * checkout once links are followed, which is checked before any folder is
 * made, and again after.
 */
export async function newFileIn(root: string, path: string): Promise<string> {
  const clean = checkoutRelative(path);
  const folder = join(root, dirname(clean));
  const realRoot = await realpath(root);
  if (!isInsideOrSame(realRoot, await nearestReal(folder))) throw outside(path);
  await mkdir(folder, { recursive: true });
  const real = await realpath(folder);
  if (!isInsideOrSame(realRoot, real)) throw outside(path);
  return join(real, basename(clean));
}

/**
 * A checkout file's text as git sees it, or null when nothing is there. Its
 * folder must be inside the checkout once links are followed; the file itself
 * is not followed.
 */
export async function checkoutText(root: string, path: string): Promise<Text | null> {
  const clean = checkoutRelative(path);
  let folder: string;
  try {
    folder = await realpath(join(root, dirname(clean)));
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  if (!isInsideOrSame(await realpath(root), folder)) throw outside(path);
  const file = join(folder, basename(clean));
  const info = await lstat(file).catch((error: unknown) => {
    if (isMissing(error)) return null;
    throw error;
  });
  if (info === null) return null;
  if (info.isSymbolicLink()) return { kind: "text", text: await readlink(file) };
  if (!info.isFile()) return { kind: "binary" };
  if (info.size > maxDiffBytes) return { kind: "too-large" };
  // Not following a link nor waiting on a pipe put there since the lstat.
  const handle = await open(
    file,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const opened = await handle.stat();
    if (!opened.isFile()) return { kind: "binary" };
    if (opened.size > maxDiffBytes) return { kind: "too-large" };
    return decode(await handle.readFile());
  } finally {
    await handle.close();
  }
}

export function decode(bytes: Buffer): Text {
  if (bytes.subarray(0, 8000).includes(0)) return { kind: "binary" };
  return { kind: "text", text: bytes.toString("utf8") };
}

/** Whether `error` is a refusal of a path outside the checkout. */
export function isOutside(error: unknown): boolean {
  return error instanceof WorkspaceError && error.refusal === "outside-checkout";
}

function outside(path: string): WorkspaceError {
  return new WorkspaceError(
    "conflict",
    () => t("refused.files.outside", { path }),
    "outside-checkout",
  );
}

/** The real path of `path`, or of its nearest folder that exists. */
async function nearestReal(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (!isMissing(error) || dirname(path) === path) throw error;
    return nearestReal(dirname(path));
  }
}

function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR";
}
