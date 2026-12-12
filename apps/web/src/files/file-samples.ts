// A checkout's files for stories: what `files.tree` and `files.read` would
// answer, seeded into Query so nothing is fetched.

import type { CheckoutRef, FileContent } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { sampleModified } from "../code/code-samples.ts";
import { cleanStatus, seedGit } from "../git/git-samples.ts";
import { fileKey, fileTreeKey } from "./files-query.ts";

const text = (content: string): Omit<FileContent, "path"> => ({
  content,
  unshown: null,
  hash: "0".repeat(64),
});

/** The files, by path, in the order git lists them. */
export const sampleFiles: Record<string, Omit<FileContent, "path">> = {
  ".gitignore": text("node_modules/\ndist/\n"),
  "README.md": text("# loom-reimagined\n\nA personal software factory.\n"),
  "apps/web/src/main.tsx": text('import "./zod-config.ts";\n'),
  "apps/web/src/workbench/workbench.tsx": text("export function Workbench() {}\n"),
  "docs/decisions/ui-and-editor.md": text("# UI kit, Monaco and code highlighting\n"),
  "logo.png": { content: null, unshown: "binary", hash: "1".repeat(64) },
  "package.json": text('{\n  "name": "loom",\n  "private": true\n}\n'),
  "src/count-lines.ts": text(sampleModified),
  "src/app.ts": text('export const app = "loom";\n'),
};

export const sampleFilePaths = Object.keys(sampleFiles);

/**
 * Seeds the checkout's tree and every file's content; a Workspace's checkout
 * also gets its git status, clean unless the story seeds another after this.
 */
export function seedCheckoutFiles(queryClient: QueryClient, checkout: CheckoutRef): void {
  if ("workspaceId" in checkout) seedGit(queryClient, checkout.workspaceId, cleanStatus);
  queryClient.setQueryData(fileTreeKey(checkout), { paths: sampleFilePaths });
  for (const [path, file] of Object.entries(sampleFiles)) {
    queryClient.setQueryData(fileKey(checkout, path), { path, ...file });
  }
}
