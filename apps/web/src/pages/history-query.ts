// A Page's Versions from the server. The list of Pages hears when a Page has a
// new one, so each is asked for as of the Page's last change there.

import type { Page } from "@loom/contract";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";

/** Every Version, the newest first; that one is the Page as it is now. */
export function versionsQuery({ id: pageId, updatedAt }: Page) {
  const { queryKey, ...options } = orpc.page.versions.queryOptions({ input: { pageId } });
  return queryOptions({
    ...options,
    queryKey: [...queryKey, updatedAt],
    placeholderData: keepPreviousData,
  });
}

/** What a Version says, and the one before it. */
export function versionQuery({ id: pageId, updatedAt }: Page, versionId: number) {
  const { queryKey, ...options } = orpc.page.version.queryOptions({
    input: { pageId, versionId },
  });
  return queryOptions({
    ...options,
    queryKey: [...queryKey, updatedAt],
    placeholderData: keepPreviousData,
  });
}
