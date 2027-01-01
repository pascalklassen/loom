// What a View's "…" has to say what its Groups go by: those of a table and a list, and what
// stands along a chart, which always has some.

import { groupSteps } from "@loom/contract";
import { groupProperties, groupsFrom, newGroups, stepName } from "@loom/databases";
import { t } from "@loom/language";
import type { TreeMenuLine } from "../shell/tree-menu.tsx";
import type { AboutView } from "./layout.ts";

export function groupItems(
  { view, change, database: { setup } }: Pick<AboutView, "view" | "change" | "database">,
  { label, hasNone }: { label: string; hasNone: boolean },
): TreeMenuLine[] {
  const properties = groupProperties(setup);
  if (properties.length === 0) return [];
  const grouped = groupsFrom(setup, view);
  return [
    {
      label,
      choices: [
        ...(hasNone
          ? [
              {
                label: t("databases.view.noGroups"),
                picked: !grouped.by,
                run: () => change({ groups: null }),
              },
            ]
          : []),
        ...properties.map((property) => ({
          label: property.name,
          picked: property.id === grouped.by?.id,
          run: () =>
            property.id !== grouped.by?.id && change({ groups: newGroups(property), folded: [] }),
        })),
      ],
    },
    ...(grouped.by && grouped.step
      ? [
          {
            label: t("databases.view.groupForEach"),
            choices: groupSteps.map((step) => ({
              label: stepName(step),
              picked: step === grouped.step,
              run: () => change({ groups: { property: grouped.by.id, step }, folded: [] }),
            })),
          },
        ]
      : []),
  ];
}
