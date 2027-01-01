// Why a View shows no row, where its rows would stand.

import { cn } from "@loom/ui/lib/class-names";

export const NoRows = ({
  why,
  isInset = false,
}: {
  /** In words; null while there is nothing to say. */
  why: string | null;
  /** It stands in from the edge, as the words in a table and a calendar do. */
  isInset?: boolean;
}) => why && <p className={cn("py-3 text-row text-muted-foreground", isInset && "px-2")}>{why}</p>;
