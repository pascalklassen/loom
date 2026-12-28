// What the workbench knows about each kind of panel, without its component. A
// kind is declared in the contract (`panelKind`); this table says where it
// opens and whether there is one of it, and `panels.tsx` gives it a component.
// A new kind fails to typecheck here until it is placed.

import {
  isMarkdownPath,
  panelKind,
  shownImageTypeOf,
  type PanelKind,
  type PanelParams,
} from "@loom/contract";

/** The areas of the default layout. Tabs open in `main`. */
export type Area = "left" | "main" | "bottom";

export interface PanelKindFacts {
  /** What a panel of the kind is called; one with a path goes by its file's name. */
  title: string;
  /** Where it opens when nothing says otherwise. A tab is a kind whose area is `main`. */
  area: Area;
  /** One per layout: its panel id is its kind, and opening it again focuses it. */
  single: boolean;
}

/** The kinds a stored layout may still name, which are pages of their own now, or gone. */
type GoneKind =
  | "settings"
  | "doctor"
  | "thread"
  | "overview"
  | "workspaces"
  | "threads"
  | "agent"
  | "inbox";

export const panelKinds = {
  file: { title: "File", area: "main", single: false },
  diff: { title: "Diff", area: "main", single: false },
  image: { title: "Image", area: "main", single: false },
  markdown: { title: "Markdown", area: "main", single: false },
  compare: { title: "Compare with base", area: "main", single: true },
  draft: { title: "Draft", area: "main", single: false },
  files: { title: "Files", area: "left", single: true },
  changes: { title: "Changes", area: "left", single: true },
} satisfies Record<Exclude<PanelKind, GoneKind>, PanelKindFacts>;

/** A kind of panel Code shows. */
export type CodeKind = keyof typeof panelKinds;
/** What a panel of Code shows. */
export type CodeParams = PanelParams & { kind: CodeKind };

const isCodeKind = (kind: unknown): kind is CodeKind =>
  typeof kind === "string" && Object.hasOwn(panelKinds, kind);

/** Every name a stored layout may give a panel, those Code has no more too. */
export const storedKinds: readonly PanelKind[] = panelKind.options;

/** A panel's title: its file's name for a tab with a path, else what the kind is called. */
export function panelTitle(params: CodeParams): string {
  if (!params.path) return panelKinds[params.kind].title;
  const name = params.path.slice(params.path.lastIndexOf("/") + 1);
  if (params.kind === "diff") return `${name} · Diff`;
  if (params.kind === "draft") return `${name} · Draft vs disk`;
  return name;
}

/** A tab, as opposed to a dockable panel: it opens in an editor group and the URL names it. */
export function isTab(kind: CodeKind): boolean {
  return panelKinds[kind].area === "main";
}

/**
 * A panel's id in the layout, which is also how the URL names an active tab:
 * the kind for a single panel (`compare`), else `<kind>:<path>`
 * (`file:src/app.ts`).
 */
export function panelId(params: CodeParams): string {
  return panelKinds[params.kind].single ? params.kind : `${params.kind}:${params.path ?? ""}`;
}

/** The params a tab id names, or undefined when it names no tab. */
export function tabParams(tabId: string): CodeParams | undefined {
  const colon = tabId.indexOf(":");
  const kind = colon === -1 ? tabId : tabId.slice(0, colon);
  if (!isCodeKind(kind) || !isTab(kind)) return undefined;
  if (panelKinds[kind].single) return colon === -1 ? { kind } : undefined;
  const path = colon === -1 ? "" : tabId.slice(colon + 1);
  return path ? { kind, path } : undefined;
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

/** Whether a tab shows its file itself (not its diff): the Files panel reveals it. */
export function showsFile(kind: CodeKind): kind is FileKind {
  return kind === "file" || kind === "image" || kind === "markdown";
}

/** Whether a tab edits its file into a draft: a file tab, or a markdown tab's source. */
export function editsFile(kind: CodeKind): boolean {
  return kind === "file" || kind === "markdown";
}
