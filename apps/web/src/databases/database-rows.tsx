// What a Database's page has in the place of a text: its rows, in the View its address
// names, or in its first one.

import type { Page } from "@loom/contract";
import { viewsOf } from "@loom/databases";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { EachTab } from "../pages/may-draw.tsx";
import type { PageSearch } from "../search.ts";
import { pagePlaceLink } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { useAfter } from "../use-after.ts";
import { useDatabase, useToday } from "./database-query.ts";
import { toNewRow } from "./new-row-button.tsx";
import { addView, changeView, removeView } from "./view-changes.ts";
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
  const views = viewsOf(database.setup);
  return (
    <EachTab names={views.map(({ name }) => name)}>
      {(nth) => (
        <Views
          {...props}
          {...(nth !== null && { viewId: views[nth]!.id, hasTabs: nth === 0 })}
          database={database}
          today={today}
        />
      )}
    </EachTab>
  );
}

function Views({
  page,
  viewId,
  mayAdd,
  startsAtNew,
  hasTabs = true,
  database,
  today,
}: Rows & { hasTabs?: boolean } & Pick<Parameters<typeof ViewFrame>[0], "database" | "today">) {
  const queryClient = useQueryClient();
  const router = useRouter();
  useEffect(() => {
    if (startsAtNew) toNewRow();
  }, [startsAtNew]);
  const views = viewsOf(database.setup);
  const view = views.find(({ id }) => id === viewId) ?? views[0]!;
  // Another way to look at the same place, so Back doesn't go through them.
  const show = (id: string) => {
    const search: PageSearch = router.state.location.search;
    if (search.view === id) return;
    void router.navigate({
      ...pagePlaceLink(page, { ...search, view: id }),
      replace: true,
      state: true,
    });
  };
  const change = (id: string, to: Parameters<typeof changeView>[3]) => {
    const changed = views.find((each) => each.id === id);
    if (changed) void changeView(queryClient, page.id, changed, to);
  };
  const tabs = useViewTabs({
    views,
    shown: view.id,
    show,
    label: t("databases.view.views"),
    add: async (layout) => (await addView(queryClient, page.id, layout))?.id ?? null,
    rename: (id, name) => change(id, { name }),
    place: (id, before) => {
      // The one that shows goes on showing, also when it was only the first.
      show(view.id);
      change(id, { before });
    },
    remove: () => void removeView(queryClient, page.id, view),
    keepsOne: t("databases.view.keepsOne"),
  });
  return (
    <div className="last:pb-32">
      <ViewFrame
        page={page}
        database={database}
        view={view}
        change={(patch) => change(view.id, patch)}
        today={today}
        mayAdd={mayAdd}
        {...(hasTabs && { tabs })}
      />
    </div>
  );
}
