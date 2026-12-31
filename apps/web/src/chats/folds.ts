// What the person folded open in a Transcript. The list takes rows off the
// page as they scroll away, so what is open is kept beside the rows: a row
// scrolled back to is as they left it.

import { createContext, use, useState } from "react";

export interface Folds {
  open: Set<string>;
  /** Called before a fold opens or closes, since the row it is in changes size. */
  onFold: (opens: boolean) => void;
}

export const FoldsContext = createContext<Folds>({ open: new Set(), onFold: () => {} });

export interface Fold {
  open: boolean;
  fresh: boolean;
  toggle: () => void;
}

/**
 * One fold, by a key of its own in the Transcript, and what opens and closes it. One around
 * others starts open where one of those is, and closes them with itself.
 */
export function useFold(key: string, within: readonly string[] = []): Fold {
  const folds = use(FoldsContext);
  const [open, setOpen] = useState(() => [key, ...within].some((each) => folds.open.has(each)));
  /** The person just opened it here: what it shows may come into view. */
  const [fresh, setFresh] = useState(false);
  const toggle = () => {
    folds.onFold(!open);
    if (open) for (const each of [key, ...within]) folds.open.delete(each);
    else folds.open.add(key);
    setOpen(!open);
    setFresh(!open);
  };
  return { open, fresh, toggle };
}
