// What the tools of one Session's agent work with, and what those that change
// Pages share: who makes the change, and that a call is done whole or not at all.

import {
  deletedName,
  linkAddressOf,
  type Day,
  pageAddressOf,
  pageTitle,
  rowsAndTemplatesIn,
  type Page,
  type ToolPage,
  type ToolPageChange,
} from "@loom/contract";
import { linksIn } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { ToolRefusal, type ToolAnswer } from "../agents/agent-tool.ts";
import type { AttachmentTexts } from "../attachments/attachment-texts.ts";
import type { Attachments } from "../attachments/attachments.ts";
import type { Pictures } from "../blocks/pictures.ts";
import type { Databases } from "../databases/databases.ts";
import type { Imports } from "../databases/imports.ts";
import { PageError } from "../pages/page-error.ts";
import type { ChangedBy, GivingPages, Pages, TogetherPages } from "../pages/pages.ts";
import type { Photos } from "../photos/photos.ts";
import type { Reminders } from "../reminders/reminders.ts";
import type { Search } from "../search/search.ts";
import type { Trash } from "../trash/trash.ts";
import { asContent, linkToPage } from "./content.ts";
import type { Known } from "./known-pages.ts";
import type { DatabaseAt } from "./known-setup.ts";
import type { Places } from "./place.ts";
import { rowOf } from "./row-values.ts";
import type { MessageFiles, SessionFiles } from "./session-files.ts";
import type { Sight } from "./sight.ts";

export interface SessionTools {
  sight: Sight;
  /** Where Pages are, in words, as of now. */
  places: () => Places;
  known: Known;
  /** The agent was given one part of a Page's text, as it is now, of so many. */
  hasRead: (pageId: string, part: number, parts: number) => void;
  pages: Pages;
  databases: Databases;
  imports: Pick<Imports, "picks" | "rowsInto" | "remember">;
  search: Search;
  trash: Trash;
  texts: AttachmentTexts;
  attachments: Pick<Attachments, "open" | "states">;
  /** Where files come from that the agent puts into a Page. */
  files: SessionFiles;
  /** What came with the person's messages. */
  message: MessageFiles;
  /** Photos from Pexels, in a chat that has the web. */
  photos: Pick<Photos, "search" | "small" | "take"> | undefined;
  /** What Loom will remind the person of, and how many Devices of theirs it reaches. */
  reminders: Pick<Reminders, "coming"> & { devices: () => number };
  /** Takes pictures of a Page, where there is a window for it. */
  pictures?: Pictures | undefined;
  /** The day it is where Loom runs. */
  today: () => Day;
  /** The Session's agent, in the turn it is in. */
  by: () => ChangedBy;
  /** Its turn's Undo is about this Database, and the rows that came into it. */
  importedInto: (databaseId: string) => void;
  /** Its turn shows this Page at another width than it had, which the turn's Undo takes back. */
  widened: (was: Pick<Page, "id" | "wide">) => void;
  /** The agent wrote on these Pages. */
  wroteOn: (pageIds: readonly string[]) => void;
}

/** What a call did to one Page, which goes by its new title from then on. */
export interface Done {
  page: Page;
  change: ToolPageChange;
  /** What else the agent is told of it, after its address. */
  about?: string;
}

/** Does all of a call or nothing; whatever it throws takes the whole call back. */
export function inOneGo<T>(
  { pages, known, by }: SessionTools,
  work: (pages: TogetherPages) => T,
): T {
  return known.inOneGo(() => pages.together(by(), work));
}

/** The same where it gives rows values. Says which others moved along with them. */
export function givenInOneGo<T>(
  { pages, known, by }: SessionTools,
  work: (pages: GivingPages) => T,
): { did: T; along: readonly string[] } {
  return known.inOneGo(() => pages.give(by(), work));
}

/** A Database as it stands, for what the agent knows of it before and after a call. */
export function databaseAt({ sight, databases }: SessionTools, database: Page): DatabaseAt {
  const held = databases.valuesOfRows(database.id);
  const rows = rowsAndTemplatesIn(sight.pages(), database);
  return {
    setup: databases.setup(database.id)!,
    rows: new Map(rows.map(({ id }) => [id, held.get(id) ?? {}])),
  };
}

/** That rows which wait for what was changed moved on by themselves; "" where none did. */
export function alongTold({ sight }: SessionTools, along: readonly string[]): string {
  if (along.length === 0) return "";
  const seen = sight.pages().filter(({ id }) => along.includes(id));
  const which = seen.map((page) => linkToPage(page)).join(", ");
  const rows = along.length === 1 ? "1 row that waits" : `${along.length} rows that wait`;
  return ` Loom moved ${rows} for these to later days, so that none begins too early${which && `: ${asContent(which)}`}`;
}

/** Does a call's part about one Page. A refusal says which it was, and that nothing was done. */
export function part<T>(about: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw nothingChanged(about, error);
  }
}

/** What a call's part about one Page says when it is refused, and with it all of the call. */
export const nothingChanged = (about: string, error: unknown): unknown =>
  error instanceof ToolRefusal || error instanceof PageError
    ? new ToolRefusal(`Nothing was changed, in no Page. ${about}: ${error.message}`)
    : error;

/**
 * Refuses a text with a link to what the Session doesn't see, or the link would tell it
 * the name of that. One the Page had before the change stays.
 */
export function refuseUnseenLinks(sight: Sight, text: Node, before?: Node): void {
  const had = new Set(before ? linksIn(before).map(linkAddressOf) : []);
  for (const to of linksIn(text)) if (!had.has(linkAddressOf(to))) sight.mayLink(to);
}

/**
 * The answer to a call that changed Pages: each by its title and its address.
 * `seen` are those the Session sees, with the Databases that rows are in.
 */
export function answered(did: string, done: readonly Done[], seen: readonly Page[]): ToolAnswer {
  const lines = done.map(({ page, about = "" }) => `- ${linkToPage(page)}${about}`);
  return {
    text: `${did}\n${asContent(lines.join("\n"))}`,
    pages: done.map(({ page, change }): ToolPage => ({
      id: page.id,
      title: pageTitle(page),
      ...rowOf(seen, page),
      change,
    })),
  };
}

/** What a Page is called, for the chat. */
export const titlesFor =
  ({ pages }: Pick<SessionTools, "pages">): ((pageId: string) => string) =>
  (id) => {
    const page = pages.find(id);
    return page ? pageTitle(page) : deletedName.page;
  };

export const named = ({ id }: Pick<Page, "id">): string => pageAddressOf(id);
/** A title is one line. */
export const asTitle = (text: string): string => text.replaceAll(/\s+/g, " ").trim();
