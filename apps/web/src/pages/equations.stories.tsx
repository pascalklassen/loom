import type { Node } from "@tiptap/pm/model";
import { expect, screen, waitFor, within } from "storybook/test";
import { caretAfter, copied, paste } from "../../.storybook/link-story.ts";
import {
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  docOf,
  equation,
  equationBlock,
  heading,
  line,
  lineWith,
  looking,
  pageIds,
  samplePage,
} from "./page-samples.ts";

// Equations in a Page's text, in a line and as a block: read, typed, changed and pasted.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "How much to water", 50);
const phone = { viewport: { value: "phone" } };
const writing = (...blocks: Parameters<typeof docOf>) => writingOn(page, docOf(...blocks));

const area = "A = \\pi r^2";
const sum = "V = \\sum_{i=1}^{n} \\frac{A_i \\, d}{1000}";
const read = [
  heading(1, "By the area"),
  lineWith("A round bed of ", equation("r"), " meters has ", equation(area), " square meters."),
  line("All beds together need, in liters:"),
  equationBlock(sum),
  lineWith("On hot days ", looking("a third more, ", "bold"), equation("\\tfrac{4}{3}V"), "."),
];

/** The text the server has: words, and each equation in "$". */
const written = (loaded: Loaded) => {
  const of = (node: Node): string =>
    node.isText
      ? node.text!
      : node.type.name.startsWith("equation")
        ? `$${node.attrs["tex"]}$`
        : node.children.map(of).join("");
  return serverOf(loaded, page.id).doc.children.map(of);
};
/** Each as a screen reader has it, once it is drawn. */
const drawn = async (canvas: Canvas, count: number) => {
  const text = await textOf(canvas);
  await waitFor(() => expect(text.querySelectorAll(".katex")).toHaveLength(count));
  return [...within(text).getAllByRole("button", { name: /^Equation: / })];
};
const panel = () => screen.findByRole("dialog", { name: "Equation" });
const field = async () => within(await panel()).getByRole("textbox", { name: "Equation in TeX" });

/** In a line they stand among the words, and as a block in the middle. */
export const InAText = meta.story({
  ...writing(...read),
  play: async ({ canvas }) => {
    await drawn(canvas, 4);
  },
});

export const OnAPhone = meta.story({
  ...writing(
    ...read,
    equationBlock("a_1 + a_2 + a_3 + a_4 + a_5 + a_6 + a_7 + a_8 + a_9 + a_{10} + a_{11} = 1240"),
  ),
  globals: phone,
  play: async ({ canvas }) => {
    const wide = (await drawn(canvas, 5)).at(-1)!;
    // It scrolls by itself, and the Page doesn't.
    await expect(wide.scrollWidth).toBeGreaterThan(wide.clientWidth);
    const text = await textOf(canvas);
    await expect(text.scrollWidth).toBe(text.clientWidth);
  },
});

/** Typed between two "$" it is drawn at once. A price isn't one. */
export const Typed = meta.story({
  ...writing(line("Beds cost ")),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "cost ");
    await userEvent.keyboard("$5 and $6, or $5n$ for n");
    await drawn(canvas, 1);
    await waitFor(() => expect(written(loaded)).toEqual(["Beds cost $5 and $6, or $5n$ for n"]));
    const { doc } = serverOf(loaded, page.id);
    await expect(doc.firstChild!.childCount).toBe(3);
  },
});

/** A press opens its TeX. It is drawn in the text as it is typed, and Enter keeps it. */
export const Changed = meta.story({
  ...writing(...read),
  play: async ({ canvas, loaded, userEvent }) => {
    const [, second] = await drawn(canvas, 4);
    await userEvent.click(second!);
    await expect(await field()).toHaveValue(area);
    await waitFor(async () => expect(await field()).toHaveFocus());
    await userEvent.keyboard("{End} / 2");
    await waitFor(() => expect(second).toHaveTextContent(/\/ ?2/));
    // Not before it is kept.
    await expect(written(loaded)[1]).toContain(`$${area}$`);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(written(loaded)[1]).toContain(`$${area} / 2$`));
    await expect(screen.queryByRole("dialog")).toBeNull();
    await expect(await textOf(canvas)).toHaveFocus();
  },
});

/** Esc leaves it as it was. */
export const LeftWithEsc = meta.story({
  ...writing(...read),
  play: async ({ canvas, loaded, userEvent }) => {
    const [first] = await drawn(canvas, 4);
    await userEvent.click(first!);
    await userEvent.type(await field(), "^2");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(written(loaded)[1]).toContain("of $r$ meters");
  },
});

/** The panel, open on one that isn't whole yet: what could be drawn last stays. */
export const NotWholeYet = meta.story({
  ...writing(...read),
  play: async ({ canvas, userEvent }) => {
    const block = (await drawn(canvas, 4))[2]!;
    await userEvent.click(block);
    await userEvent.type(await field(), " + \\frac{{1");
    await within(await panel()).findByText("Loom can't draw this yet.");
    await expect(block.querySelector(".katex")).not.toBeNull();
  },
});

/** The same on a phone, whose sheet draws it too, as it lies over the text. */
export const ChangedOnAPhone = meta.story({
  ...writing(...read),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const block = (await drawn(canvas, 4))[2]!;
    await userEvent.click(block);
    const sheet = await panel();
    await waitFor(() => expect(sheet.querySelector(".katex-display")).toBeVisible());
  },
});

/** "/" has both. The panel opens at once, and "$$" and a space do the same. */
export const Added = meta.story({
  ...writing(line("So:")),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "So:");
    await userEvent.keyboard("{Enter}/equation{Enter}");
    await waitFor(async () => expect(await field()).toHaveFocus());
    await userEvent.keyboard("a^2{Enter}");
    await waitFor(() => expect(written(loaded)).toEqual(["So:", "$a^2$", ""]));
    await userEvent.keyboard("$$ ");
    await waitFor(async () => expect(await field()).toHaveValue(""));
    await userEvent.keyboard("b{Enter}");
    await waitFor(() => expect(written(loaded)).toEqual(["So:", "$a^2$", "$b$", ""]));
    await userEvent.keyboard("where /equation in{Enter}");
    await waitFor(async () => expect(await field()).toHaveValue(""));
    await userEvent.keyboard("c{Enter}is it");
    await waitFor(() => expect(written(loaded)[3]).toBe("where $c$ is it"));
  },
});

/** "/" with both kinds of it. */
export const InTheList = meta.story({
  ...writing(line("So:")),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "So:");
    await userEvent.keyboard("{Enter}/equation");
    await expect(await screen.findAllByRole("option", { name: /^Equation/ })).toHaveLength(2);
  },
});

/** A new one in a line, with its panel open: an example, and what the keys do. */
export const New = meta.story({
  ...writing(line("So:")),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "So:");
    await userEvent.keyboard(" /equation in{Enter}");
    await waitFor(async () => expect(await field()).toHaveFocus());
    await expect(
      within(await panel()).getByText(/^Enter keeps it, (Shift\+Enter|⇧↵|⇧⏎) starts a new line\.$/),
    ).toBeVisible();
  },
});

export const NewInGerman = meta.story({
  ...writing(line("So:")),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "So:");
    await userEvent.keyboard("{Enter}/gleichung{Enter}");
    const box = await screen.findByRole("dialog", { name: "Gleichung" });
    await expect(within(box).getByText(/beginnt eine neue Zeile\.$/)).toBeVisible();
  },
});

/** What can't be drawn, on a phone: the sheet has it once, in its field. */
export const CantBeDrawnOnAPhone = meta.story({
  ...writing(equationBlock("\\begin{matrix} a & b \\\\\nc & d")),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText(/begin{matrix}/, { selector: "code" }));
    const sheet = await panel();
    await within(sheet).findByText("Loom can't draw this yet.");
    await expect(within(sheet).getByText(/begin{matrix}/, { selector: "code" })).not.toBeVisible();
  },
});

/** A new one that gets no TeX goes again. */
export const LeftEmpty = meta.story({
  ...writing(line("So:")),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "So:");
    await userEvent.keyboard("{Enter}/equation{Enter}");
    await panel();
    await canvas.findByText("New equation");
    await userEvent.keyboard("{Escape}on");
    await waitFor(() => expect(written(loaded).slice(0, 2)).toEqual(["So:", "on"]));
  },
});

/** TeX that can't be drawn stands as it was written, so that nothing is lost. */
export const CantBeDrawn = meta.story({
  ...writing(
    lineWith("Here ", equation("\\frac{1}{"), " and here:"),
    equationBlock("\\begin{matrix} a & b \\\\\nc & d"),
  ),
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getByText("\\frac{1}{")).toBeVisible());
    await expect(canvas.getByText(/begin{matrix}/, { selector: "code" })).toBeVisible();
  },
});

/** From a website, whose KaTeX has the TeX along, and from Markdown. Copied, it is TeX. */
export const Pasted = meta.story({
  ...writing(line("See ")),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "See ");
    const tex = `<annotation encoding="application/x-tex">x^2</annotation>`;
    const html = `<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow>${tex}</semantics></math></span><span class="katex-html" aria-hidden="true">x2</span></span>`;
    await paste(canvas, { "text/html": `<p>that ${html} is</p>`, "text/plain": "that x2 is" });
    await waitFor(() => expect(written(loaded)).toEqual(["See that $x^2$ is"]));
    await userEvent.keyboard("{Enter}");
    await paste(canvas, { "text/plain": "with $n$ beds at $5 each:\n\n$$\nn \\cdot 5\n$$" });
    await waitFor(() =>
      expect(written(loaded).slice(1, 3)).toEqual(["with $n$ beds at $5 each:", "$n \\cdot 5$"]),
    );
    await userEvent.keyboard("{Control>}a{/Control}{Control>}a{/Control}");
    const all = await copied(canvas);
    await expect(all.getData("text/plain")).toContain("See that x^2 is");
  },
});
