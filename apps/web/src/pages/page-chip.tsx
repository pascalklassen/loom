// The Page something came from, as a chip beside its title: the Page's icon and name as
// they are now, and the way to it. One that was deleted says so, and leads to where it
// can be restored.

import { Link } from "@tanstack/react-router";
import { pageLink } from "../shell/links.ts";
import { linkedOf, useLinkable } from "./linked.ts";
import { PageIcon } from "./page-icon.tsx";

export function PageChip({ id }: { id: string }) {
<<<<<<< HEAD
  const { name, icon, database, became, deleted } = linkedOf(
    { kind: "page", id },
    useLinkable(),
    null,
  );
=======
  const to = { kind: "page", id } as const;
  const { name, icon, database, became, deleted } = linkedOf(to, useLinkable(), null);
>>>>>>> origin/dev
  // Until the Pages are there, nothing is known to name.
  if (name === null) return null;
  return (
    <Link
      {...pageLink({ id })}
      title={name}
      data-deleted={deleted || undefined}
      className="relative flex h-6 max-w-60 min-w-24 items-center gap-1.5 rounded-md bg-chip px-2 text-2xs text-foreground data-deleted:text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:h-7 touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-2 [&>svg]:size-3.5 [&>svg]:shrink-0"
    >
      <span className="sr-only">Started from</span>
      <PageIcon icon={icon} database={database} />
      <span className="truncate">{name}</span>
      {became && <span className="shrink-0">{became}</span>}
    </Link>
  );
}
