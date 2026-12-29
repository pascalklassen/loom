// What the server answers in the stories to what makes a Page, by itself or from a
// Template, and what makes a Template of one.

import {
  databaseOf,
  directlyIn,
  insideOf,
  pagesIn,
  positionOnTop,
  type Page,
  type PagePlace,
  type RowValues,
} from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { change, databaseQuery, withRow } from "../src/databases/database-query.ts";
import { seedNewDatabase } from "../src/databases/database-samples.ts";
import {
  samplePage,
  SamplePageServer,
  SamplePageServers,
  textAt,
} from "../src/pages/page-samples.ts";
import { pagesQuery } from "../src/pages/pages-query.ts";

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
    title = "",
    database = false,
    template,
    from,
    // The window shows them by itself.
    values: _values,
    ...place
  } = input as PagePlace & {
    title?: string;
    database?: true;
    template?: true;
    from?: string | null;
    values?: unknown;
  };
  const position = positionOnTop(pagesIn(pagesOf(client), place));
  const id = crypto.randomUUID();
  const source = from ? pageOf(client, from) : undefined;
  const page = samplePage(id, title, 0, {
    ...place,
    position,
    database,
    icon: source?.icon ?? null,
    ...(template ? { template: id } : {}),
  });
  if (database) seedNewDatabase(client, id);
  if (source) withTextOf(client, page, source);
  return page;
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
