// Where a file a tool call names sits in the checkout the thread works in, so
// the Transcript can open it as a tab. Claude Code names files by absolute
// path; a tab names them relative to the checkout, with forward slashes
// (`file:src/app.ts`).

import { createContext, use } from "react";

const drive = /^[a-z]:\//i;

function slashed(path: string): string {
  return path.replaceAll("\\", "/");
}

/**
 * `path` relative to the checkout at `root`, or undefined when it lies
 * outside it. A relative path is taken as the checkout's already. Paths with
 * a drive letter compare without case, as Windows does.
 */
export function checkoutRelative(root: string, path: string): string | undefined {
  const target = slashed(path);
  let relative: string;
  if (target.startsWith("/") || drive.test(target)) {
    const base = slashed(root).replace(/\/+$/, "");
    const windows = drive.test(base);
    const [baseKey, targetKey] = windows
      ? [base.toLowerCase(), target.toLowerCase()]
      : [base, target];
    if (!targetKey.startsWith(`${baseKey}/`)) return undefined;
    relative = target.slice(base.length + 1);
  } else {
    relative = target.replace(/^(\.\/)+/, "");
  }
  const parts = relative.split("/").filter((part) => part !== "" && part !== ".");
  if (parts.length === 0 || parts.includes("..")) return undefined;
  return parts.join("/");
}

/** The folder the shown thread works in: a Worktree, or a Project's main checkout. */
export const CheckoutContext = createContext<string | null>(null);

/** The checkout-relative path of a file a tool call names, if it is in the checkout. */
export function useCheckoutPath(path: string | null): string | undefined {
  const root = use(CheckoutContext);
  return root && path ? checkoutRelative(root, path) : undefined;
}

/** A path's last part. */
export function fileName(path: string): string {
  return slashed(path).split("/").at(-1) || path;
}

/** The folder a path is in; empty for one at the top. */
export function folderOf(path: string): string {
  return slashed(path).split("/").slice(0, -1).join("/");
}
