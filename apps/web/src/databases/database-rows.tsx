// What a Database's page has in the place of a text: its rows, in the View its address
// names, or in its first one.

import type { Page } from "@loom/contract";
import { viewsOf } from "@loom/databases";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import type { PageSearch } from "../search.ts";
import { pagePlaceLink } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { useAfter } from "../use-after.ts";
import { useDatabase, useToday } from "./database-query.ts";
import { toNewRow } from "./new-row-button.tsx";
import { changeView } from "./view-changes.ts";
import { ViewFrame } from "./view-frame.tsx";
import { useViewTabs } from "./view-pills.tsx";

interface Rows {
  page: Page;
  /** The View to show; one that isn't there any more is the first. */
  viewId: string | undefined;
  mayAdd: boolean;
  /** It was just made with a name, so the focus goes on to its first row. */
  startsAtNew: boolean;
}

export function DatabaseRows(props: Rows) {
  const database = useDatabase(props.page.id);
  const today = useToday();
  const slow = useAfter(true, 200);
  if (!database || !today) {
    return <div aria-busy>{slow && <Note>{t("databases.view.loading")}</Note>}</div>;
  }
  return <Views {...props} database={database} today={today} />;
}

function Views({
  page,
  viewId,
  mayAdd,
  startsAtNew,
  database,
  today,
}: Rows & Pick<Parameters<typeof ViewFrame>[0], "database" | "today">) {
  const queryClient = useQueryClient();
  const router = useRouter();
  useEffect(() => {
    if (startsAtNew) toNewRow();
  }, [startsAtNew]);
  const views = viewsOf(database.setup);
  const view = views.find(({ id }) => id === viewId) ?? views[0]!;
  const tabs = useViewTabs({
    databaseId: page.id,
    setup: database.setup,
    view,
    // Another way to look at the same place, so Back doesn't go through them.
    show: (id) => {
      const search: PageSearch = router.state.location.search;
      if (search.view === id) return;
      void router.navigate({
        ...pagePlaceLink(page, { ...search, view: id }),
        replace: true,
        state: true,
      });
    },
  });
  return (
    <div className="last:pb-32">
      <ViewFrame
        page={page}
        database={database}
        view={view}
        change={(patch) => void changeView(queryClient, page.id, view, patch)}
        today={today}
        mayAdd={mayAdd}
        tabs={tabs}
      />
    </div>
  );
}
