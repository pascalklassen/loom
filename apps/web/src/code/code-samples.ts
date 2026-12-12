// One TypeScript sample for the three code surfaces' stories, so their colours
// can be compared token for token. e2e/code.spec.ts holds a copy, for the tabs.

export const sampleOriginal = `import { readFile } from "node:fs/promises";

/** Counts the lines of a file. */
export async function countLines(path: string): Promise<number> {
  const text = await readFile(path, "utf8");
  return text.split("\\n").length;
}
`;

export const sampleModified = `import { readFile } from "node:fs/promises";

// Counts lines, ignoring a trailing newline.
export async function countLines(path: string, limit = 10_000): Promise<number> {
  const text = await readFile(path, "utf8");
  const lines = text.replace(/\\n$/, "").split("\\n");
  return Math.min(lines.length, limit);
}
`;

export const sampleMarkdown = `The change in \`countLines\`:

\`\`\`ts
${sampleModified.trimEnd()}
\`\`\`
`;
