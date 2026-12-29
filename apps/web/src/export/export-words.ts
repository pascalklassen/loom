// An export in words.

import { counted, pagesUnder, pageTitle, type ExportOf, type ExportStatus } from "@loom/contract";
import { sizeInWords } from "@loom/pages";
import type { Known } from "../shell/trail.ts";

/** "“Garden”", "Garden" for a Project, "everything". `called` is for what Loom doesn't have any more. */
export function whatItIs(of: ExportOf, { pages, projects }: Known, called = "it"): string {
  if (of.kind === "everything") return "everything";
  if (of.kind === "project") return projects.find(({ id }) => id === of.id)?.name ?? called;
  const page = pages.find(({ id }) => id === of.id);
  return `“${page ? pageTitle(page) : called}”`;
}

/** How many Pages would be in it now. */
export function pagesIn(of: ExportOf, { pages }: Known): number {
  if (of.kind === "everything") return pages.length;
  if (of.kind === "project") return pages.filter(({ projectId }) => projectId === of.id).length;
  return 1 + pagesUnder(pages, of.id).length;
}

/** "12 of 340 Pages, 480 MB" */
export const howFar = ({ pages: { done, all }, size }: ExportStatus): string =>
  `${done} of ${counted(all, "Page")}, ${sizeInWords(size)}`;

/** "340 Pages, 1.2 GB" */
export const howMuch = ({ pages: { all }, size }: ExportStatus): string =>
  `${counted(all, "Page")}, ${sizeInWords(size)}`;

/** "3 pictures and files are missing from Loom." */
export const whatIsMissing = (missing: number): string =>
  `${missing === 1 ? "A picture or file is" : `${missing} pictures and files are`} missing from Loom.`;

export const zipName = ({ name }: ExportStatus): string => `${name}.zip`;
