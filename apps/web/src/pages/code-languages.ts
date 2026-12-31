// The languages a block of code can be in: those the highlighter knows
// (code/highlighter.ts), by the names people call them.

import { t } from "@loom/language";

interface Language {
  id: string;
  name: string;
  /** What else it goes by, in what is pasted. */
  also?: readonly string[];
}

export const languages: readonly Language[] = [
  { id: "css", name: "CSS" },
  { id: "diff", name: "Diff" },
  { id: "go", name: "Go" },
  { id: "html", name: "HTML" },
  { id: "javascript", name: "JavaScript", also: ["js", "mjs", "cjs"] },
  { id: "json", name: "JSON" },
  { id: "jsx", name: "JSX", also: ["javascriptreact"] },
  { id: "markdown", name: "Markdown", also: ["md"] },
  { id: "mermaid", name: "Mermaid", also: ["mmd"] },
  { id: "python", name: "Python", also: ["py"] },
  { id: "rust", name: "Rust", also: ["rs"] },
  { id: "shellscript", name: "Shell", also: ["bash", "sh", "shell", "zsh"] },
  { id: "sql", name: "SQL" },
  { id: "toml", name: "TOML" },
  { id: "tsx", name: "TSX", also: ["typescriptreact"] },
  { id: "typescript", name: "TypeScript", also: ["ts", "mts", "cts"] },
  { id: "yaml", name: "YAML", also: ["yml"] },
];

/** The one a block says it is in, or undefined for none, and for one Loom has no colours for. */
export function languageOf(named: string | null): Language | undefined {
  const asked = named?.toLowerCase();
  return languages.find(({ id, also }) => id === asked || also?.includes(asked ?? ""));
}

/** What to call it: one Loom doesn't know keeps the name it came with. */
export const languageName = (named: string | null): string =>
  languageOf(named)?.name ?? named ?? t("code.plainText");
