// What the workbench knows about each panel kind, without its component. A kind
// is declared in the contract (`panelKind`); this table says where it opens and
// whether there is one of it, and `panels.tsx` gives it a component. A new kind
// fails to typecheck here until it is placed.

import {
  isMarkdownPath,
  panelKind,
  shownImageTypeOf,
  type PanelKind,
  type PanelParams,
} from "@loom/contract";

/** The four areas of the default layout. Tabs open in `main`. */
export type Area = "left" | "main" | "bottom" | "right";
export const areas: readonly Area[] = ["left", "main", "bottom", "right"];

export interface PanelKindFacts {
  /** Where it opens when nothing says otherwise. A tab is a kind whose area is `main`. */
  area: Area;
  /** One per layout: its panel id is its kind, and opening it again focuses it. */
  single: boolean;
}

export const panelKinds: Record<PanelKind, PanelKindFacts> = {
  file: { area: "main", single: false },
  diff: { area: "main", single: false },
  image: { area: "main", single: false },
  markdown: { area: "main", single: false },
  settings: { area: "main", single: true },
  doctor: { area: "main", single: true },
  compare: { area: "main", single: true },
  draft: { area: "main", single: false },
  thread: { area: "main", single: false },
  overview: { area: "main", single: true },
  workspaces: { area: "left", single: true },
  files: { area: "left", single: true },
  changes: { area: "left", single: true },
  threads: { area: "left", single: true },
  agent: { area: "right", single: true },
  inbox: { area: "right", single: true },
};

const kindTitles: Record<PanelKind, string> = {
  file: "File",
  diff: "Diff",
  image: "Image",
  markdown: "Markdown",
  settings: "Settings",
  doctor: "Doctor",
  compare: "Compare with base",
  draft: "Draft",
  thread: "Thread",
  overview: "Overview",
  workspaces: "Workspaces",
  files: "Files",
  changes: "Changes",
  threads: "Threads",
  agent: "Agent",
  inbox: "Needs you",
};

/** A panel's title: its file's name for a tab with a path, else what the kind is called. */
export function panelTitle(params: PanelParams): string {
  if (!params.path) return kindTitles[params.kind];
  // A thread's tab takes its Session's title once it has loaded (`ThreadTab`).
  if (params.kind === "thread") return params.path === newThread ? "New thread" : "Thread";
  const name = params.path.slice(params.path.lastIndexOf("/") + 1);
  if (params.kind === "diff") return `${name} · Diff`;
  if (params.kind === "draft") return `${name} · Draft vs disk`;
  return name;
}

/** A thread tab's path before its Session exists: the composer that starts one. */
export const newThread = "new";

/** A tab, as opposed to a dockable panel: it opens in an editor group and the URL names it. */
export function isTab(kind: PanelKind): boolean {
  return panelKinds[kind].area === "main";
}

/**
 * A panel's id in the layout, which is also how the URL names an active tab:
 * the kind for a single panel (`settings`), else `<kind>:<path>`
 * (`file:src/app.ts`).
 */
export function panelId(params: PanelParams): string {
  return panelKinds[params.kind].single ? params.kind : `${params.kind}:${params.path ?? ""}`;
}

/** The params a tab id names, or undefined when it names no tab. */
export function tabParams(tabId: string): PanelParams | undefined {
  const colon = tabId.indexOf(":");
  const kind = panelKind.safeParse(colon === -1 ? tabId : tabId.slice(0, colon));
  if (!kind.success || !isTab(kind.data)) return undefined;
  if (panelKinds[kind.data].single) return colon === -1 ? { kind: kind.data } : undefined;
  const path = colon === -1 ? "" : tabId.slice(colon + 1);
  return path ? { kind: kind.data, path } : undefined;
}

/** Whether `params` came from Loom: dockview hands them back untyped. */
export function panelParamsOf(params: unknown): PanelParams | undefined {
  const kind = panelKind.safeParse((params as { kind?: unknown } | undefined)?.kind);
  return kind.success ? (params as PanelParams) : undefined;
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
export function showsFile(kind: PanelKind): kind is FileKind {
  return kind === "file" || kind === "image" || kind === "markdown";
}

/** Whether a tab edits its file into a draft: a file tab, or a markdown tab's source. */
export function editsFile(kind: PanelKind): boolean {
  return kind === "file" || kind === "markdown";
}
