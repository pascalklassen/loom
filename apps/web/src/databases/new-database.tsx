// What "New Database" offers wherever it is: an empty one, one of Loom's own Templates,
// or one made of a CSV file.

import type { LoomTemplate, PagePlace } from "@loom/contract";
import { loomTemplates } from "@loom/databases";
import { t } from "@loom/language";
import type { AnyRouter } from "@tanstack/react-router";
import { FileUp } from "lucide-react";
import { askToImport } from "../import/import-store.ts";
import { PageIcon } from "../pages/page-icon.tsx";
import { newPage } from "../pages/pages-query.ts";
import type { MenuChoice } from "../shell/tree-menu.tsx";

interface Start {
  id: LoomTemplate;
  name: () => string;
  icon: string;
  /** What one gets, in a few words. */
  about: () => string;
}

/** Loom's own, in the order they are offered. */
export const loomStarts: readonly Start[] = Object.entries(loomTemplates).map(
  ([id, { name, icon, about }]) => ({ id: id as LoomTemplate, name, icon, about }),
);

/** Makes one where `placeNow` says, and opens it. */
export function newDatabaseChoices(
  router: AnyRouter,
  placeNow: () => PagePlace | null,
): MenuChoice[] {
  const make = (database: true | LoomTemplate) => () => {
    const place = placeNow();
    if (place) void newPage(router, place, { database });
  };
  return [
    {
      label: t("databases.view.emptyOne"),
      icon: <PageIcon icon={null} database />,
      run: make(true),
    },
    ...loomStarts.map(({ id, name, icon }) => ({
      label: name(),
      icon: <PageIcon icon={icon} />,
      run: make(id),
    })),
    {
      label: t("databases.view.fromCsv"),
      icon: <FileUp />,
      run: () => {
        const place = placeNow();
        if (place) askToImport({ place });
      },
    },
  ];
}
