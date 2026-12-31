import { expect, test } from "vitest";
import { iconNamed, iconNames } from "./icon-names.ts";
import { lucideNames, matches } from "./lucide-names.ts";
import { drawnIcon, drawnIconText, emojiIn, pageIcon } from "./page-icon.ts";

const isOne = (icon: string) => pageIcon.safeParse(icon).success;

test("an icon is one emoji, or one of Loom's own in a color or not", () => {
  expect(["🌱", "🧑‍🌾", ":rocket:", ":water_drop/teal:"].filter((icon) => !isOne(icon))).toEqual([]);
  // One that a newer Loom has is kept.
  expect(isOne(":hologram:")).toBe(true);
  const none = ["", "a", "🌱🌱", "rocket", ":rocket/beige:", ":rocket::rocket:", "::"];
  expect(none.filter(isOne)).toEqual([]);
});

test("one of Loom's own is read as it was written", () => {
  for (const icon of [":rocket:", ":rocket/blue:"]) {
    expect(drawnIconText(drawnIcon(icon)!)).toBe(icon);
  }
  expect(drawnIcon(":rocket/blue:")).toEqual({ name: "rocket", colour: "blue" });
  expect(drawnIcon(":hologram:")).toBeNull();
  expect(drawnIcon("🚀")).toBeNull();
});

test("one that was picked from Lucide's is the icon it is matched with, or stays", () => {
  expect(drawnIcon(":trash-2/red:")).toEqual({ name: "delete", colour: "red" });
  // By the same name, and by one that Loom gave it.
  expect(drawnIcon(":shopping-cart:")?.name).toBe("shopping_cart");
  expect(drawnIcon(":pine-tree:")?.name).toBe("park");
  expect(drawnIcon(":squirrel:")?.name).toBe("squirrel");
});

test("every match is an icon there is", () => {
  const names = lucideNames
    .trim()
    .split(/\s+/)
    .map((name) => iconNamed(name)!);
  expect(names.filter((name) => !drawnIcon(`:${name}:`))).toEqual([]);
  const pairs = matches
    .trim()
    .split(/\s+/)
    .map((pair) => pair.split("="));
  expect(pairs.filter(([, name]) => !iconNames.includes(name!))).toEqual([]);
});

test("only an emoji can stand among words", () => {
  expect(emojiIn("🚀")).toBe("🚀");
  expect(emojiIn(":rocket:")).toBeNull();
  expect(emojiIn(null)).toBeNull();
});
