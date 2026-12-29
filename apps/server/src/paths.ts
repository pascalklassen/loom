// How the server compares paths. Windows paths ignore case; POSIX paths don't.

import { realpath } from "node:fs/promises";
import { relative, resolve, isAbsolute } from "node:path";

/** A path as compared: lower case on Windows. */
export function pathKey(path: string): string {
  return process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
}

/** Whether `path` is `parent` or lies inside it. */
export function isInsideOrSame(parent: string, path: string): boolean {
  const rel = relative(pathKey(parent), pathKey(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** The same for two folders that are there, whatever links lead to them. */
export async function leadsInto(parent: string, path: string): Promise<boolean> {
  return isInsideOrSame(...(await Promise.all([realpath(parent), realpath(path)])));
}
