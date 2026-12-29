// An export in words.

import {
  counted,
  isTemplate,
  pagesOfExport,
  pagesUnder,
  pageTitle,
  type ExportOf,
  type ExportStatus,
} from "@loom/contract";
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
export const pagesIn = (of: ExportOf, { pages }: Known): number => pagesOfExport(of, pages).length;

/** Whether there are Templates in a Page that stay out of its export. */
export function leavesTemplates(of: ExportOf & { kind: "page" }, { pages }: Known): boolean {
  const goes = new Set(pagesOfExport(of, pages).map(({ id }) => id));
  return pagesUnder(pages, of.id).some((page) => isTemplate(page) && !goes.has(page.id));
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

const listed = new Intl.ListFormat("en-GB");
/** So many Pages are named in a list. */
const namedAtMost = 3;

/** "The text of “Beds” and “Paths” is missing: this Loom can't read it." */
export function whatIsUnread(titles: readonly string[]): string {
  const named = titles.slice(0, titles.length > namedAtMost + 1 ? namedAtMost : undefined);
  const others = titles.length - named.length;
  const names = named.map((title) => `“${title}”`);
  if (others > 0) names.push(`${others} more Pages`);
  return `The text of ${listed.format(names)} is missing: this Loom can't read it.`;
}

export const zipName = ({ name }: ExportStatus): string => `${name}.zip`;
