// What leads from one setup of a Database to another, setting by setting, by the ids of
// its Properties, their values and its Views; and one such change made to a setup. A
// Version says its changes by these, and going back to one makes them.

import {
  viewSettings,
  type DatabaseSetup,
  type Property,
  type SetupEdit,
  type View,
  type Waits,
} from "@loom/contract";
import { hasOptions, optionsOf } from "./options.ts";
import { kindOf } from "./properties.ts";
import {
  isOfItsType,
  isSetting,
  sameSetting,
  settingFields,
  settingOf,
  withSetting,
} from "./property-settings.ts";
import { repeatOf, withRepeat } from "./repeats.ts";

/** A setting, whichever it is; that it fits is for whoever reads both sides from a setup. */
const setting = (edit: object): SetupEdit => ({ type: "setup", ...edit }) as SetupEdit;

const byId = <Each extends { id: string }>(all: readonly Each[]) =>
  new Map(all.map((each) => [each.id, each]));

/**
 * The changes that make one setup the other. What is in the Trash is as good as not
 * there but for whether it is; of what became another type only that is told.
 */
export function setupChanges(from: DatabaseSetup, to: DatabaseSetup): SetupEdit[] {
  const [had, has] = [byId(from.properties), byId(to.properties)];
  const [hadViews, hasViews] = [byId(from.views), byId(to.views)];
  return [
    ...to.properties.flatMap((now) => {
      const was = had.get(now.id);
      return was ? propertyChanges(was, now) : there("property", now.id, null, now);
    }),
    ...from.properties.flatMap((was) =>
      has.has(was.id) || was.deleted ? [] : there("property", was.id, was, null),
    ),
    ...to.views.flatMap((now) => {
      const was = hadViews.get(now.id);
      return was ? viewChanges(was, now) : there("view", now.id, null, now);
    }),
    ...from.views.flatMap((was) => (hasViews.has(was.id) ? [] : there("view", was.id, was, null))),
    ...everyTemplateChanges(from.everyTemplate ?? null, to.everyTemplate ?? null),
    ...dueDateChange(from, to),
    ...titleNameChange(from.titleName ?? null, to.titleName ?? null),
    ...repeatChanges(from, to),
    ...quickEntryChange(from.quickEntry ?? null, to.quickEntry ?? null),
    ...waitsChange(from.waits ?? null, to.waits ?? null),
  ];
}

/** The Database's own id isn't in its setup. */
const everyTemplateChanges = (before: string | null, to: string | null): SetupEdit[] =>
  before === to ? [] : [setting({ of: "database", id: "", field: "everyTemplate", to, before })];

/** The mark goes along with its Date without a word. Whose it is, a setup doesn't know. */
function dueDateChange(from: DatabaseSetup, to: DatabaseSetup): SetupEdit[] {
  const [before, now] = [from.dueDate ?? null, to.dueDate ?? null];
  const isThere = to.properties.some(({ id }) => id === (now ?? before));
  return now === before || !isThere
    ? []
    : [setting({ of: "database", field: "dueDate", to: now, before })];
}

const titleNameChange = (before: string | null, to: string | null): SetupEdit[] =>
  before === to ? [] : [setting({ of: "database", field: "titleName", to, before })];

const quickEntryChange = (before: string[] | null, to: string[] | null): SetupEdit[] =>
  sameSetting(before, to) ? [] : [setting({ of: "database", field: "quickEntry", to, before })];

const waitsChange = (before: Waits | null, to: Waits | null): SetupEdit[] =>
  sameSetting(before, to) ? [] : [setting({ of: "database", field: "waits", to, before })];

function repeatChanges(from: DatabaseSetup, to: DatabaseSetup): SetupEdit[] {
  const all = [from, to].flatMap(({ repeats = [] }) => repeats.map(({ template }) => template));
  return [...new Set(all)].flatMap((id) => {
    const [before, now] = [repeatOf(from, id), repeatOf(to, id)];
    return sameSetting(before, now)
      ? []
      : [setting({ of: "template", id, field: "repeat", to: now, before })];
  });
}

const there = (of: "property" | "view", id: string, before: unknown, to: unknown): SetupEdit[] => [
  setting({ of, id, field: "there", to, before }),
];

function propertyChanges(was: Property, now: Property): SetupEdit[] {
  const change = (field: string, to: unknown, before: unknown) =>
    sameSetting(to, before) ? [] : [setting({ of: "property", id: now.id, field, to, before })];
  if (now.deleted) return change("deleted", true, was.deleted);
  return [
    ...change("deleted", false, was.deleted),
    ...change("name", now.name, was.name),
    ...change("hidden", settingOf(now, "hidden"), settingOf(was, "hidden")),
    ...(was.type === now.type
      ? [
          ...settingFields
            .filter(isOfItsType)
            .flatMap((field) => change(field, settingOf(now, field), settingOf(was, field))),
          ...(hasOptions(now.type) ? optionChanges(was, now) : []),
        ]
      : change("type", kindOf(now), kindOf(was))),
  ];
}

function optionChanges(was: Property, now: Property): SetupEdit[] {
  const [had, has] = [byId(optionsOf(was)), byId(optionsOf(now))];
  const change = (id: string, field: string, to: unknown, before: unknown) =>
    sameSetting(to, before) ? [] : [setting({ of: "option", in: now.id, id, field, to, before })];
  return [
    ...[...has].flatMap(([id, to]) => {
      const before = had.get(id);
      if (!before) return change(id, "there", to, null);
      return [
        ...change(id, "name", to.name, before.name),
        ...change(id, "part", to.part, before.part),
        ...change(id, "position", to.position, before.position),
        ...change(id, "colour", to.colour ?? null, before.colour ?? null),
      ];
    }),
    ...[...had].flatMap(([id, before]) => (has.has(id) ? [] : change(id, "there", null, before))),
  ];
}

const viewFields = ["name", "position", ...Object.keys(viewSettings.shape)] as (keyof View)[];

const viewChanges = (was: View, now: View): SetupEdit[] =>
  viewFields.flatMap((field) => {
    const [to, before] = [now[field], was[field]];
    return sameSetting(to, before) ? [] : setting({ of: "view", id: now.id, field, to, before });
  });

/** A setup after one change; null while the Page is no Database. */
export function withSetupEdit(setup: DatabaseSetup | null, edit: SetupEdit): DatabaseSetup | null {
  if (edit.of === "database" && edit.field === "there") return edit.to;
  if (!setup) return null;
  if (edit.of === "database") {
    const { [edit.field]: _was, ...others } = setup;
    return edit.to === null ? others : { ...others, [edit.field]: edit.to };
  }
  if (edit.of === "template") return withRepeat(setup, edit.id, edit.to);
  if (edit.of === "view") return { ...setup, views: changed(setup.views, edit) };
  if (edit.of === "property") {
    const { id, field, to } = edit;
    if (!isSetting(field)) return { ...setup, properties: changed(setup.properties, edit) };
    const properties = setup.properties.map((each) =>
      each.id === id ? withSetting(each, field, to) : each,
    );
    return { ...setup, properties };
  }
  const properties = setup.properties.map((property) => {
    if (property.id !== edit.in) return property;
    const { options = [] } = property;
    if (edit.field !== "there" || edit.to) return { ...property, options: changed(options, edit) };
    return {
      ...property,
      options: options.map((each) => (each.id === edit.id ? { ...each, deleted: true } : each)),
    };
  });
  return { ...setup, properties };
}

/** The things of one kind after a change to one of them. */
function changed<Thing extends { id: string }>(
  all: readonly Thing[],
  { id, field, to }: Pick<SetupEdit, "id" | "field" | "to">,
): Thing[] {
  const others = all.filter((each) => each.id !== id);
  if (field === "there") return to ? [...others, to as unknown as Thing] : others;
  return all.map((each) => {
    if (each.id !== id) return each;
    // A type comes with all that belongs to it.
    if (field === "type") return { ...ofAnyType(each), ...(to as object) } as Thing;
    const { [field as keyof Thing]: _was, ...rest } = each;
    return (to === null ? rest : { ...rest, [field]: to }) as Thing;
  });
}

/** What a Property has besides its kind. */
const ofAnyType = (thing: object): object => {
  const { id, position, name, deleted, hidden, was } = thing as Property;
  return { id, position, name, deleted, ...(hidden ? { hidden } : {}), ...(was ? { was } : {}) };
};
