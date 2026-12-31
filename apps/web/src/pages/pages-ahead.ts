// Fetches a Page before it opens, so that it is drawn whole at once: its text, and the
// Databases it shows with those their Formulas read. Else it would come in one part after
// the other, each asked for by the one before. The router does so as the pointer rests on a
// link to a Page, and again as the Page opens, which waits for it (`opensWith`).
//
// What is fetched of the text is the stream its copy goes on with (page-server.ts), so
// nothing that changes in between is missed. One that no copy takes is let go of.

import { databaseOf, type LiveEvent, type PageChange, type PageSnapshot } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import {
  databaseQuery,
  databasesQuery,
  followedBy,
  timeZoneQuery,
  todayQuery,
} from "../databases/database-query.ts";
import { streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";
import { pagesQuery } from "./pages-query.ts";
import { copies } from "./unsent-store.ts";

type PageEvent = LiveEvent<PageSnapshot, PageChange>;

/** A Page takes this long to open at most before it shows, whether all of it is there or not. */
const longestWaitMs = 300;
/** So long a text that was fetched waits for its Page to open. */
const keptMs = 15_000;

interface Ahead {
  events: AsyncIterator<PageEvent>;
  first: Promise<IteratorResult<PageEvent>>;
  isHere: boolean;
  leave: () => void;
  timer: ReturnType<typeof setTimeout> | undefined;
}
const textsAhead = new Map<string, Ahead>();

/** The text of a Page as its first event says, from a stream that waits for a copy to take it. */
async function textAhead(pageId: string): Promise<PageSnapshot | null> {
  let ahead = textsAhead.get(pageId);
  if (!ahead) {
    const leaving = new AbortController();
    const events = streamOf(client.page.subscribe({ pageId }, { signal: leaving.signal }));
    const made: Ahead = {
      events,
      first: events.next(),
      leave: () => {
        if (textsAhead.get(pageId) === made) textsAhead.delete(pageId);
        leaving.abort();
      },
      isHere: false,
      timer: undefined,
    };
    // One that failed is asked for again as the Page opens.
    made.first.then(() => (made.isHere = true), made.leave);
    textsAhead.set(pageId, made);
    ahead = made;
  }
  clearTimeout(ahead.timer);
  ahead.timer = setTimeout(ahead.leave, keptMs);
  const { value, done } = await ahead.first;
  return !done && value.type === "snapshot" ? value.data : null;
}

/** Whether the text of a Page is there already, for the copy that is opened next. */
export const isAhead = (pageId: string): boolean => textsAhead.get(pageId)?.isHere === true;

/** The stream that was opened ahead for a Page, for the one copy that asks first. */
export function takeAhead(pageId: string, signal: AbortSignal): AsyncIterable<PageEvent> | null {
  const ahead = textsAhead.get(pageId);
  if (!ahead) return null;
  textsAhead.delete(pageId);
  clearTimeout(ahead.timer);
  signal.addEventListener("abort", ahead.leave, { once: true });
  return (async function* () {
    const first = await ahead.first;
    if (first.done) return;
    yield first.value;
    yield* { [Symbol.asyncIterator]: () => ahead.events };
  })();
}

/** What a Page needs to be drawn whole. Over once all of it is there. */
async function fetchAhead(queryClient: QueryClient, pageId: string): Promise<void> {
  const fetchDatabase = (id: string) => queryClient.ensureQueryData(databaseQuery(id));
  // One that is open already has its text.
  const isOpen = [...copies.values()].includes(pageId);
  const [pages, text, listed] = await Promise.all([
    queryClient.ensureQueryData(pagesQuery),
    isOpen ? null : textAhead(pageId),
    queryClient.ensureQueryData(databasesQuery),
    queryClient.ensureQueryData(todayQuery),
    queryClient.ensureQueryData(timeZoneQuery),
  ]);
  const page = pages.find(({ id }) => id === pageId);
  if (!page) return;
  const home = databaseOf(pages, page);
  const shown = new Set([
    ...(page.database ? [page.id] : []),
    ...(home ? [home.id] : []),
    ...(text ? databasesIn(text.doc as Block) : []),
  ]);
  // One in the Trash shows no rows.
  const there = listed.filter(({ id }) => shown.has(id)).map(({ id }) => id);
  await Promise.all(
    [...new Set(there.flatMap((id) => [id, ...followedBy(id, listed, pages)]))].map(fetchDatabase),
  );
}

/** Waits until a Page can be drawn whole, but never for long. */
export function opensWith(queryClient: QueryClient, pageId: string): Promise<void> {
  return Promise.race([
    // What couldn't be fetched the Page asks for itself, and says so.
    fetchAhead(queryClient, pageId).catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, longestWaitMs)),
  ]);
}

/** What the blocks of a text look like to whoever only wants to know which Databases they show. */
interface Block {
  attrs?: { database?: unknown };
  content?: Block[];
}

/** The Databases that the blocks of a text are about. */
function databasesIn({ attrs, content = [] }: Block): string[] {
  const own = typeof attrs?.database === "string" ? [attrs.database] : [];
  return [...own, ...content.flatMap(databasesIn)];
}
