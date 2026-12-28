// What the workbench knows about each kind of tab, without its component. A
// kind is declared in the contract (`panelKind`); this table says what it is
// called, and `panels.tsx` gives it a component.
// A new kind fails to typecheck here until it is listed.

import {
  isMarkdownPath,
  panelKind,
  shownImageTypeOf,
  type PanelKind,
  type PanelParams,
} from "@loom/contract";

/**
 * The kinds a stored layout may still name, which are in the right sidebar or
 * pages of their own now, or gone.
 */
type GoneKind =
  | "compare"
  | "files"
  | "changes"
  | "settings"
  | "doctor"
  | "thread"
  | "overview"
  | "workspaces"
  | "threads"
  | "agent"
  | "inbox";

/** What a tab of each kind is called; one with a path goes by its file's name. */
export const panelKinds = {
  file: "File",
  diff: "Diff",
  image: "Image",
  markdown: "Markdown",
  draft: "Draft",
} satisfies Record<Exclude<PanelKind, GoneKind>, string>;

/** A kind of tab Code shows. */
export type CodeKind = keyof typeof panelKinds;
/** What a tab of Code shows. */
export type CodeParams = PanelParams & { kind: CodeKind };

const isCodeKind = (kind: unknown): kind is CodeKind =>
  typeof kind === "string" && Object.hasOwn(panelKinds, kind);

/** Every name a stored layout may give a panel, those Code has no more too. */
export const storedKinds: readonly PanelKind[] = panelKind.options;

/** A panel's title: its file's name for a tab with a path, else what the kind is called. */
export function panelTitle(params: CodeParams): string {
  if (!params.path) return panelKinds[params.kind];
  const name = params.path.slice(params.path.lastIndexOf("/") + 1);
  if (params.kind === "diff") return `${name} · Diff`;
  if (params.kind === "draft") return `${name} · Draft vs disk`;
  return name;
}

/**
 * A panel's id in the layout, which is also how the URL names an active tab:
 * `<kind>:<path>` (`file:src/app.ts`).
 */
export function panelId(params: CodeParams): string {
  return `${params.kind}:${params.path ?? ""}`;
}

/** The params a tab id names, or undefined when it names no tab. */
export function tabParams(tabId: string): CodeParams | undefined {
  const colon = tabId.indexOf(":");
  if (colon === -1) return undefined;
  const kind = tabId.slice(0, colon);
  const path = tabId.slice(colon + 1);
  return isCodeKind(kind) && path ? { kind, path } : undefined;
}

/**
 * The params as Loom's, which dockview hands back untyped; undefined for a
 * panel Code has no more.
 */
export function panelParamsOf(params: unknown): CodeParams | undefined {
  return isCodeKind((params as { kind?: unknown } | undefined)?.kind)
    ? (params as CodeParams)
    : undefined;
}

/** The kinds of tab that show a file of the checkout itself, by its path. */
export type FileKind = "file" | "image" | "markdown";

/**
 * The tab a file of the checkout opens in: an image in an image tab, markdown
 * rendered, anything else in Monaco.
 */
export function fileTabOf(path: string): { kind: FileKind; path: string } {
  if (shownImageTypeOf(path)) return { kind: "image", path };
  if (isMarkdownPath(path)) return { kind: "markdown", path };
  return { kind: "file", path };
}

/** Whether a tab shows its file itself (not its diff): Files reveals it. */
export function showsFile(kind: CodeKind): kind is FileKind {
  return kind === "file" || kind === "image" || kind === "markdown";
}

/** Whether a tab edits its file into a draft: a file tab, or a markdown tab's source. */
export function editsFile(kind: CodeKind): boolean {
  return kind === "file" || kind === "markdown";
}
