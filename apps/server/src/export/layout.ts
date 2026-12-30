// Where each Page of an export goes: folders like the tree. A Page is a file, and what
// is in it lies in a folder by the same name; a Workspace with Pages is a folder in its
// Project's. All is said before anything is written, so that a link can name a file
// that comes later.

import {
  directlyIn,
  pageHolder,
  pagesByHolder,
  pagesOfExport,
  type ExportOf,
  type Page,
  type Project,
} from "@loom/contract";
import { titleInWords } from "../pages/title-in-words.ts";
import { longestFolder, nameFrom, Names } from "./file-names.ts";

/** The folder at the top that the pictures and files of all Pages go into. */
export const filesFolder = "files";

/** Paths are from the export's own folder on, with `/` between their parts. */
export interface PlacedPage {
  page: Page;
  /** Its Markdown file. */
  file: string;
  /** A Database's rows for a spreadsheet; null for any other Page. */
  table: string | null;
  /** What is in it, where its folder doesn't lie beside it by its name. */
  elsewhere: readonly Page[];
}

export interface Layout {
  /** What the export is called, as a name for a folder. */
  name: string;
  /** In the tree's order. */
  pages: ReadonlyMap<string, PlacedPage>;
}

export interface Tree {
  pages: readonly Page[];
  projects: readonly Project[];
  workspaceTitle: (id: string) => string;
}

/** A folder of the export, "" for its own. */
interface Folder {
  path: string;
  names: Names;
}

const at = ({ path }: Folder, name: string): string => (path === "" ? name : `${path}/${name}`);

/** Null when what is to be written out isn't there, or holds no Page. */
export function layoutOf(of: ExportOf, tree: Tree): Layout | null {
  const pages = pagesOfExport(of, tree.pages);
  const held = pagesByHolder(pages);
  const placed = new Map<string, PlacedPage>();
  const top: Folder = { path: "", names: new Names([filesFolder]) };
  const folderIn = (folder: Folder, name: string): Folder => ({
    path: at(folder, name),
    names: new Names(),
  });

  /** A Page and all in it; `inside` is where that goes, when it isn't a folder of the Page's own. */
  const place = (page: Page, folder: Folder, inside?: Folder): void => {
    const name = folder.names.take(nameFrom(titleInWords(page)), ["", ".md", ".csv"]);
    const within = held.get(page.id) ?? [];
    let into = inside ?? folderIn(folder, name);
    const tooDeep = within.length > 0 && into.path.length > longestFolder;
    if (tooDeep) into = folderIn(top, top.names.take(nameFrom(titleInWords(page)), [""]));
    placed.set(page.id, {
      page,
      file: `${at(folder, name)}.md`,
      table: page.database ? `${at(folder, name)}.csv` : null,
      elsewhere: tooDeep && !page.database ? within : [],
    });
    for (const each of within) place(each, into);
  };
  const placeProject = (project: Project, folder: Folder): void => {
    for (const page of held.get(pageHolder(directlyIn(project.id))) ?? []) place(page, folder);
    const workspaces = new Set(
      pages.flatMap(({ projectId, workspaceId }) =>
        projectId === project.id && workspaceId !== null ? [workspaceId] : [],
      ),
    );
    for (const id of workspaces) {
      const name = folder.names.take(nameFrom(tree.workspaceTitle(id)), [""]);
      const within = folderIn(folder, name);
      for (const page of held.get(id) ?? []) place(page, within);
    }
  };

  const done = (name: string): Layout | null =>
    placed.size === 0 ? null : { name: nameFrom(name), pages: placed };
  switch (of.kind) {
    case "page": {
      const page = pages.find(({ id }) => id === of.id);
      if (!page) return null;
      // The export's folder has its name already.
      place(page, top, top);
      return done(titleInWords(page));
    }
    case "project": {
      const project = tree.projects.find(({ id }) => id === of.id);
      if (!project) return null;
      placeProject(project, top);
      return done(project.name);
    }
    case "everything":
      for (const project of tree.projects) {
        if (!pages.some(({ projectId }) => projectId === project.id)) continue;
        placeProject(project, folderIn(top, top.names.take(nameFrom(project.name), [""])));
      }
      return done("Loom");
  }
}

/** The way from one file of the export to another, as an address in Markdown. */
export function addressFrom(file: string, to: string): string {
  const from = file.split("/").slice(0, -1);
  const parts = to.split("/");
  let same = 0;
  while (same < from.length && same < parts.length - 1 && from[same] === parts[same]) same += 1;
  return [...from.slice(same).map(() => ".."), ...parts.slice(same)].map(encoded).join("/");
}

/** Letters of other scripts stay readable, and every reader of Markdown takes them. */
const encoded = (part: string): string =>
  part.replaceAll(
    // oxlint-disable-next-line no-control-regex
    /[\u0000-\u007f]|\s/gu,
    (sign) => (/[\w.~-]/.test(sign) ? sign : encodeURIComponent(sign).replace(/^[!'()*]$/, hex)),
  );
const hex = (sign: string): string => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`;
