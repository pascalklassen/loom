import { expect, waitFor, within } from "storybook/test";
import { caretAfter, wroteAsHtmlToo } from "../../.storybook/link-story.ts";
import {
  paste,
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import type { SampleAttachmentServer } from "../attachments/attachment-samples.ts";
import { copyText } from "../shell/copy-text.ts";
import { markCopies } from "../shell/marked-copies.ts";
import { code, docOf, line, pageIds, samplePage, table } from "./page-samples.ts";

// Addresses of websites in a Page: pasted, they get the website's title, and typed they
// become links as they are.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const beans = "https://garden.example/beans";
const peas = "https://garden.example/peas";
const words = "Beans on a fence – The Garden";
const attachmentsOf = (loaded: Loaded) => loaded.attachments as SampleAttachmentServer;

/** A Page, and what these websites call themselves. */
function beside(titles: Record<string, string | Promise<string | null>>, doc = docOf(line(""))) {
  const story = writingOn(page, doc);
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      const server = attachmentsOf(context.loaded);
      for (const [address, title] of Object.entries(titles)) server.titles.set(address, title);
      return story.beforeEach(context);
    },
  };
}

/** Each line of the text as the server has it, with its links as Markdown writes them. */
const written = (loaded: Loaded): string[] => {
  const lines: string[] = [];
  serverOf(loaded, page.id).doc.descendants((node) => {
    if (!node.isTextblock) return true;
    const parts = node.children.map((part) => {
      const link = part.marks.find(({ type }) => type.name === "link");
      return link ? `[${part.text}](${link.attrs["href"]})` : (part.text ?? "\n");
    });
    lines.push(parts.join(""));
    return false;
  });
  return lines;
};
const becomes = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => expect(written(loaded)).toEqual(expected));

/** Puts the caret at the end of the first line, or of the last. */
async function caretIn(canvas: Canvas, which: "first" | "last"): Promise<void> {
  const text = await textOf(canvas);
  text.focus();
  const lines = text.querySelectorAll(":scope > p");
  document.getSelection()!.selectAllChildren(lines[which === "first" ? 0 : lines.length - 1]!);
  document.getSelection()!.collapseToEnd();
}

const click = async (canvas: Canvas, userEvent: { click: (at: Element) => Promise<void> }) =>
  userEvent.click(await textOf(canvas));

/** The address is a link at once, and says the title of its website once Loom has that. */
export const Pasted = meta.story({
  ...beside({ [beans]: words }, docOf(line("See "))),
  play: async ({ canvas, loaded, userEvent, step }) => {
    await caretIn(canvas, "first");
    await paste(canvas, { "text/plain": beans });
    await becomes(loaded, `See [${words}](${beans})`);
    await step("The caret is still behind it", async () => {
      await userEvent.keyboard(" first");
      await becomes(loaded, `See [${words}](${beans}) first`);
    });
    await step("Ctrl+Z brings the address back, before it takes the paste away", async () => {
      await userEvent.keyboard("{Control>}z{/Control}");
      await becomes(loaded, `See [${words}](${beans})`);
      await userEvent.keyboard("{Control>}z{/Control}");
      await becomes(loaded, `See [${beans}](${beans})`);
      await userEvent.keyboard("{Control>}z{/Control}");
      await becomes(loaded, "See ");
    });
    await userEvent.keyboard("{Control>}yy{/Control}");
    await becomes(loaded, `See [${words}](${beans})`);
    await expect(attachmentsOf(loaded).fetched).toEqual([beans]);
  },
});

/** Where a website has no title, or can't be reached, the address stays. */
export const WithoutATitle = meta.story({
  ...beside({}),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    await paste(canvas, { "text/plain": beans });
    await waitFor(() => expect(attachmentsOf(loaded).fetched).toEqual([beans]));
    await becomes(loaded, `[${beans}](${beans})`);
    await expect(within(await textOf(canvas)).getByRole("link", { name: beans })).toBeVisible();
  },
});

/** Several at once, one in each line, and in a cell. */
export const SeveralPasted = meta.story({
  ...beside(
    { [beans]: words, [peas]: "Peas – The Garden" },
    docOf(line(""), table(["What", "Where"], ["Beans", "in May"])),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    const before = ["What", "Where", "Beans"];
    await caretIn(canvas, "first");
    await paste(canvas, { "text/plain": `${beans}\n${peas}\n` });
    const all = [`[${words}](${beans})`, `[Peas – The Garden](${peas})`];
    await becomes(loaded, ...all, ...before, "in May");
    await userEvent.keyboard("{Control>}z{/Control}");
    await becomes(loaded, `[${beans}](${beans})`, `[${peas}](${peas})`, ...before, "in May");
    await userEvent.keyboard("{Control>}y{/Control}");
    await caretAfter(canvas, "in May");
    await userEvent.keyboard(" ");
    await paste(canvas, { "text/plain": beans });
    await becomes(loaded, ...all, ...before, `in May [${words}](${beans})`);
  },
});

/** What the person does to the link while its title is on its way is what counts. */
export const ChangedMeanwhile = meta.story({
  ...beside({ [peas]: "Peas – The Garden" }),
  play: async ({ canvas, loaded, userEvent }) => {
    let answer!: (title: string) => void;
    const late = new Promise<string>((resolve) => {
      answer = resolve;
    });
    attachmentsOf(loaded).titles.set(beans, late);
    await click(canvas, userEvent);
    await paste(canvas, { "text/plain": beans });
    await userEvent.keyboard("{Backspace}{Backspace}");
    answer(words);
    await userEvent.keyboard("{Enter}");
    await paste(canvas, { "text/plain": peas });
    await becomes(loaded, `[${beans.slice(0, -2)}](${beans})`, `[Peas – The Garden](${peas})`);
  },
});

/** What a copy of all that is in it puts on the clipboard. */
function copyOf(element: Element): DataTransfer {
  const clipboardData = new DataTransfer();
  document.getSelection()!.selectAllChildren(element);
  element.dispatchEvent(
    new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true }),
  );
  return clipboardData;
}

/** Loom asks no website about an address that comes from Loom itself, or from code. */
export const CopiedOutOfLoom = meta.story({
  ...beside({ [beans]: words }, docOf(code("ts", beans), line(""))),
  decorators: [
    (Story) => (
      <>
        <Story />
        <aside aria-label="A chat" className="fixed right-0 bottom-0 w-80 bg-card p-4">
          <p>{beans}</p>
        </aside>
      </>
    ),
  ],
  play: async ({ canvas, loaded, userEvent, step }) => {
    const stop = markCopies();
    const last = () => written(loaded).at(-1);
    const pasted = async (data: DataTransfer | Parameters<typeof paste>[1], becoming: string) => {
      await caretIn(canvas, "last");
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(last()).toBe(""));
      await paste(canvas, data);
      await waitFor(() => expect(last()).toBe(becoming));
    };
    const link = `[${beans}](${beans})`;
    try {
      await step("From a chat", async () => {
        const chat = canvas.getByRole("complementary", { name: "A chat" });
        await pasted(copyOf(chat.querySelector("p")!), link);
      });
      await step("From code in this Page", async () => {
        const text = await textOf(canvas);
        await pasted(copyOf(text.querySelector("pre code")!), link);
      });
      await step("By a Copy button", async () => {
        const wrote = await wroteAsHtmlToo(async () => copyText(beans, "link"));
        await expect(wrote.text).toBe(beans);
        await pasted({ "text/plain": wrote.text, "text/html": wrote.html! }, link);
      });
      await step("From a code editor", async () => {
        const mode = JSON.stringify({ mode: "plaintext", version: 1 });
        await pasted({ "text/plain": beans, "vscode-editor-data": mode }, link);
      });
      await expect(attachmentsOf(loaded).fetched).toEqual([]);
      await step("From elsewhere, with the look a program gives it", async () => {
        await pasted(
          { "text/plain": beans, "text/html": `<span style="color:red">${beans}</span>` },
          `[${words}](${beans})`,
        );
      });
    } finally {
      stop();
    }
  },
});

/** One that is typed is a link from the space or `Enter` after it, and stays as it is. */
export const Typed = meta.story({
  ...beside({ [beans]: words }, docOf(line(""), code(null, ""))),
  play: async ({ canvas, loaded, userEvent, step }) => {
    const text = await textOf(canvas);
    await userEvent.click(text.querySelector("p")!);
    await userEvent.keyboard(`(see ${beans}), or www.garden.example.{Enter}`);
    const first = `(see [${beans}](${beans})), or [www.garden.example](https://www.garden.example/).`;
    const block = "";
    await becomes(loaded, first, "", block);
    await step("Ctrl+Z takes the link away and leaves the words", async () => {
      await userEvent.keyboard(`${peas} `);
      await becomes(loaded, first, `[${peas}](${peas}) `, block);
      await userEvent.keyboard("{Control>}z{/Control}");
      await becomes(loaded, first, `${peas} `, block);
      await userEvent.keyboard("later ");
      await becomes(loaded, first, `${peas} later `, block);
    });
    await step("In code it is only words", async () => {
      await userEvent.click(text.querySelector("pre code")!);
      await userEvent.keyboard(`${peas} `);
      await becomes(loaded, first, `${peas} later `, `${peas} `);
    });
    await expect(attachmentsOf(loaded).fetched).toEqual([]);
  },
});
