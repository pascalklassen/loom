// How a Database was set up when a Version of it was made: what that changed, in words,
// then its Properties and its Views, with what came and went marked. Its rows are no part
// of a Version.

import type { DatabaseSetup, OpenedVersion, Property, View } from "@loom/contract";
import {
  formulasAmong,
  heldInWords,
  propertiesOf,
  typeName,
  viewInWords,
  viewsOf,
  withGives,
} from "@loom/databases";
import { t } from "@loom/language";
import { useMemo } from "react";
import { usePageNames } from "../pages/linked.ts";
import { MarkedWords } from "../pages/marked-text.tsx";
import { usePages } from "../pages/pages-query.ts";
import { useOtherDatabases } from "./database-query.ts";

export function SetupThen({
  databaseId,
  name,
  did = [],
  setup: kept,
  before,
}: {
  databaseId: string;
  /** Its title then, which a Formula's line can say. */
  name: string;
  setup: DatabaseSetup;
  /** The one before that Version; none for a Page's first, where nothing is marked. */
  before: DatabaseSetup | undefined;
} & Pick<OpenedVersion, "did">) {
  // Those a Formula names, by what they are called today.
  const others = useOtherDatabases(databaseId);
  const template = usePages()?.find(({ id }) => id === databaseId)?.template;
  const [then, earlier] = useMemo(
    () =>
      [kept, before ?? kept].map((each): Then => {
        const formulas = formulasAmong([
          ...(others ?? []),
          {
            id: databaseId,
            name,
            template,
            properties: each.properties,
            titleName: each.titleName,
          },
        ]);
        return { setup: withGives(each, formulas), formulas };
      }) as [Then, Then],
    [databaseId, name, template, kept, before, others],
  );
  return (
    <div className="flex flex-col gap-6 text-row">
      {did.length > 0 && (
        <ul aria-label={t("databases.earlier.changed")} className="flex flex-col gap-1">
          {did.map((words) => (
            <li key={words} className="wrap-anywhere">
              {words}
            </li>
          ))}
        </ul>
      )}
      <PropertiesThen now={then} before={earlier} />
      <ViewsThen setup={then.setup} before={earlier.setup} />
      <p className="text-muted-foreground">{t("databases.earlier.rowsStay")}</p>
    </div>
  );
}

/** A setup as it stood, and what reads its Formulas by the names of then. */
interface Then {
  setup: DatabaseSetup;
  formulas: ReturnType<typeof formulasAmong>;
}

/** Those of both, each beside what it was; one that went stands where it was. */
function together<Each extends { id: string; position: number }>(
  now: readonly Each[],
  before: readonly Each[],
): { id: string; is: Each | undefined; was: Each | undefined }[] {
  const byId = (all: readonly Each[], id: string) => all.find((each) => each.id === id);
  const gone = before.filter(({ id }) => !byId(now, id));
  return [...now, ...gone]
    .toSorted((a, b) => a.position - b.position)
    .map(({ id }) => ({ id, is: byId(now, id), was: byId(before, id) }));
}

const cell = "py-2 pr-4 align-top last:pr-0";

function Table({
  label,
  names,
  children,
}: React.PropsWithChildren<{ label: string; names: string[] }>) {
  return (
    <table aria-label={label} className="w-full text-left">
      <thead>
        <tr className="border-b text-xs text-muted-foreground">
          {names.map((name) => (
            <th key={name} scope="col" className="py-1 pr-4 font-medium last:pr-0">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

const typed = (property?: Property) => (property ? typeName(property.type) : "");

function PropertiesThen({ now, before }: { now: Then; before: Then }) {
  const titleOf = usePageNames();
  const all = together(propertiesOf(now.setup), propertiesOf(before.setup));
  if (all.length === 0)
    return <p className="text-muted-foreground">{t("databases.earlier.none")}</p>;
  const held = (property: Property | undefined, { setup, formulas }: Then) =>
    property ? heldInWords(property, titleOf, formulas, setup.properties) : "";
  return (
    <Table
      label={t("databases.earlier.properties")}
      names={[
        t("databases.setup.property"),
        t("databases.setup.type"),
        t("databases.earlier.holds"),
      ]}
    >
      {all.map(({ id, is, was }) => (
        <tr key={id} className="border-b">
          <th scope="row" className={`${cell} w-1/3 wrap-anywhere font-medium text-strong`}>
            <MarkedWords was={was?.name ?? ""} is={is?.name ?? ""} />
          </th>
          <td className={`${cell} w-1/5`}>
            <MarkedWords was={typed(was)} is={typed(is)} />
          </td>
          <td className={`${cell} wrap-anywhere`}>
            <MarkedWords was={held(was, before)} is={held(is, now)} />
          </td>
        </tr>
      ))}
    </Table>
  );
}

const shown = (setup: DatabaseSetup, view?: View) => view && viewInWords(setup, view);
const parts = ["layout", "rows", "order", "shown", "colours"] as const;

function ViewsThen({ setup, before }: { setup: DatabaseSetup; before: DatabaseSetup }) {
  return (
    <Table
      label={t("databases.earlier.views")}
      names={[t("databases.earlier.view"), t("databases.earlier.shows")]}
    >
      {together(viewsOf(setup), viewsOf(before)).map(({ id, is, was }) => {
        const [then, earlier] = [shown(setup, is), shown(before, was)];
        // That it is a table goes without saying.
        const isPlain = [then, earlier].every(
          (said) => !said || said.layout === t("databases.layouts.table"),
        );
        // Nor does it say that no row has a colour.
        const said = parts.filter((part) => {
          if (part === "layout") return !isPlain;
          return part !== "colours" || then?.colours || earlier?.colours;
        });
        return (
          <tr key={id} className="border-b">
            <th scope="row" className={`${cell} w-1/3 wrap-anywhere font-medium text-strong`}>
              <MarkedWords was={was?.name ?? ""} is={is?.name ?? ""} />
            </th>
            <td className={`${cell} wrap-anywhere`}>
              <dl className="flex flex-col gap-1">
                {said.map((part) => (
                  <div key={part} className="flex gap-2">
                    <dt className="w-12 shrink-0 text-muted-foreground">
                      {t(`databases.earlier.parts.${part === "colours" ? "colors" : part}`)}
                    </dt>
                    <dd className="min-w-0">
                      <MarkedWords was={earlier?.[part] ?? ""} is={then?.[part] ?? ""} />
                    </dd>
                  </div>
                ))}
              </dl>
            </td>
          </tr>
        );
      })}
    </Table>
  );
}
