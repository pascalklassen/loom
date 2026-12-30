// What a Project without anything in it offers on its page: a Page, or a Database from
// one of Loom's own Templates.

import { t } from "@loom/language";
import { directlyIn } from "@loom/contract";
import { useIsMutating } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { useId, useState } from "react";
import { loomStarts } from "../databases/new-database.tsx";
import { PageIcon } from "../pages/page-icon.tsx";
import { newPage } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { PageCard, PageCards, wholeCard } from "../shell/page-cards.tsx";
import { PageSection } from "../shell/page.tsx";
import { spinnerAfterMs, useAfter } from "../use-after.ts";

export function StartWith({ projectId }: { projectId: string }) {
  const router = useRouter();
  const words = useId();
  const making = useIsMutating({ mutationKey: orpc.page.create.mutationKey() }) > 0;
  const long = useAfter(making, spinnerAfterMs);
  const [pressed, setPressed] = useState<string | null>(null);
  const starts = [
    { id: undefined, name: t("things.page"), icon: null, about: t("projects.aPage") },
    ...loomStarts.map(({ id, name, icon, about }) => ({ id, name: name(), icon, about: about() })),
  ];
  return (
    <PageSection title={t("projects.startWith")}>
      <PageCards label={t("projects.startWith")}>
        {starts.map(({ id, name, icon, about }) => (
          <PageCard
            key={name}
            icon={<PageIcon icon={icon} />}
            mark={
              long &&
              pressed === name && <LoaderCircle aria-hidden className="size-4 animate-spin" />
            }
          >
            <button
              type="button"
              className={wholeCard}
              aria-describedby={`${words}-${name}`}
              disabled={making}
              onClick={() => {
                setPressed(name);
                const made = id === undefined ? {} : { database: id };
                void newPage(router, directlyIn(projectId), made).finally(() => setPressed(null));
              }}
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
