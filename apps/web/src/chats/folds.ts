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

/** One fold, by a key of its own in the Transcript, and what opens and closes it. */
export function useFold(key: string) {
  const folds = use(FoldsContext);
  const [open, setOpen] = useState(() => folds.open.has(key));
  /** The person just opened it here: what it shows may come into view. */
  const [fresh, setFresh] = useState(false);
  const toggle = () => {
    folds.onFold(!open);
    if (open) folds.open.delete(key);
    else folds.open.add(key);
    setOpen(!open);
    setFresh(!open);
  };
  return { open, fresh, toggle };
}
