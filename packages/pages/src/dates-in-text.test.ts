// A Date in a line of text: kept, written for agents and for other programs, and which of
// them still remind.

import { dateAddressOf, dateAt } from "@loom/contract";
import type { JSONContent } from "@tiptap/core";
import { expect, test } from "vitest";
import { remindersIn } from "./dates-in-text.ts";
import { pageText, readPage } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { replacePassages } from "./passages.ts";
import { markdownFile, writtenOut } from "./written-out.ts";

const date = (value: string, ...marks: string[]): JSONContent => ({
  type: "date",
  attrs: { value },
  ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }),
});
const text = (words: string): JSONContent => ({ type: "text", text: words });
const line = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const page = (...content: JSONContent[]) => readPage({ type: "doc", content });
const none = () => "";

const values = [
  ["2027-01-05", "/dates/2027-01-05", "5 Jan 2027"],
  ["2027-01-05T14:30 -30m", "/dates/2027-01-05T14:30?remind=30m", "5 Jan 2027, 14:30"],
  [
    "2027-01-05/2027-01-08 -1dT18:00",
    "/dates/2027-01-05/2027-01-08?remind=1dT18:00",
    "5 Jan 2027 to 8 Jan 2027",
  ],
] as const;

test.each(values)(
  "%s has an address, and comes back from Markdown as it was",
  (value, address, words) => {
    expect(dateAddressOf(value)).toBe(address);
    expect(dateAt(address)).toBe(value);
    const doc = page(line(text("Due "), date(value, "bold"), text(", or later.")));
    const written = `Due [**${words}**](${address}), or later.`;
    expect(pageMarkdown(doc, none)).toBe(written);
    expect(docOf(readMarkdown(written)).toJSON()).toEqual(doc.toJSON());
    expect(pageText(doc, none)).toBe(`Due ${words}, or later.`);
  },
);

test("an address that says no day is none, and one of a website isn't either", () => {
  for (const address of [
    "/dates/2027-02-30",
    "/dates/2027-01-05?remind=30m",
    "/dates/tomorrow",
    "https://example.com/dates/2027-01-05",
  ]) {
    expect(dateAt(address)).toBeNull();
  }
  expect(() => page(line(date("tomorrow")))).toThrow("No Date says this");
});

test("whatever an agent calls the day, the address counts", () => {
  const known = page(line(text("Due "), date("2027-01-05"), text(".")));
  const { now } = replacePassages(known, known, [
    {
      old: "Due [tomorrow](/dates/2027-01-05).",
      new: "Due [on Friday](/dates/2027-01-08T10:00?remind=0m).",
    },
  ]);
  expect(now.after.toJSON()).toEqual(
    page(line(text("Due "), date("2027-01-08T10:00 -0m"), text("."))).toJSON(),
  );
});

test("an export has it as words, in a section's title too", () => {
  const doc = page(line(text("Due "), date("2027-01-05T14:30 -30m")), {
    type: "fold",
    content: [{ type: "foldTitle", content: [date("2027-01-08")] }, line(text("Beans"))],
  });
  const how = { link: () => ({ text: "", address: null }), attachment: () => null, view: () => [] };
  expect(markdownFile(writtenOut(doc, how))).toBe(
    "Due 5 Jan 2027, 14:30\n\n<details>\n<summary>8 Jan 2027</summary>\n\nBeans\n\n</details>\n",
  );
});

test("those with a reminder count until their to-do is checked", () => {
  const call = (checked: boolean) => ({
    type: "taskItem",
    attrs: { checked },
    content: [line(text("Call Ada "), date("2027-01-05 -0dT09:00"))],
  });
  const doc = page(
    { type: "taskList", content: [call(true), call(false)] },
    line(date("2027-01-06"), date("2027-01-07T10:00 -0m"), text(" is the dentist")),
  );
  expect(remindersIn(doc).map(({ value, line: { textContent } }) => [value, textContent])).toEqual([
    ["2027-01-05 -0dT09:00", "Call Ada "],
    ["2027-01-07T10:00 -0m", "6 Jan 2027 is the dentist"],
  ]);
});
