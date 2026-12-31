// What the server answers in the stories to what makes a Page, by itself or from a
// Template, and what makes a Template of one.

import {
  between,
  databaseOf,
  directlyIn,
  insideOf,
  pagesIn,
  positionOnTop,
  type DailyNotes,
  type LoomTemplate,
  type Page,
  type PagePlace,
  type PageSendBlocks,
  type PartPlace,
  type Repeat,
  type RowValues,
} from "@loom/contract";
import {
  csvImportOf,
  fromLooms,
  loomTemplates,
  newSetup,
  planForTable,
  withRepeat,
} from "@loom/databases";
import { rowsInTable } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { Transform } from "@tiptap/pm/transform";
import { dailyNotesQuery } from "../src/daily-notes/daily-notes-query.ts";
import { change, databaseQuery, withRow } from "../src/databases/database-query.ts";
import { seedDatabase, seedNewDatabase, storyDay } from "../src/databases/database-samples.ts";
import { glanceQuery } from "../src/pages/glance-query.ts";
import { openingQuery } from "../src/pages/opening-query.ts";
import {
  samplePage,
  SamplePageServer,
  SamplePageServers,
  textAt,
} from "../src/pages/page-samples.ts";
import { pagesQuery } from "../src/pages/pages-query.ts";
import { orpc } from "../src/rpc/client.ts";

const pagesOf = (client: QueryClient): Page[] => client.getQueryData(pagesQuery.queryKey) ?? [];
const pageOf = (client: QueryClient, id: string) => pagesOf(client).find((each) => each.id === id)!;
const heldBy = (client: QueryClient, { id, parentId }: Page): RowValues =>
  client.getQueryData(databaseQuery(parentId ?? "").queryKey)?.rows.find(({ page }) => page === id)
    ?.values ?? {};

/** Gives a Page the text of another. */
const withTextOf = (client: QueryClient, page: Page, from: Page) =>
  SamplePageServers.in(client).put(
    page.id,
    new SamplePageServer(page.title, textAt(SamplePageServers.in(client).of(from.id))),
  );

export function createPage(client: QueryClient, input: unknown): Page {
  const {
    database = false,
    title = typeof database === "string" ? loomTemplates[database].name() : "",
    template,
    from,
    under,
    // The window shows them by itself.
    values: _values,
    draft: _draft,
    ...place
  } = input as PagePlace & {
    title?: string;
    database?: true | LoomTemplate;
    template?: true;
    from?: string | null;
    under?: string;
    values?: unknown;
    draft?: true;
  };
  const there = pagesIn(pagesOf(client), place);
  const at = there.findIndex((each) => each.id === under);
  const position =
    at === -1 ? positionOnTop(there) : between(there[at]!.position, there[at + 1]?.position)!;
  const id = crypto.randomUUID();
  const source = from ? pageOf(client, from) : undefined;
  const page = samplePage(id, title, 0, {
    ...place,
    position,
    database: database !== false,
    icon: source?.icon ?? (typeof database === "string" ? loomTemplates[database].icon : null),
    ...(template ? { template: id } : {}),
  });
  if (database === true) seedNewDatabase(client, id);
  else if (database) {
    const { setup, dayProperty } = fromLooms(database, () => crypto.randomUUID());
    seedDatabase(client, id, setup);
    if (dayProperty !== undefined && !template) {
      client.setQueryData<DailyNotes>(dailyNotesQuery.queryKey, (now) =>
        now?.databaseId === null ? { databaseId: id, todaysId: null } : now,
      );
    }
  }
  if (source) withTextOf(client, page, source);
  client.setQueryData(orpc.database.madeBy.queryKey({ input: { pageId: id } }), null);
  client.setQueryData(glanceQuery(page).queryKey, null);
  client.setQueryData(openingQuery(page).queryKey, null);
  return page;
}

/** Lets go of a new row that says no more than its Template does. */
export function discard(client: QueryClient, input: unknown): { discarded: boolean } {
  const { pageId } = input as { pageId: string };
  const page = pagesOf(client).find(({ id }) => id === pageId);
  const { title, doc } = SamplePageServers.in(client).of(pageId);
  if (!page || title !== "" || doc.textContent !== "") return { discarded: false };
  client.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
    pages?.filter(({ id }) => id !== pageId),
  );
  return { discarded: true };
}

/** A copy without the row's Status and its dates. */
export function saveAsTemplate(client: QueryClient, input: unknown): Page {
  const page = pageOf(client, (input as { pageId: string }).pageId);
  const home = databaseOf(pagesOf(client), page);
  const place = home ? insideOf(home) : directlyIn(page.projectId);
  const id = crypto.randomUUID();
  const position = positionOnTop(pagesIn(pagesOf(client), place));
  const { title, icon } = page;
  const template = samplePage(id, title, 0, { ...place, icon, position, template: id });
  withTextOf(client, template, page);
  if (home) {
    const { properties } = client.getQueryData(databaseQuery(home.id).queryKey)!.setup;
    const kept = Object.entries(heldBy(client, page)).filter(([of]) => {
      const type = properties.find((each) => each.id === of)?.type;
      return type !== "status" && type !== "date";
    });
    change(client, home.id, (known) => withRow(known, id, Object.fromEntries(kept)));
  }
  return template;
}

/** A copy right after it, with its text and all its values. */
export function duplicate(client: QueryClient, input: unknown): Page {
  const page = pageOf(client, (input as { pageId: string }).pageId);
  const { projectId, workspaceId, parentId, icon, database } = page;
  const place = { projectId, workspaceId, parentId };
  const like = pagesIn(pagesOf(client), place);
  const next = like[like.findIndex(({ id }) => id === page.id) + 1];
  const id = crypto.randomUUID();
  const copy = samplePage(id, `${page.title} (2)`, 0, {
    ...place,
    icon,
    database,
    position: between(page.position, next?.position)!,
  });
  withTextOf(client, copy, page);
  if (parentId && client.getQueryData(databaseQuery(parentId).queryKey)) {
    change(client, parentId, (known) => withRow(known, id, heldBy(client, page)));
  }
  return copy;
}

/** The Template from a row, which repeats: what it makes comes by itself, and not here. */
export function repeatRow(client: QueryClient, input: unknown) {
  const { pageId, repeat } = input as { pageId: string; repeat: Repeat };
  const template = saveAsTemplate(client, { pageId });
  change(client, template.parentId!, (known) => ({
    ...known,
    setup: withRepeat(known.setup, template.id, repeat),
  }));
  return { template, changes: [32] };
}

export function startFrom(client: QueryClient, input: unknown): { changes: number[] } {
  const { pageId, template: from } = input as { pageId: string; template: string };
  const [page, template] = [pageOf(client, pageId), pageOf(client, from)];
  const servers = SamplePageServers.in(client);
  const server = servers.of(pageId);
  server.restoreElsewhere({ title: server.title, doc: textAt(servers.of(from)) });
  if (template.icon) server.onIcon(template.icon);
  if (page.parentId) {
    const values = { ...heldBy(client, template), ...heldBy(client, page) };
    change(client, page.parentId, (known) => withRow(known, pageId, values));
  }
  return { changes: [30] };
}

/** Blocks go to the end of another Page, or into a new one inside the one they were in. */
export async function sendBlocks(client: QueryClient, input: unknown) {
  const { pageId, version, steps, blocks, to } = input as PageSendBlocks;
  const servers = SamplePageServers.in(client);
  const write = { client: "elsewhere", nth: 0, version, restoredAt: null, steps };
  const { accepted } = await servers.of(pageId).write(write);
  if (!accepted) return { accepted, changes: [] };
  if ("pageId" in to) servers.of(to.pageId).addElsewhere(blocks);
  else {
    const { newPage: id, title } = to;
    const page = samplePage(id, title, 0, insideOf(pageOf(client, pageId)));
    client.setQueryData(pagesQuery.queryKey, [...pagesOf(client), page]);
    servers.put(id, new SamplePageServer(title, blocks));
  }
  return { accepted, changes: [31] };
}

/** A block gets an id for links to it, which its Page is listed with from then on. */
export async function namePart(client: QueryClient, input: unknown): Promise<{ part: string }> {
  const { pageId, place } = input as { pageId: string; place: PartPlace };
  // Not at once, like the server: Sonner would show "Copying…" after "Link copied".
  await new Promise((done) => setTimeout(done, 20));
  const part = crypto.randomUUID();
  client.setQueryData(
    pagesQuery.queryKey,
    pagesOf(client).map((page) =>
      page.id === pageId
        ? { ...page, parts: [...(page.parts ?? []), { id: part, words: place.words }] }
        : page,
    ),
  );
  return { part };
}

/** Where that block is: the server looks for what it says, unless it is gone. */
export function partAt(client: QueryClient, input: unknown): PartPlace | null {
  const { pageId, part: id } = input as { pageId: string; part: string };
  const part = pageOf(client, pageId).parts?.find((each) => each.id === id);
  return part && !part.gone ? { at: 0, words: part.words } : null;
}

/** A plain table becomes a Database called what the heading over it says, with a View in its place. */
export async function fromTable(client: QueryClient, input: unknown) {
  const { pageId, version, at } = input as { pageId: string; version: number; at: number };
  const server = SamplePageServers.in(client).of(pageId);
  // Loom makes all of it or nothing.
  if (!server.reachable) throw new TypeError("Failed to fetch");
  const table = server.doc.nodeAt(at)!;
  const over = server.doc.resolve(at).nodeBefore;
  const title = over?.type.name === "heading" ? over.textContent : server.title;
  const plan = planForTable(
    rowsInTable(table, () => ""),
    storyDay,
  );
  const { columns, rows } = csvImportOf(plan);
  const made = columns.flatMap((column) => ("new" in column ? column.new : []));
  const setup = newSetup(made, () => crypto.randomUUID(), { titleName: plan.titleName });
  const { id: _id, position: _position, ...view } = setup.views[0]!;
  const id = crypto.randomUUID();
  const block = table.type.schema.nodes["view"]!.create({ database: id, ...view });
  const { steps } = new Transform(server.doc).replaceWith(at, at + table.nodeSize, block);
  const page = samplePage(id, title, 0, { ...insideOf(pageOf(client, pageId)), database: true });
  const rowPages = rows.map((row, position) =>
    samplePage(crypto.randomUUID(), row.title, 0, { ...insideOf(page), position }),
  );
  client.setQueryData(pagesQuery.queryKey, [...pagesOf(client), page, ...rowPages]);
  seedDatabase(
    client,
    id,
    setup,
    rows.map(({ values }, index) => ({
      page: rowPages[index]!,
      values: Object.fromEntries(
        setup.properties.flatMap((property, nth) => {
          const value = values[nth] ?? null;
          return value === null ? [] : [[property.id, value]];
        }),
      ),
    })),
  );
  const { accepted } = await server.write({
    client: "elsewhere",
    nth: 0,
    version,
    restoredAt: null,
    steps: steps.map((step) => step.toJSON() as { stepType: string }),
  });
  return { accepted, changes: accepted ? [31] : [], title };
}
