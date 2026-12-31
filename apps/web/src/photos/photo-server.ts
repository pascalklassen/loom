// How the search for photos reaches the server. A context, so that a story brings a server
// of its own (photo-samples.ts).

import {
  photoUrl,
  type FetchedPicture,
  type Photo,
  type PhotoCredit,
  type PhotoTrouble,
} from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { createContext, use } from "react";
import { client, orpc } from "../rpc/client.ts";

export type FoundPhotos = { photos: Photo[]; more: boolean } | { trouble: PhotoTrouble };
export type TakenPhoto = FetchedPicture & { by: PhotoCredit };

export interface PhotoServer {
  hasKey: () => Promise<boolean>;
  /** Null forgets the key. Answers why it wasn't kept. */
  setKey: (key: string | null) => Promise<PhotoTrouble | null>;
  search: (words: string, page: number, signal?: AbortSignal) => Promise<FoundPhotos>;
  /** Loom's own copy of one that was found; null when it can't be had. */
  take: (id: number) => Promise<TakenPhoto | null>;
  /** Where the small picture of one that was found is. */
  url: (id: number) => string;
}

export const loomPhotos: PhotoServer = {
  hasKey: () => client.photo.hasKey(),
  setKey: async (key) => (await client.photo.setKey({ key })).trouble,
  search: (words, page, signal) => client.photo.search({ words, page }, { signal }),
  take: async (id) => (await client.photo.take({ id })).picture,
  url: photoUrl,
};

export const PhotoServerContext = createContext(loomPhotos);

export const hasKeyQueryKey = orpc.photo.hasKey.queryKey();
/** Whether there is a key; undefined until that is known. Another window may have set it, so it is asked anew. */
export function useHasPhotoKey(): boolean | undefined {
  const server = use(PhotoServerContext);
  return useQuery({ queryKey: hasKeyQueryKey, queryFn: server.hasKey, staleTime: 0 }).data;
}
