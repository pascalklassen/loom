import { expect, test } from "vitest";
import { drawnIcon, drawnIconText, emojiIn, pageIcon } from "./page-icon.ts";

const isOne = (icon: string) => pageIcon.safeParse(icon).success;

test("an icon is one emoji, or one of Loom's own in a color or not", () => {
  expect(["🌱", "🧑‍🌾", ":rocket:", ":file-text/teal:"].filter((icon) => !isOne(icon))).toEqual([]);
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

test("only an emoji can stand among words", () => {
  expect(emojiIn("🚀")).toBe("🚀");
  expect(emojiIn(":rocket:")).toBeNull();
  expect(emojiIn(null)).toBeNull();
});
