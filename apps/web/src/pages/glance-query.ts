// What a card shows of a Page's text: its first picture and its first words. The list of
// Pages says when a text changed, and then it is asked for anew.

import { maxGlances, type Page, type PageGlance } from "@loom/contract";
import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";
import { askedTogether } from "../rpc/asked-together.ts";
import { client } from "../rpc/client.ts";

const glanceAt = askedTogether((pageIds) => client.page.glances({ pageIds }), maxGlances);

export const glanceQuery = ({ id, updatedAt }: Pick<Page, "id" | "updatedAt">) =>
  queryOptions({
    queryKey: ["glance", id, updatedAt],
    queryFn: async (): Promise<PageGlance | null> => (await glanceAt(id)) ?? null,
    staleTime: Infinity,
  });

/** Null until it is known, and for a Page that can't be read. */
export function useGlance(page: Page): PageGlance | null {
  const { data } = useQuery({ ...glanceQuery(page), placeholderData: keepPreviousData });
  return data ?? null;
}
