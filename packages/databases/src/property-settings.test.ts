// Every setting of a Property by the one table they have: each comes and goes without a
// trace, is told apart, said and named, and keeps what it goes by.

import {
  property as propertySchema,
  propertySettings,
  setupEdit,
  type DatabaseSetup,
  type Property,
  type PropertySettings,
  type PropertyType,
} from "@loom/contract";
import { expect, test } from "vitest";
import {
  isOfItsType,
  neededBySettings,
  setupChanges,
  setupChangesInWords,
  settingFields,
  settingOf,
  settingsWithout,
  settingThatFits,
  settingTrouble,
  takesSetting,
  tidySetting,
  withSetting,
  withSetupEdit,
  type SettingField,
} from "./index.ts";

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const other: Property = { id: id(2), position: 2, name: "Other", type: "text", deleted: false };
const done = id(31);
const sets = [{ property: other.id, to: "yes" }];

/** One of each, on a Property that takes it, and how it is said. */
const samples: {
  [Field in SettingField]: [PropertyType, PropertySettings[Field], said: string];
} = {
  linksTo: ["pages", id(99), "It links only to Tasks"],
  single: ["pages", true, "It links to one Page"],
  sprints: ["pages", id(5), "It links to sprints"],
  look: ["number", "euro", "Changed how It looks"],
  decimals: ["number", 0, "Changed how It looks"],
  bar: ["formula", 10, "Changed how It looks"],
  prefix: ["id", "TASK", "Changed how It looks"],
  formula: ["formula", `{property:${other.id}}`, "Changed the Formula of It"],
  sets: ["button", sets, "Changed what It sets"],
  remind: ["date", [{ before: 0, at: "09:00" }], "It reminds"],
  todayWhen: ["date", { made: true, changed: [other.id] }, "Loom puts today in It"],
  rules: ["status", [{ becomes: done, sets }], "Changed what It sets by itself"],
  fill: ["text", { ask: "the shop" }, "Claude fills in It"],
  hidden: ["text", true, "Hid It on the pages of rows"],
};
const plain = (type: PropertyType): Property => ({
  id: id(1),
  position: 1,
  name: "It",
  type,
  deleted: false,
  ...(type === "status"
    ? { options: [{ id: done, position: 0, name: "Done", part: "done", deleted: false }] }
    : {}),
});
const setupOf = (...properties: Property[]): DatabaseSetup => ({
  properties: [...properties, other],
  views: [],
});
const titleOf = () => "Tasks";
const about = (property: Property) => ({ setup: setupOf(property), property });
const shown = () => "button" as const;

test("there is an entry for all that a Property can have, and a schema", () => {
  const known = ["id", "position", "name", "type", "deleted", "options", "mirrors", "was"];
  const all = Object.keys(propertySchema.shape).filter((field) => !known.includes(field));
  expect(settingFields.toSorted()).toEqual(all.toSorted());
  expect(Object.keys(propertySettings.shape).toSorted()).toEqual(all.toSorted());
  expect(settingFields.filter((field) => !isOfItsType(field))).toEqual(["hidden"]);
  expect(isOfItsType("name") || isOfItsType("type") || isOfItsType("there")).toBe(false);
});

test.each(settingFields)("%s is set, told, and gone again without a trace", (field) => {
  const [type, value, said] = samples[field];
  const without = plain(type);
  const having = withSetting(without, field, value);
  expect(takesSetting(without, field)).toBe(true);
  expect(settingOf(having, field)).toEqual(value);
  expect(propertySettings.shape[field].parse(settingOf(without, field))).toEqual(
    settingOf(without, field),
  );
  expect(withSetting(having, field, settingOf(without, field))).toEqual(without);

  const [from, to] = [setupOf(without), setupOf(having)];
  const edits = setupChanges(from, to);
  expect(edits).toMatchObject([{ of: "property", field, to: value }]);
  // As history keeps it, and as it was read back from there.
  expect(setupEdit.parse(JSON.parse(JSON.stringify(edits[0])))).toEqual(edits[0]);
  expect(withSetupEdit(from, edits[0]!)).toEqual(to);
  expect(withSetupEdit(to, setupChanges(to, from)[0]!)).toEqual(from);
  expect(setupChangesInWords(from, to, titleOf)).toEqual([expect.stringContaining(said)]);
  expect(setupChangesInWords(to, from, titleOf)).toEqual([expect.stringContaining("It")]);
});

test.each(settingFields)("%s goes by what it names, and lets go of what is gone", (field) => {
  const [type, value] = samples[field];
  const having = withSetting(plain(type), field, value);
  const names = JSON.stringify(value).includes(other.id);
  const needed = neededBySettings(having).map((each) => each.property);
  expect(needed.includes(other.id)).toBe(names);
  expect(settingsWithout(having, () => true)).toEqual(having);
  // A line stays as it was written, and says what is missing.
  const left = JSON.stringify(settingsWithout(having, () => false));
  expect(left.includes(other.id)).toBe(field === "formula");
});

test("what is brought back fits what there is by now", () => {
  const gone = { property: id(77), to: "yes" };
  const button = plain("button");
  expect(settingThatFits("sets", [...sets, gone], about(button))).toEqual(sets);
  const status = plain("status");
  const rules = [
    { becomes: done, sets: [...sets, gone] },
    { becomes: id(78), sets },
  ];
  expect(settingThatFits("rules", rules, about(status))).toEqual([{ becomes: done, sets }]);
  const date = plain("date");
  const when = { made: false, changed: [other.id, gone.property] };
  expect(settingThatFits("todayWhen", when, about(date))).toEqual({
    made: false,
    changed: [other.id],
  });
  expect(settingThatFits("todayWhen", null, about(date))).toBeNull();
});

test("one is tidied to nothing where it says nothing, and what was there may stay", () => {
  expect(tidySetting("prefix", " - ")).toBeNull();
  expect(tidySetting("prefix", "TASK-")).toBe("TASK");
  expect(tidySetting("todayWhen", { made: false, changed: [] })).toBeNull();
  expect(tidySetting("fill", null)).toBeNull();
  const gone = [{ property: id(77), to: "yes" }];
  const button = plain("button");
  const trouble = (property: Property) =>
    settingTrouble("sets", gone, { ...about(property), shown });
  expect(trouble(button)).toContain("no such");
  expect(trouble({ ...button, sets: gone })).toBeNull();
});
