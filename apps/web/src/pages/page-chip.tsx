// The Page something came from, as a chip beside its title: the Page's icon and name as
// they are now, and the way to it. One that was deleted says so, and leads to where it
// can be restored.

import { Link } from "@tanstack/react-router";
import { pageLink } from "../shell/links.ts";
import { useTrash } from "../trash/trash-query.ts";
import { linkedPageOf, linkName } from "./linked-pages.ts";
import { PageIcon } from "./page-icon.tsx";
import { usePages } from "./pages-query.ts";

export function PageChip({ id }: { id: string }) {
  const linked = linkedPageOf(id, usePages(), useTrash());
  const { page, deleted } = linked;
  // Until the Pages are there, nothing is known to name.
  if (!page && !deleted) return null;
  return (
    <Link
      {...pageLink({ id })}
      title={linkName(linked)}
      data-deleted={deleted || undefined}
      className="relative flex h-6 max-w-60 min-w-24 items-center gap-1.5 rounded-md bg-chip px-2 text-2xs text-foreground data-deleted:text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:h-7 touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-2 [&>svg]:size-3.5 [&>svg]:shrink-0"
    >
      <span className="sr-only">Started from</span>
      <PageIcon icon={page?.icon ?? null} database={page?.database ?? false} />
      <span className="truncate">{linkName(linked)}</span>
      {page && deleted && <span className="shrink-0">deleted</span>}
    </Link>
  );
}
