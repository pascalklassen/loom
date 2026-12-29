// Something in Loom named in a sentence or a line: its sign, its name or the words
// given for it, and the way to it.

import { cn } from "@loom/ui/lib/class-names";
import { pageTitle, type LinkTarget } from "@loom/contract";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { linkedOf, useLinkable } from "./linked.ts";
import { LinkSign } from "./page-link-view.tsx";
import { usePages } from "./pages-query.ts";

/** What a Page is called now; `before` is for one that isn't there any more. */
export function usePageTitle(id: string | null, before?: string): string | null {
  const page = usePages()?.find((each) => each.id === id);
  return page ? pageTitle(page) : (before ?? null);
}

/** A link in running text, by the words of the one who wrote it; the words alone when there is nothing left to open. */
export function LoomLink({ to, children }: { to: LinkTarget; children: ReactNode }) {
  const { link, icon, database } = linkedOf(to, useLinkable(), null);
  if (!link) return children;
  return (
    <Link
      {...link}
      className={cn(
        "text-link underline underline-offset-4",
        // In the line of the words, as large as they are.
        "[&>span]:mr-1 [&>span]:inline-flex [&>span]:align-text-bottom [&>svg]:mr-1 [&>svg]:inline [&>svg]:size-4 [&>svg]:align-text-bottom",
      )}
    >
      <LinkSign kind={to.kind} icon={icon} database={database} />
      {children}
    </Link>
  );
}
