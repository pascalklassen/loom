// An export in words.

import {
  isTemplate,
  loomFileEnding,
  pagesOfExport,
  pagesOfLoomFile,
  pagesUnder,
  pageTitle,
  type ExportAs,
  type ExportOf,
  type ExportStatus,
} from "@loom/contract";
import { listed, t } from "@loom/language";
import { sizeInWords } from "@loom/pages";
import type { Known } from "../shell/trail.ts";

/**
 * "“Garden”", "Garden" for a Project, null for everything. `called` is for what Loom doesn't
 * have anymore.
 */
export function whatItIs(
  of: ExportOf,
  { pages, projects }: Known,
  called: string = t("export.it"),
): string | null {
  if (of.kind === "everything") return null;
  if (of.kind === "project") return projects.find(({ id }) => id === of.id)?.name ?? called;
  const page = pages.find(({ id }) => id === of.id);
  return t("common.quoted", { title: page ? pageTitle(page) : called });
}

/** "Exporting “Garden”", "Exporting everything" */
export const about = (
  text: "ask" | "running" | "done" | "failed" | "stopped",
  what: string | null,
): string => (what === null ? t(`export.${text}All`) : t(`export.${text}`, { what }));

/** How many Pages would be in it now. */
export const pagesIn = (of: ExportOf, as: ExportAs, { pages }: Known): number =>
  (as === "loom" ? pagesOfLoomFile : pagesOfExport)(of, pages).length;

/** Whether there are Templates in a Page that stay out of its export. */
export function leavesTemplates(of: ExportOf & { kind: "page" }, { pages }: Known): boolean {
  const goes = new Set(pagesOfExport(of, pages).map(({ id }) => id));
  return pagesUnder(pages, of.id).some((page) => isTemplate(page) && !goes.has(page.id));
}

/** "12 of 340 Pages, 480 MB" */
export const howFar = ({ pages: { done, all }, size }: ExportStatus): string =>
  t("export.howFar", { done, count: all, size: sizeInWords(size) });

/** "340 Pages, 1.2 GB" */
export const howMuch = ({ pages: { all }, size }: ExportStatus): string =>
  t("export.howMuch", { count: all, size: sizeInWords(size) });

/** So many Pages are named in a list. */
const namedAtMost = 3;

/** "The text of “Beds” and “Paths” is missing: this Loom can't read it." */
export function whatIsUnread(titles: readonly string[]): string {
  const named = titles.slice(0, titles.length > namedAtMost + 1 ? namedAtMost : undefined);
  const others = titles.length - named.length;
  const names: string[] = named.map((title) => t("common.quoted", { title }));
  if (others > 0) names.push(t("export.morePages", { count: others }));
  return t("export.unread", { names: listed(names) });
}

/** What a browser saves it as. */
export const fileName = ({ as, name }: ExportStatus): string =>
  `${name}${as === "loom" ? loomFileEnding : ".zip"}`;
