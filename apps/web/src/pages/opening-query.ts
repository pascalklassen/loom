// What a feed shows of a Page's text: its beginning, asked for as a card's glance is.

import { maxGlances, type Page } from "@loom/contract";
import { readPage } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { askedTogether } from "../rpc/asked-together.ts";
import { client } from "../rpc/client.ts";

const openingOf = askedTogether((pageIds) => client.page.openings({ pageIds }), maxGlances);

export const openingQuery = ({ id, updatedAt }: Pick<Page, "id" | "updatedAt">) =>
  queryOptions({
    queryKey: ["opening", id, updatedAt],
    queryFn: async () => (await openingOf(id)) ?? null,
    staleTime: Infinity,
  });

/** `doc` is null until it is known, and where there is nothing to read. */
export function useOpening(page: Page): { doc: Node | null; goesOn: boolean } {
  const { data } = useQuery({ ...openingQuery(page), placeholderData: keepPreviousData });
  const doc = useMemo(() => {
    try {
      return data?.doc ? readPage(data.doc) : null;
    } catch {
      // Of a Loom that knows more kinds of blocks than this window.
      return null;
    }
  }, [data]);
  return { doc, goesOn: data?.goesOn ?? false };
}
