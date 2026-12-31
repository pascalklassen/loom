import { expect, waitFor, within } from "storybook/test";
import { caretAfter, copied, paste, select } from "../../.storybook/link-story.ts";
import { serverOf, textOf, writingOn, type Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  callout,
  docOf,
  heading,
  line,
  lineWith,
  linkTo,
  looking,
  pageIds,
  quote,
  samplePage,
  website,
  type Block,
} from "./page-samples.ts";

// Highlighted words in a Page's text: one colour, by hand, by its key and by "==".

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);

/** The text the server has, with == around what is highlighted. */
const written = (loaded: Loaded) =>
  serverOf(loaded, page.id).doc.children.map((block) =>
    block.children
      .map((node) => {
        const words = node.text ?? "<link>";
        return node.marks.some(({ type }) => type.name === "highlight") ? `==${words}==` : words;
      })
      .join(""),
  );
const becomes = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => expect(written(loaded)).toEqual(expected));

const marked = (words: string) => looking(words, "highlight");
const inMark = (part: Block): Block => ({
  ...part,
  marks: [...((part["marks"] as Block[] | undefined) ?? []), { type: "highlight" }],
});

/** In a line, over the end of one, in a heading, with other looks, and around links. */
export const WhereTheyStand = meta.story({
  ...writingOn(
    page,
    docOf(
      heading(1, "What to remember"),
      lineWith("Water at the root, ", marked("never on the leaves"), ", and in the evening."),
      lineWith(
        "Beans need warmth. ",
        marked(
          "Wait until the soil has been over ten degrees for a week, and then for one more night, before the first row goes in",
        ),
        ", whatever the packet says.",
      ),
      { ...heading(2, ""), content: [{ type: "text", text: "Before " }, marked("the last frost")] },
      lineWith(
        looking("Bold", "highlight", "bold"),
        ", ",
        looking("italic", "highlight", "italic"),
        " and ",
        inMark(website("a link", "https://example.com/")),
        ", or ",
        inMark(linkTo("9a000000-0000-4000-8000-0000000000aa")),
        marked(" with words after it"),
        ".",
      ),
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: true },
            content: [lineWith("Order ", marked("the seeds"), " by Friday")],
          },
        ],
      },
      callout("💡", lineWith("Ada has ", marked("two trays"), " to spare.")),
      quote(lineWith("The palest ink is ", marked("better than the best memory"), ".")),
    ),
  ),
  play: async ({ canvas }) => {
    const words = within(await textOf(canvas)).getByText("never on the leaves");
    await expect(words.localName).toBe("mark");
  },
});

/** The button in the bar over selected words, which says that they have it. */
export const ByItsButton = meta.story({
  ...writingOn(page, docOf(line("Sow the garlic early"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await select(canvas, "garlic");
    const bar = within(await canvas.findByRole("toolbar", { name: "Selected text" }));
    const button = bar.getByRole("button", { name: "Highlight" });
    await userEvent.click(button);
    await becomes(loaded, "Sow the ==garlic== early");
    await waitFor(() => expect(button).toBePressed());
  },
});

/** The same on a phone. */
export const ByItsButtonOnAPhone = meta.story({
  ...ByItsButton.input,
  globals: { viewport: { value: "phone" } },
});

/** Its key makes one and takes it away again. */
export const ByItsKey = meta.story({
  ...writingOn(page, docOf(line("Sow the garlic early"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await select(canvas, "garlic");
    await userEvent.keyboard("{Control>}{Shift>}h{/Shift}{/Control}");
    await becomes(loaded, "Sow the ==garlic== early");
    await userEvent.keyboard("{Control>}{Shift>}h{/Shift}{/Control}");
    await becomes(loaded, "Sow the garlic early");
  },
});

/** "==" on both sides makes one as it is typed. Two equal signs in a comparison don't. */
export const Typed = meta.story({
  ...writingOn(page, docOf(line("Sow "), line("If "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Sow ");
    await userEvent.keyboard("==thin== now");
    await caretAfter(canvas, "If ");
    await userEvent.keyboard("a == b or c == d");
    await becomes(loaded, "Sow ==thin== now", "If a == b or c == d");
  },
});

/** Copied within Loom it stays one, and so it does from Markdown, with what is in it. */
export const CopiedAndPasted = meta.story({
  ...writingOn(page, docOf(lineWith("Sow ", marked("thin")), line("Below "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await select(canvas, "thin");
    const data = await copied(canvas);
    await caretAfter(canvas, "Below ");
    await paste(canvas, { "text/html": data.getData("text/html") });
    await becomes(loaded, "Sow ==thin==", "Below ==thin==");
    await userEvent.keyboard("{Enter}");
    await paste(canvas, {
      "text/plain": "**Reap** ==thick **and** late==, ==dry==, a=\\=b, `c==d==e`",
    });
    await becomes(
      loaded,
      "Sow ==thin==",
      "Below ==thin==",
      "Reap ==thick ====and==== late==, ==dry==, a==b, c==d==e",
    );
  },
});
