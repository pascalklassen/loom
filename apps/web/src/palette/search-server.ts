// How Search reaches the server. A context, so that a story brings a server of its
// own (search-samples.ts).

import type { SearchInput, SearchResults } from "@loom/contract";
import { createContext } from "react";
import { client } from "../rpc/client.ts";

export interface SearchServer {
  find: (input: SearchInput, signal: AbortSignal) => Promise<SearchResults>;
}

export const SearchServerContext = createContext<SearchServer>({
  find: (input, signal) => client.search.find(input, { signal }),
});
