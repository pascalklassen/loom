// A website in a text as whoever changes it meets it: what an agent reads of one makes the
// same again, and an address no website can be shown by is none.

import { expect, test } from "vitest";
import { embedAddress, embedIn, type EmbedAttrs } from "./embed-block.ts";
import { embeddedAs, addressInCode } from "./embedded-sites.ts";
import { pageSchema, pageText, readPage } from "./format.ts";
import { blocksMarkdown, docOf, readMarkdown } from "./markdown.ts";
import { markdownFile, writtenOut } from "./written-out.ts";

const talk = "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s";
const embed = (attrs: Partial<EmbedAttrs> = {}) =>
  pageSchema.node("embed", { address: talk, ...attrs });
const nameOf = () => "";

test("its line in Markdown has all of it, and is read back", () => {
  const kept = embedAddress('https://example.com/a_(b)?q="x y"')!;
  for (const each of [embed(), embed({ height: "high" }), embed({ address: kept })]) {
    const [line] = blocksMarkdown([each], nameOf);
    expect(readMarkdown(`Before\n${line}\n\nAfter`)[1]!.toJSON()).toEqual(each.toJSON());
  }
  expect(blocksMarkdown([embed({ height: "low" })], nameOf)).toEqual([
    `[youtube.com](${talk} "embed, low")`,
  ]);
});

test("a link without the word, or with an address that can't be shown, stays a link", () => {
  for (const line of [
    `[Talk](${talk})`,
    '[Talk](http://example.com/ "embed")',
    '[Talk](https://example.com/ "embed, huge")',
    '[Talk](https://me:secret@example.com/ "embed")',
  ]) {
    expect(embedIn(readMarkdown(line)[0])).toBeNull();
  }
});

test("Search finds it by its address, and written out it is a link", () => {
  const doc = docOf([embed()]);
  expect(pageText(doc, nameOf)).toBe(talk);
  const how = { link: () => ({ text: "", address: null }), attachment: () => null, view: () => [] };
  expect(markdownFile(writtenOut(doc, how))).toContain(`(${talk})`);
});

test("in a callout, which holds lines alone, it is a link", () => {
  const [callout] = readMarkdown(`> 💡 See\n>\n> [Talk](${talk} "embed")`);
  expect(callout!.type.name).toBe("callout");
  expect(callout!.lastChild!.firstChild!.marks[0]?.attrs["href"]).toBe(talk);
});

test("one from an address that isn't a website's is refused, whoever writes it", () => {
  for (const address of [
    "javascript:alert(1)",
    "http://example.com/",
    "example.com",
    "https://me:secret@example.com/",
    "https://example.com",
    undefined,
  ]) {
    const doc = { type: "doc", content: [{ type: "embed", attrs: { address } }] };
    expect(() => readPage(doc)).toThrow(/No website|required|attribute/i);
  }
});

test.each([
  [talk, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90"],
  ["https://youtu.be/dQw4w9WgXcQ?si=x", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
  ["https://youtube.com/shorts/abc-1", "https://www.youtube-nocookie.com/embed/abc-1"],
  [
    "https://www.youtube.com/playlist?list=PL1",
    "https://www.youtube-nocookie.com/embed/videoseries?list=PL1",
  ],
  ["https://vimeo.com/76979871/abc", "https://player.vimeo.com/video/76979871?dnt=1&h=abc"],
  ["https://open.spotify.com/intl-de/track/7x", "https://open.spotify.com/embed/track/7x"],
  [
    "https://soundcloud.com/a/b",
    "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fa%2Fb",
  ],
  [
    "https://www.figma.com/design/K/Name?node-id=1-2",
    "https://embed.figma.com/design/K/Name?node-id=1-2&embed-host=loom",
  ],
  ["https://codepen.io/ana/pen/xYz", "https://codepen.io/ana/embed/xYz?default-tab=result"],
  [
    "https://docs.google.com/document/d/1234567890ab/edit?tab=t.0",
    "https://docs.google.com/document/d/1234567890ab/preview",
  ],
])("%s is shown by the page its site has for that", (address, source) => {
  expect(embeddedAs(address).source).toBe(source);
});

test("any other address is shown as it is", () => {
  for (const address of [
    "https://example.com/beds",
    "https://www.youtube.com/@garden",
    "https://www.google.com/maps/embed?pb=1",
    "https://constructor/",
  ]) {
    expect(embeddedAs(address)).toEqual({ source: address, shape: "page" });
  }
});

test("of the code a site gives to copy, the address is taken", () => {
  const code =
    '<iframe width="560" src="https://a.example/embed?a=1&amp;b=2" allowfullscreen></iframe>';
  expect(addressInCode(code)).toBe("https://a.example/embed?a=1&b=2");
  expect(addressInCode(talk)).toBe(talk);
});
