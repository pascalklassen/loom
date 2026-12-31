import { pageMarkdown } from "@loom/pages/markdown";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import {
  caretIn,
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  bullets,
  callout,
  checklist,
  docOf,
  line,
  numbers,
  pageIds,
  quote,
  samplePage,
} from "./page-samples.ts";

// Lists and to-dos in a callout and in a quote, among their lines.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const phone = { viewport: { value: "phone" } };

/** Resolves once the server has the text like this, in Markdown. */
const becomes = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => {
    const written = pageMarkdown(serverOf(loaded, page.id).doc, () => "");
    return expect(written.replace(/ +$/gm, "")).toBe(expected.join("\n"));
  });

/** Puts the caret behind the first letters of a line. */
async function caretAfter(canvas: Canvas, start: string): Promise<void> {
  const [found] = await within(await textOf(canvas)).findAllByText(
    (_, each) => each?.tagName === "P" && each.textContent!.startsWith(start),
  );
  caretIn(found!, start.length);
}

const packing = docOf(
  line("What the first weekend in April takes."),
  callout(
    "🌱",
    "Bring along:",
    checklist(["Seeds", true, bullets(["Beans"], ["Peas, the early ones"])], ["Twine", false]),
    "The gate is open from nine.",
  ),
  quote("First things first:", numbers(["Dig over the beds"], ["Sow in rows, a hand apart"])),
  callout("💡", bullets(["Water early"], ["In May twice a week is enough"])),
);

/** To-dos and lists stand among the lines, and one can be ticked. */
export const ListsInCalloutsAndQuotes = meta.story({
  ...writingOn(page, packing),
  play: async ({ canvas, loaded, userEvent }) => {
    const boxes = await within(await textOf(canvas)).findAllByRole("checkbox");
    await expect(boxes.map((each) => (each as HTMLInputElement).checked)).toEqual([true, false]);
    await userEvent.click(boxes[1]!);
    await waitFor(() =>
      expect(pageMarkdown(serverOf(loaded, page.id).doc, () => "")).toContain("> - [x] Twine"),
    );
  },
});

/** On a phone, where nothing runs out at the side. */
export const ListsInCalloutsOnAPhone = meta.story({
  ...writingOn(page, packing),
  globals: phone,
  play: async ({ canvas }) => {
    await within(await textOf(canvas)).findByText("Twine");
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** "- " makes a list in it. Enter on an empty item goes on in the callout, and once more leaves it. */
export const WritingAListInACallout = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("/note{Enter}Bring{Enter}- Seeds{Enter}{Tab}Beans{Enter}{Enter}Twine");
    const listed = ["> 💡 Bring", ">", "> - Seeds", ">   - Beans", "> - Twine"];
    await becomes(loaded, ...listed);
    await userEvent.keyboard("{Enter}{Enter}Water{Enter}{Enter}Below");
    await becomes(loaded, ...listed, ">", "> Water", "", "Below");
  },
});

/** "/todo" makes the line it is written in one, and the rest of the quote stays. */
export const AToDoListFromTheMenu = meta.story({
  ...writingOn(page, docOf(quote("Bring", "Seeds"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Seeds");
    await userEvent.keyboard("{Enter}/todo{Enter}Twine");
    await becomes(loaded, "> Bring", ">", "> Seeds", ">", "> - [ ] Twine");
  },
});

/** An item has a grip of its own; what can't stand in a callout goes between two of them. */
export const AnItemsOwnGrip = meta.story({
  ...writingOn(page, docOf(callout("💡", "Bring", bullets(["Seeds"], ["Twine"])))),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };
    const { left, top } = (await within(text).findByText("Seeds")).getBoundingClientRect();
    await fireEvent.pointerMove(text, { ...mouse, clientX: left + 4, clientY: top + 4 });
    const grip = await canvas.findByRole("button", { name: "Move or change this block" });
    await fireEvent.pointerDown(grip, mouse);
    await fireEvent.pointerUp(grip, mouse);
    await screen.findByRole("menu");
    await waitFor(() => expect(text.querySelector("[data-marked]")).toHaveTextContent(/^Seeds$/));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await caretAfter(canvas, "Seeds");
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await becomes(loaded, "> 💡 Bring", ">", "> - Twine", "> - Seeds");
    await caretAfter(canvas, "Twine");
    await userEvent.keyboard("{Enter}/h1{Enter}Dig");
    await becomes(
      loaded,
      "> 💡 Bring",
      ">",
      "> - Twine",
      "",
      "# Dig",
      "",
      "> 💡",
      ">",
      "> - Seeds",
    );
  },
});

/** In German. */
export const ListsInCalloutsInGerman = meta.story({
  ...writingOn(page, packing),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await within(await textOf(canvas)).findByText("Twine");
    await expect(
      canvas.getAllByRole("button", { name: "Symbol des Hinweises ändern" }).length,
    ).toBe(2);
  },
});
