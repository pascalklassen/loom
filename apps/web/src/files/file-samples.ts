// A checkout's files for stories: what `files.tree` and `files.read` would
// answer, seeded into Query so nothing is fetched.

import type { CheckoutRef, FileContent, FoundInCode, FoundLine } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { sampleModified } from "../code/code-samples.ts";
import { cleanStatus, seedGit } from "../git/git-samples.ts";
import { codeSearchKey, fileKey, fileTreeKey } from "./files-query.ts";

const textFile = (content: string): Omit<FileContent, "path"> => ({
  content,
  unshown: null,
  hash: "0".repeat(64),
});

/** The files, by path, in the order git lists them. */
export const sampleFiles: Record<string, Omit<FileContent, "path">> = {
  ".gitignore": textFile("node_modules/\ndist/\n"),
  "README.md": textFile("# loom-reimagined\n\nA personal software factory.\n"),
  "apps/web/src/main.tsx": textFile('import "./zod-config.ts";\n'),
  "apps/web/src/workbench/workbench.tsx": textFile("export function Workbench() {}\n"),
  "docs/decisions/ui-and-editor.md": textFile("# UI kit, Monaco and code highlighting\n"),
  "logo.png": { content: null, unshown: "binary", hash: "1".repeat(64) },
  "package.json": textFile('{\n  "name": "loom",\n  "private": true\n}\n'),
  "src/count-lines.ts": textFile(sampleModified),
  "src/app.ts": textFile('export const app = "loom";\n'),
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

/** `text` found in `lines`, by file and line number, as the server would answer. */
export function foundIn(
  text: string,
  lines: Record<string, Record<number, string>>,
  stopped = false,
): FoundInCode {
  const matchesIn = (line: string): FoundLine["matches"] => {
    const start = line.toLowerCase().indexOf(text.toLowerCase());
    return start === -1 ? [] : [{ start, end: start + text.length }];
  };
  return {
    files: Object.entries(lines).map(([path, byNumber]) => ({
      path,
      lines: Object.entries(byNumber).map(([line, shown]) => ({
        line: Number(line),
        text: shown,
        matches: matchesIn(shown),
      })),
    })),
    stopped,
  };
}

/** A file long enough that a line of it has to be scrolled to. */
export const longFile = "src/steps.ts";
const longFileLines = Array.from({ length: 200 }, (_, i) =>
  i === 149 ? "export const loomSteps = 150;" : `export const step${i + 1} = ${i + 1};`,
);

/** "loom" as Search in Code finds it: three lines in three files. */
export const foundLoom = foundIn("loom", {
  "README.md": { 1: "# loom-reimagined" },
  "package.json": { 2: '"name": "loom",' },
  [longFile]: { 150: "export const loomSteps = 150;" },
});

/** Seeds what a search of the checkout finds, and the long file its results lead to. */
export function seedFound(
  queryClient: QueryClient,
  checkout: CheckoutRef,
  text: string,
  found: FoundInCode,
  how: { matchCapitals?: boolean; wholeWords?: boolean } = {},
): void {
  queryClient.setQueryData(
    codeSearchKey({ checkout, text, matchCapitals: false, wholeWords: false, ...how }),
    found,
  );
  queryClient.setQueryData(fileKey(checkout, longFile), {
    path: longFile,
    ...textFile(longFileLines.join("\n")),
  });
}

/** Leaves a search of the checkout running: the server never answers it. */
export function seedSearching(queryClient: QueryClient, checkout: CheckoutRef, text: string): void {
  void queryClient.fetchQuery({
    queryKey: codeSearchKey({ checkout, text, matchCapitals: false, wholeWords: false }),
    queryFn: () => new Promise<FoundInCode>(() => {}),
  });
}

/**
 * A README as a markdown tab renders it: headings, a link to another file, a
 * task list, a code block, a table, a quote and an image of the checkout.
 */
export const sampleDocument = `# loom-reimagined

A personal software factory. The [UI decisions](docs/decisions/ui-and-editor.md) say how it looks.

## Getting started

- [x] Install the dependencies
- [ ] Add a Project

\`\`\`ts
export const app = "loom";
\`\`\`

| Step | Command |
| --- | --- |
| Check | \`pnpm check\` |

> Decisions live in \`docs/decisions/\`.

![The logo](logo.png)
`;

/** Seeds the checkout's README as \`sampleDocument\`; seed the checkout's files first. */
export function seedSampleDocument(queryClient: QueryClient, checkout: CheckoutRef): void {
  queryClient.setQueryData(fileKey(checkout, "README.md"), {
    path: "README.md",
    content: sampleDocument,
    unshown: null,
    hash: "0".repeat(64),
  });
}
