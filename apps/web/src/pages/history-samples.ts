// A Page's history for the stories, by their day, 15 December 2026: what a server
// answers is put in the cache, and going back to a Version is answered here.

import {
  type OpenedVersion,
  type Page,
  type PageAuthor,
  type PageContent,
  type PageVersion,
  type Property,
  type RestoreAsks,
  type LeftAlone,
  type VersionReason,
} from "@loom/contract";
import { setupChangesInWords } from "@loom/databases";
import { pageFormat } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";
import { versionQuery, versionsQuery } from "./history-query.ts";
import type { SamplePageServer } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

export interface SampleVersion {
  at: Date;
  /** Default: the person. */
  by?: PageAuthor;
  reason?: VersionReason;
  content: PageContent;
  /** Of a row: the Properties its Database had then. */
  properties?: Property[];
}

/** What the server says to a restore, beside doing it. */
export interface SampleRestore {
  /** What it asks first. */
  asks?: RestoreAsks[];
  left?: LeftAlone[];
  /** Nothing of the Version could be brought back. */
  nothing?: boolean;
  /** What the Page holds afterwards, when that isn't all the Version had. */
  becomes?: PageContent;
  /** Does what follows from it. */
  after?: (content: PageContent) => void;
}

/** Puts the history of a Page in the cache, the oldest first, and lets the story go back in it. */
export function seedHistory(
  queryClient: QueryClient,
  page: Page,
  server: SamplePageServer,
  samples: readonly SampleVersion[],
  { asks = [], left = [], nothing = false, becomes, after }: SampleRestore = {},
): void {
  const didIn = (all: readonly SampleVersion[], index: number, whole = false) => {
    const [now, before] = [all[index]!.content.setup, all[index - 1]?.content.setup];
    if (!now) return {};
    return { did: before ? setupChangesInWords(before, now, () => "People", { whole }) : [] };
  };
  const say = (now: Page, all: readonly SampleVersion[]) => {
    const versions = all.map(
      ({ at, by = { kind: "person" }, reason = null }, index): PageVersion => ({
        id: index + 1,
        at: at.getTime(),
        by,
        reason,
        ...didIn(all, index),
      }),
    );
    queryClient.setQueryData(versionsQuery(now).queryKey, versions.toReversed());
    for (const [index, version] of versions.entries()) {
      const opened: OpenedVersion = {
        ...version,
        ...didIn(all, index, true),
        format: pageFormat,
        content: all[index]!.content,
        before: all[index - 1]?.content ?? null,
        ...(all[index]!.properties ? { properties: all[index]!.properties } : {}),
        ...(all[index - 1]?.properties ? { propertiesBefore: all[index - 1]!.properties } : {}),
      };
      queryClient.setQueryData(versionQuery(now, version.id).queryKey, opened);
    }
  };
  say(page, samples);
  queryClient.setMutationDefaults(orpc.page.restore.mutationKey(), {
    mutationFn: async (input: unknown) => {
      const { versionId, emptying = {} } = input as {
        versionId: number;
        emptying?: Record<string, number>;
      };
      if (asks.some(({ propertyId, misfits }) => misfits > (emptying[propertyId] ?? 0))) {
        return { restored: false, asks, left: [], changes: [] };
      }
      if (nothing) return { restored: false, asks: [], left, changes: [] };
      const { at, content: then } = samples[versionId - 1]!;
      const content = becomes ?? then;
      const now = {
        ...page,
        title: content.title,
        icon: content.icon ?? null,
        updatedAt: Date.now(),
      };
      say(now, [
        ...samples,
        {
          at: new Date(now.updatedAt),
          reason: { type: "restored", at: at.getTime() },
          content,
        },
      ]);
      server.restoreElsewhere(content);
      queryClient.setQueryData(pagesQuery.queryKey, (pages) =>
        pages?.map((each) => (each.id === page.id ? now : each)),
      );
      after?.(content);
      return { restored: true, asks: [], left, changes: [1] };
    },
  });
}
