import type { FetchedPicture } from "@loom/contract";
import type { PageDoc, PictureAttrs } from "@loom/pages";
import { expect, waitFor, within } from "storybook/test";
import {
  caretIn,
  paste,
  serverOf,
  textOf,
  titleOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleId, type SampleAttachmentServer } from "../attachments/attachment-samples.ts";
import { Markdown } from "../code/markdown.tsx";
import { markCopies } from "../shell/marked-copies.ts";
import { bullets, docOf, line, pageIds, quote, samplePage, table } from "./page-samples.ts";

// Pictures in what is pasted from a website: Loom's server gets its own copy of each,
// and a link stands where it can't. Never for text that was copied out of Loom.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const site = "https://garden.example";
const phone = { viewport: { value: "phone" } };
const attachmentsOf = (loaded: Loaded) => loaded.attachments as SampleAttachmentServer;

const got = (number: number, name: string, width = 640, height = 480): FetchedPicture => ({
  id: sampleId(number),
  name,
  size: 87_000,
  width,
  height,
});

/** A Page beside a website that has these pictures; one it doesn't name can't be fetched. */
function beside(
  pictures: Record<string, FetchedPicture | Promise<FetchedPicture | null>>,
  doc?: PageDoc,
) {
  const story = writingOn(page, doc);
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      const { websites } = attachmentsOf(context.loaded);
      for (const [path, picture] of Object.entries(pictures)) {
        websites.set(`${site}/${path}`, picture);
      }
      return story.beforeEach(context);
    },
  };
}

/** Each block of the text as the server has it. */
const outline = (loaded: Loaded): string[] => {
  const lines: string[] = [];
  serverOf(loaded, page.id).doc.descendants((node) => {
    if (node.type.name === "picture") {
      const { name, width, height, caption } = node.attrs as PictureAttrs;
      lines.push(`picture ${name} ${width}×${height}${caption && `: ${caption}`}`);
    } else if (node.isTextblock) lines.push(node.textContent);
    return true;
  });
  return lines;
};
const becomes = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => expect(outline(loaded)).toEqual(expected));

const boxes = async (canvas: Canvas) =>
  within(await textOf(canvas)).queryAllByRole("img", { name: /^Getting / });

const never = new Promise<never>(() => {});
const article = `<p>Beans need warmth.</p>
<figure><img src="${site}/beans.jpg" alt="Beans on a fence" width="640" height="480"></figure>
<p>Sow them in May.</p>`;

const click = async (canvas: Canvas, userEvent: { click: (at: Element) => Promise<void> }) =>
  userEvent.click(await textOf(canvas));

/** While Loom gets the picture, an empty box of its size stands there. */
export const BeingFetched = meta.story({
  ...beside({ "beans.jpg": never }),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    await paste(canvas, { "text/html": article });
    await waitFor(async () => expect(await boxes(canvas)).toHaveLength(1));
    const [box] = await boxes(canvas);
    await expect(box).toHaveAccessibleName("Getting Beans on a fence…");
    const { width, height } = box!.getBoundingClientRect();
    await expect(width / height).toBeCloseTo(640 / 480, 1);
    // The link under it isn't shown, and is what other devices have until then.
    await expect(canvas.getByText("Beans on a fence")).not.toBeVisible();
    await becomes(loaded, "Beans need warmth.", "Beans on a fence", "Sow them in May.");
  },
});

/** On a phone. */
export const BeingFetchedOnAPhone = meta.story({
  ...beside({ "beans.jpg": never }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await click(canvas, userEvent);
    await paste(canvas, { "text/html": article });
    await waitFor(async () => expect(await boxes(canvas)).toHaveLength(1));
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** Where Loom can't get it, a link to it does. */
export const CouldntBeFetched = meta.story({
  ...beside({}),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    await paste(canvas, { "text/html": article });
    const link = await canvas.findByRole("link", { name: "Beans on a fence" });
    await waitFor(() => expect(link).toBeVisible());
    await expect(link).toHaveAttribute("href", `${site}/beans.jpg`);
    await expect(await boxes(canvas)).toHaveLength(0);
    await becomes(loaded, "Beans need warmth.", "Beans on a fence", "Sow them in May.");
  },
});

/** On a phone. */
export const CouldntBeFetchedOnAPhone = meta.story({
  ...CouldntBeFetched.input,
  globals: phone,
});

/** It is Loom's own then, a block like any other picture, wherever it stood in the words. */
export const Fetched = meta.story({
  ...beside(
    {
      "beans.jpg": got(1, "beans.jpg"),
      "peas.webp": got(2, "peas.webp"),
      "plan.png": got(3, "plan.png", 300, 200),
      "last.png": got(4, "last.png"),
    },
    docOf(line("")),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    await paste(canvas, {
      "text/html": `${article}
<p>Look <a href="${site}/peas"><img src="${site}/peas.webp"></a> closely, and at <img src="${site}/gone.png" alt="this"></p>
<ul><li>One</li><li>The plan: <img src="${site}/plan.png" alt="Two beds"></li></ul>
<p><img src="${site}/last.png"></p>`,
    });
    await becomes(
      loaded,
      "Beans need warmth.",
      "picture beans.jpg 640×480: Beans on a fence",
      "Sow them in May.",
      "Look",
      "picture peas.webp 640×480",
      "closely, and at this",
      "One",
      "The plan:",
      "picture plan.png 300×200: Two beds",
      "picture last.png 640×480",
      "",
    );
    await userEvent.keyboard("On I write.");
    await waitFor(() => expect(outline(loaded).at(-1)).toBe("On I write."));
    // One step takes back the writing, and one the paste with all that came of it.
    await userEvent.keyboard("{Control>}z{/Control}{Control>}z{/Control}");
    await becomes(loaded, "");
  },
});

/** What is done to its place in the meantime counts: the picture doesn't come back. */
export const RemovedInTheMeantime = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent, step }) => {
    const { websites } = attachmentsOf(loaded);
    const pastedNow = async () => {
      const { promise, resolve } = Promise.withResolvers<FetchedPicture>();
      websites.set(`${site}/beans.jpg`, promise);
      await paste(canvas, { "text/html": article });
      await waitFor(async () => expect(await boxes(canvas)).toHaveLength(1));
      return () => resolve(got(1, "beans.jpg"));
    };
    await click(canvas, userEvent);
    await step("Written above it, it lands where it was", async () => {
      const arrives = await pastedNow();
      caretIn(within(await textOf(canvas)).getByText("Beans need warmth."), 0);
      await userEvent.keyboard("In short:{Enter}");
      arrives();
      await becomes(
        loaded,
        "In short:",
        "Beans need warmth.",
        "picture beans.jpg 640×480: Beans on a fence",
        "Sow them in May.",
      );
    });
    await step("Deleted before it is there, it stays away", async () => {
      await userEvent.keyboard("{Control>}a{/Control}{Backspace}{Backspace}");
      await becomes(loaded, "");
      const arrives = await pastedNow();
      await userEvent.keyboard("{Control>}a{/Control}{Backspace}{Backspace}");
      await becomes(loaded, "");
      arrives();
      await userEvent.keyboard("Peas");
      await becomes(loaded, "Peas");
    });
  },
});

/** The person goes on to another Page meanwhile: the pictures come into this one all the same. */
export const LeftInTheMeantime = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent, step }) => {
    // More than are asked for at a time.
    const names = ["beans", "peas", "kale", "leek", "dill", "mint"];
    const arrivals = names.map((name, index) => {
      const { promise, resolve } = Promise.withResolvers<FetchedPicture | null>();
      attachmentsOf(loaded).websites.set(`${site}/${name}.jpg`, promise);
      return () => resolve(got(index + 1, `${name}.jpg`));
    });
    const goTo = async (name: string) => {
      await userEvent.click(await canvas.findByRole("link", { name }));
      await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(name));
    };
    await click(canvas, userEvent);
    const pictures = names.map((name) => `<img src="${site}/${name}.jpg" alt="Some ${name}">`);
    await paste(canvas, { "text/html": `<p>In rows:</p><p>${pictures.join(" ")}</p>` });
    await waitFor(async () => expect(await boxes(canvas)).toHaveLength(names.length));

    await step("On another Page, with a word written into this one elsewhere", async () => {
      await goTo("Reading list");
      serverOf(loaded, page.id).typeElsewhere("Four ", 1);
      for (const arrives of arrivals) arrives();
      await becomes(
        loaded,
        "Four In rows:",
        ...names.map((name) => `picture ${name}.jpg 640×480: Some ${name}`),
        // The line the caret went on in.
        "",
      );
    });
    await step("They are there on the way back", async () => {
      await goTo(page.title);
      const text = within(await textOf(canvas));
      await expect(await text.findAllByRole("img")).toHaveLength(names.length);
      await expect(await boxes(canvas)).toHaveLength(0);
    });
  },
});

/** A cell and a quote hold only words, so the link stays, and nothing is fetched for them. */
export const WhereOnlyWordsFit = meta.story({
  ...beside(
    { "beans.jpg": got(1, "beans.jpg") },
    docOf(table(["Bed"], ["Beans"]), quote("Quoted"), bullets(["Item"])),
  ),
  play: async ({ canvas, loaded }) => {
    for (const words of ["Beans", "Quoted"]) {
      caretIn(await within(await textOf(canvas)).findByText(words), words.length);
      await paste(canvas, { "text/html": `<p>, as <img src="${site}/beans.jpg" alt="this"></p>` });
    }
    await becomes(loaded, "Bed", "Beans, as this", "Quoted, as this", "Item");
    await expect(attachmentsOf(loaded).fetched).toEqual([]);
    caretIn(within(await textOf(canvas)).getByText("Item"), 4);
    await paste(canvas, { "text/html": `<img src="${site}/beans.jpg">` });
    await becomes(
      loaded,
      "Bed",
      "Beans, as this",
      "Quoted, as this",
      "Item",
      "picture beans.jpg 640×480",
    );
  },
});

/** What Claude wrote, with an address of its own choice in it. */
const claudes = `Look at this:\n\n![The beans](${site}/secret?garden=1)\n\nand [this](${site}/more).`;

/** Copies this as the browser does, and says what is on the clipboard then. */
function copyOf(element: Element): DataTransfer {
  const clipboardData = new DataTransfer();
  document.getSelection()!.selectAllChildren(element);
  const event = new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  // What Loom leaves to the browser: the HTML that is selected.
  if (!event.defaultPrevented) {
    clipboardData.setData("text/html", element.innerHTML);
    clipboardData.setData("text/plain", document.getSelection()!.toString());
  }
  return clipboardData;
}

/**
 * Loom fetches nothing for text that comes from Loom: a message of Claude's, in this
 * window or another, a Page, or code. Its pictures are links.
 */
export const CopiedOutOfLoom = meta.story({
  ...beside({ "secret?garden=1": got(1, "beans.jpg") }),
  decorators: [
    (Story) => (
      <>
        <Story />
        <aside aria-label="A chat" className="fixed right-0 bottom-0 w-80 bg-card p-4">
          <Markdown text={claudes} />
          {/* A picture as such, which the browser never asks for: nobody sees it. */}
          <p className="hidden">
            <img src={`${site}/secret?garden=1`} alt="The beans" loading="lazy" />
          </p>
          <pre>{`<img src="${site}/secret?garden=1">`}</pre>
        </aside>
      </>
    ),
  ],
  play: async ({ canvas, loaded, userEvent, step }) => {
    const stop = markCopies();
    try {
      const chat = canvas.getByRole("complementary", { name: "A chat" });
      const pasted = async (copied: DataTransfer | Parameters<typeof paste>[1], words: string) => {
        await click(canvas, userEvent);
        await userEvent.keyboard("{Control>}a{/Control}{Backspace}{Backspace}");
        await becomes(loaded, "");
        await paste(canvas, copied);
        await waitFor(() => expect(outline(loaded).join("\n")).toContain(words));
        await expect(await boxes(canvas)).toHaveLength(0);
      };
      await step("From a message of a chat", async () => {
        await expect(within(chat).queryByRole("img")).toBeNull();
        const copied = copyOf(chat.firstElementChild!);
        await expect(copied.getData("text/html")).toContain(`${site}/secret`);
        await pasted(copied, "The beans");
        await expect(
          within(await textOf(canvas)).getByRole("link", { name: "[The beans]" }),
        ).toBeVisible();
      });
      await step("From something with a picture in it", async () => {
        const copied = copyOf(chat.querySelector("p.hidden")!);
        await expect(copied.getData("text/html")).toContain("<img");
        await pasted(copied, "The beans");
      });
      await step("From the Page it was pasted into", async () => {
        await pasted(copyOf(await textOf(canvas)), "The beans");
      });
      await step("From code, and as the Markdown it was written in", async () => {
        const code = copyOf(chat.querySelector("pre")!);
        await pasted(code, "<img");
        const text = { "text/plain": claudes };
        await pasted(text, "The beans");
        const markdown = { mode: "markdown", version: 1 };
        await pasted(
          {
            ...text,
            "text/html": `<div><span>${claudes}</span></div>`,
            "vscode-editor-data": JSON.stringify(markdown),
          },
          "The beans",
        );
      });
      await expect(attachmentsOf(loaded).fetched).toEqual([]);
      await step("From a website, with the same address in it", async () => {
        await pasted({ "text/html": `<img src="${site}/secret?garden=2" alt="Peas">` }, "Peas");
        await expect(attachmentsOf(loaded).fetched).toEqual([`${site}/secret?garden=2`]);
      });
    } finally {
      stop();
    }
  },
});
