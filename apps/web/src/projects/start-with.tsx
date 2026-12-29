// What a Project without anything in it offers on its page: a Page, or a Database from
// one of Loom's own Templates.

import { directlyIn } from "@loom/contract";
import { useIsMutating } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useId } from "react";
import { loomStarts } from "../databases/new-database.tsx";
import { PageIcon } from "../pages/page-icon.tsx";
import { newPage } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { PageCard, PageCards, wholeCard } from "../shell/page-cards.tsx";
import { PageSection } from "../shell/page.tsx";

export function StartWith({ projectId }: { projectId: string }) {
  const router = useRouter();
  const words = useId();
  const making = useIsMutating({ mutationKey: orpc.page.create.mutationKey() }) > 0;
  const starts = [
    { id: undefined, name: "Page", icon: null, about: "Text, lists, links" },
    ...loomStarts,
  ];
  return (
    <PageSection title="Start with">
      <PageCards label="Start with">
        {starts.map(({ id, name, icon, about }) => (
          <PageCard key={name} icon={<PageIcon icon={icon} />}>
            <button
              type="button"
              className={wholeCard}
              aria-describedby={`${words}-${name}`}
              disabled={making}
              onClick={() =>
                void newPage(
                  router,
                  directlyIn(projectId),
                  id === undefined ? {} : { database: id },
                )
              }
            >
              {name}
            </button>
            <span id={`${words}-${name}`} className="min-h-8 text-2xs text-muted-foreground">
              {about}
            </span>
          </PageCard>
        ))}
      </PageCards>
    </PageSection>
  );
}
