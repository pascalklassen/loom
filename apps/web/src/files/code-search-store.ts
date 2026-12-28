// What the person looks for in each checkout's code, while Loom is open: it is
// still there when they come back from a file, or from Files or Changes.

import { create } from "zustand";

export interface CodeSearch {
  text: string;
  matchCapitals: boolean;
  wholeWords: boolean;
  /** The files whose lines are folded away, by path. */
  folded: readonly string[];
}

const nothing: CodeSearch = { text: "", matchCapitals: false, wholeWords: false, folded: [] };

interface CodeSearchState {
  /** By `checkoutKey`. */
  searches: Record<string, CodeSearch>;
  change: (key: string, change: Partial<CodeSearch>) => void;
  /** The field is to take the keyboard, as soon as it shows. */
  fieldAsked: boolean;
}

export const useCodeSearches = create<CodeSearchState>()((set) => ({
  searches: {},
  change: (key, change) =>
    set(({ searches }) => ({
      searches: { ...searches, [key]: { ...nothing, ...searches[key], ...change } },
    })),
  fieldAsked: false,
}));

export function useCodeSearch(key: string): CodeSearch {
  return useCodeSearches((state) => state.searches[key] ?? nothing);
}

/** Puts the caret in the field, once it is on the page. */
export function focusSearchField(): void {
  requestAnimationFrame(() => useCodeSearches.setState({ fieldAsked: true }));
}
