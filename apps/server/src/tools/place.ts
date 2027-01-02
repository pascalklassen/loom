// Where a Page is, in words for an agent: its Project, its Workspace if it is in
// one, and the Pages it is in, as far as the Session sees them.

import {
  pageHolder,
  pagesAbove,
  workspaceStateFacts,
  type Page,
  type Project,
  type Workspace,
} from "@loom/contract";
import { titleIn } from "./content.ts";

/** What there is for Pages to be in, as of one call. */
export class Places {
  readonly #projects: ReadonlyMap<string, Project>;
  readonly #workspaces: ReadonlyMap<string, Workspace>;

  constructor(projects: readonly Project[], workspaces: readonly Workspace[]) {
    this.#projects = new Map(projects.map((project) => [project.id, project]));
    this.#workspaces = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
  }

  /** "Loom › the Workspace “Faster start” (closed)". */
  holder({ projectId, workspaceId }: Page): string {
    const project = this.#projects.get(projectId)?.name ?? "";
    const workspace = this.#workspaces.get(workspaceId ?? "");
    if (!workspace) return project;
    const closed = this.isClosed({ workspaceId }) ? " (closed)" : "";
    return `${project} › the Workspace “${workspace.title}”${closed}`;
  }

  /** Whether a Page is in a Workspace that is closed. */
  isClosed({ workspaceId }: Pick<Page, "workspaceId">): boolean {
    const workspace = this.#workspaces.get(workspaceId ?? "");
    return workspace !== undefined && workspaceStateFacts[workspace.state].ended;
  }

  /** The way down to a Page, without the Page itself. `seen` are the Pages the Session sees. */
  of(page: Page, seen: readonly Page[]): string {
    return [this.holder(page), ...pagesAbove(seen, page).map(titleIn)].join(" › ");
  }

  /**
   * Pages by the Project or the Workspace they are in, one Project after the other: its
   * own first, then its Workspaces', the closed ones last.
   */
  byHolder(pages: readonly Page[]): Page[][] {
    const projects = [...this.#projects.keys()];
    const project = ({ projectId }: Page) => projects.indexOf(projectId);
    const rank = ({ workspaceId }: Page) => {
      const workspace = this.#workspaces.get(workspaceId ?? "");
      return workspace ? 1 + Number(workspaceStateFacts[workspace.state].ended) : 0;
    };
    const held = Map.groupBy(pages, (page) => pageHolder({ ...page, parentId: null }));
    return [...held.values()].toSorted(
      ([a], [b]) => project(a!) - project(b!) || rank(a!) - rank(b!),
    );
  }
}
