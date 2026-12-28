// A Page's history for the stories, by their day, 15 December 2026: what a server
// answers is put in the cache, and going back to a Version is answered here.

import {
  type OpenedVersion,
  type Page,
  type PageAuthor,
  type PageContent,
  type PageVersion,
  type VersionReason,
} from "@loom/contract";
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
}

/** Puts the history of a Page in the cache, the oldest first, and lets the story go back in it. */
export function seedHistory(
  queryClient: QueryClient,
  page: Page,
  server: SamplePageServer,
  samples: readonly SampleVersion[],
): void {
  const say = (now: Page, all: readonly SampleVersion[]) => {
    const versions = all.map(
      ({ at, by = { kind: "person" }, reason = null }, index): PageVersion => ({
        id: index + 1,
        at: at.getTime(),
        by,
        reason,
      }),
    );
    queryClient.setQueryData(versionsQuery(now).queryKey, versions.toReversed());
    for (const [index, version] of versions.entries()) {
      const opened: OpenedVersion = {
        ...version,
        format: pageFormat,
        content: all[index]!.content,
        before: all[index - 1]?.content ?? null,
      };
      queryClient.setQueryData(versionQuery(now, version.id).queryKey, opened);
    }
  };
  say(page, samples);
  queryClient.setMutationDefaults(orpc.page.restore.mutationKey(), {
    mutationFn: async (input: unknown) => {
      const { versionId } = input as { versionId: number };
      const { at, content } = samples[versionId - 1]!;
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
      return { restored: true };
    },
  });
}
