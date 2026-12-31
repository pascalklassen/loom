// The very end of a Page, after its text: the Pages inside it and those that link to
// it, each folded shut. Nothing while there are none.

import { insideOf, outsideTemplates, pagesIn, pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { pageLink } from "../shell/links.ts";
import { PageIcon } from "./page-icon.tsx";
import { usePages } from "./pages-query.ts";

export function PageEnd({ page }: { page: Page }) {
  const pages = usePages() ?? [];
  // A Database's are its rows, over this.
  const inside = page.database ? [] : pagesIn(pages, insideOf(page));
  const linking = outsideTemplates(pages)
    .filter(({ id, linksTo }) => id !== page.id && linksTo.includes(page.id))
    .toSorted((a, b) => pageTitle(a).localeCompare(pageTitle(b)));
  if (inside.length === 0 && linking.length === 0) return null;
  return (
    // `page-end` takes the empty room below the text to below itself (page.css).
    <footer className="page-end border-t pt-3 pb-32">
      {inside.length > 0 && (
        <PagesList title={t("pages.inside", { count: inside.length })} pages={inside} />
      )}
      {linking.length > 0 && (
        <PagesList title={t("pages.linkedFrom", { count: linking.length })} pages={linking} />
      )}
    </footer>
  );
}

function PagesList({ title, pages }: { title: string; pages: readonly Page[] }) {
  return (
    <details className="group/list">
      <summary className="-ml-1 flex min-h-row w-fit list-none items-center gap-1 rounded-lg pr-2 pl-1 text-xs text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="size-4 transition-transform group-open/list:rotate-90"
        />
        {title}
      </summary>
      <ul aria-label={title} className="flex flex-col pl-4">
        {pages.map((page) => (
          <li key={page.id}>
            <Link
              {...pageLink(page)}
              className="flex min-h-row w-fit max-w-full items-center gap-2 rounded-lg px-1.5 text-row outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground"
            >
              <PageIcon {...page} />
              <span className="truncate">{pageTitle(page)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
