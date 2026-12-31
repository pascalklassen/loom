// What Loom's server knows of a Custom block beside its Page: the code it runs, and which
// Views it draws.

import type { Page } from "@loom/contract";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { client } from "../rpc/client.ts";

/** Null for one without any. The list of Pages says when it changed, and then it is asked for anew. */
export const blockCodeQuery = ({ id, updatedAt }: Pick<Page, "id" | "updatedAt">) =>
  queryOptions({
    queryKey: ["block-code", id, updatedAt],
    queryFn: () => client.page.blockCode({ pageId: id }),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });

export const drawsViewsQuery = (pageId: string) =>
  queryOptions({
    queryKey: ["block-views", pageId],
    queryFn: () => client.page.drawsViews({ pageId }),
  });
