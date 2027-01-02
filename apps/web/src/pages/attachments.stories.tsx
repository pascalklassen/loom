import { maxAttachmentBytes } from "@loom/contract";
import type { PageDoc, PictureAttrs } from "@loom/pages";
import type { AnyRouter } from "@tanstack/react-router";
import { expect, fireEvent, screen, spyOn, waitFor, within } from "storybook/test";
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
  file,
  gardenPhoto,
  halfSent,
  phonePhoto,
  photoCorners,
  picture,
  sampleId,
  type SampleAttachmentServer,
} from "../attachments/attachment-samples.ts";
import { keepFile, keptFiles } from "../attachments/kept-files.ts";
import { sendKeptFiles, useSending } from "../attachments/sending.ts";
import { showPassage } from "../palette/passage-to-show.ts";
import { useConnection } from "../rpc/connection.ts";
import {
  bullets,
  callout,
  docOf,
  heading,
  line,
  longText,
  pageIds,
  samplePage,
  type SamplePageServers,
} from "./page-samples.ts";
import { startSendingKept } from "./unsent.ts";
import { step } from "../shell/trail.ts";

// Pictures and files in a Page: how each looks in every state, how one gets there, and
// what its menu and its edges do.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const phone = { viewport: { value: "phone" } };
const beans = "The beans along the fence, in the second week of July";

interface User {
  click: (element: Element) => Promise<void>;
  hover: (element: Element) => Promise<void>;
  keyboard: (keys: string) => Promise<unknown>;
}
const attachmentsOf = (loaded: Loaded) => loaded.attachments as SampleAttachmentServer;

/** The Page of a story in which these stand in some other way than here. */
function pageWith(doc: PageDoc, before: (server: SampleAttachmentServer) => void = () => {}) {
  const story = writingOn(page, doc);
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      before(attachmentsOf(context.loaded));
      return story.beforeEach(context);
    },
  };
}

/** Each block of the text as the server has it: a picture and a file with what they are. */
const outline = (loaded: Loaded): string[] =>
  serverOf(loaded, page.id).doc.children.map(({ type, attrs, textContent }) => {
    if (type.name === "file") return `file ${attrs["name"]}`;
    if (type.name !== "picture") return textContent;
    const { name, width, height, shown, caption } = attrs as PictureAttrs;
    return `picture ${name} ${width}×${height} ${shown}${caption && `: ${caption}`}`;
  });
const becomes = (loaded: Loaded, ...expected: string[]) =>
  waitFor(() => expect(outline(loaded)).toEqual(expected));

/** Every picture that shows has its bytes. */
async function pictures(canvas: Canvas, count: number): Promise<HTMLImageElement[]> {
  const text = await textOf(canvas);
  return waitFor(async () => {
    const found = [...text.querySelectorAll(".picture-frame img")] as HTMLImageElement[];
    await expect(found.filter((each) => each.complete && each.naturalWidth > 0)).toHaveLength(
      count,
    );
    return found;
  });
}

const small = (name: string, words = "beans, peas, chard"): File => new File([words], name);

// ---------------------------------------------------------------- how they look

const everyWidth = docOf(
  line("What stood where this summer, so that next year's plan starts from it."),
  picture(1, "fence.jpg", { shown: "small" }),
  line("A third of the text."),
  picture(2, "beans.jpg", { shown: "medium", caption: beans }),
  line("Two thirds, with a caption."),
  picture(3, "garden.jpg"),
  line("All of it."),
);

/** Small, medium and full: a third of the text, two thirds, and all of it. */
export const Widths = meta.story({
  ...pageWith(everyWidth),
  play: async ({ canvas }) => {
    const shown = await pictures(canvas, 3);
    const text = await textOf(canvas);
    const widths = shown.map((each) => Math.round((each.clientWidth / text.clientWidth) * 100));
    await expect(widths).toEqual([33, 67, 100]);
  },
});

/** On a phone. */
export const WidthsOnAPhone = meta.story({
  ...pageWith(everyWidth),
  globals: phone,
  play: async ({ canvas }) => {
    await pictures(canvas, 3);
    await expect(canvas.getByRole("button", { name: "More for fence.jpg" })).toBeVisible();
  },
});

const played = docOf(
  line("How the gate closes, and what it sounds like when it doesn't."),
  file(5, "gate.webm", 18_500_000),
  file(6, "creaking.ogg", 340_000),
  line("The old one is only there to save."),
  file(7, "gate-2019.mov", 48_000_000),
);
/** A video and a sound play over their lines. What the browser can't play has its line alone. */
async function plays(canvas: Canvas) {
  const text = await textOf(canvas);
  const video = await within(text).findByLabelText<HTMLVideoElement>("gate.webm");
  await waitFor(() => expect(video.videoWidth).toBe(640));
  await expect(video.paused).toBe(true);
  await expect(within(text).getByLabelText("creaking.ogg")).toBeVisible();
  await waitFor(() => expect(within(text).queryByLabelText("gate-2019.mov")).toBeNull());
  await expect(within(text).getByRole("link", { name: /^gate-2019.mov/ })).toBeVisible();
  return video;
}

export const VideoAndSound = meta.story({
  ...pageWith(played),
  play: async ({ canvas }) => {
    const video = await plays(canvas);
    video.muted = true;
    await video.play();
    await waitFor(() => expect(video.currentTime).toBeGreaterThan(0.2));
    video.pause();
    // At one place, however long it played.
    video.currentTime = 0.2;
    await waitFor(() => expect(video.seeking).toBe(false));
  },
});

/** On a phone. */
export const VideoAndSoundOnAPhone = meta.story({
  ...pageWith(played),
  globals: phone,
  play: async ({ canvas }) => {
    await plays(canvas);
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

const captioned = docOf(
  line("Along the fence:"),
  picture(2, "beans.jpg", { shown: "medium", caption: beans }),
  line("They were done by August."),
);

/** The caption is what a screen reader says for the picture. A click changes it, and Enter goes on below. */
export const WithACaption = meta.story({
  ...pageWith(captioned),
  play: async ({ canvas, loaded, userEvent }) => {
    await pictures(canvas, 1);
    await expect(canvas.getByRole("img", { name: beans })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: beans, description: /caption/ }));
    const field = await canvas.findByRole("textbox", { name: "Caption" });
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.clear(field);
    await userEvent.type(field, "Runner beans{Enter}");
    await userEvent.keyboard("Well, ");
    await becomes(
      loaded,
      "Along the fence:",
      "picture beans.jpg 1600×1200 medium: Runner beans",
      "Well, They were done by August.",
    );
    await expect(canvas.getByRole("img", { name: "Runner beans" })).toBeInTheDocument();
  },
});

/** While its caption is written. */
export const WritingACaption = meta.story({
  ...pageWith(captioned),
  play: async ({ canvas, userEvent }) => {
    await pictures(canvas, 1);
    await userEvent.click(canvas.getByRole("button", { name: beans, description: /caption/ }));
    await waitFor(() => expect(canvas.getByRole("textbox", { name: "Caption" })).toHaveFocus());
  },
});

/** Esc leaves a caption's field with what is written, and nothing else: no line comes under the picture. */
export const EscLeavesTheCaption = meta.story({
  ...pageWith(docOf(line("Along the fence:"), picture(2, "beans.jpg", { caption: beans }))),
  play: async ({ canvas, loaded, userEvent }) => {
    await pictures(canvas, 1);
    caretIn(await canvas.findByText("Along the fence:"), 5);
    await userEvent.click(canvas.getByRole("button", { name: beans, description: /caption/ }));
    const field = await canvas.findByRole("textbox", { name: "Caption" });
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.clear(field);
    await userEvent.type(field, "Runner beans{Escape}");
    await waitFor(() => expect(canvas.queryByRole("textbox", { name: "Caption" })).toBeNull());
    await becomes(loaded, "Along the fence:", "picture beans.jpg 1600×1200 full: Runner beans");
    // The caret is where it was.
    await userEvent.keyboard(" well");
    await becomes(
      loaded,
      "Along well the fence:",
      "picture beans.jpg 1600×1200 full: Runner beans",
    );
  },
});

/** Opens the caption's field and types over what is there, without a pause after it. */
async function typeACaption(canvas: Canvas, user: User, words: string) {
  await pictures(canvas, 1);
  await user.click(canvas.getByRole("button", { name: beans, description: /caption/ }));
  const field = await canvas.findByRole("textbox", { name: "Caption" });
  await waitFor(() => expect(field).toHaveFocus());
  await fireEvent.change(field, { target: { value: words } });
}

/** Back, by its keys, right after the last letter of a caption: the Page has all of it. */
export const LeftWhileWritingACaption = meta.story({
  ...pageWith(captioned),
  play: async ({ canvas, loaded, userEvent, ...context }) => {
    const { tanstackRouter } = context as unknown as { tanstackRouter: AnyRouter };
    await typeACaption(canvas, userEvent, "Runner beans, in July");
    await tanstackRouter.navigate({ to: "/settings" });
    await expect(await canvas.findByRole("heading", { level: 1 })).toHaveTextContent("Settings");
    await becomes(
      loaded,
      "Along the fence:",
      "picture beans.jpg 1600×1200 medium: Runner beans, in July",
      "They were done by August.",
    );
  },
});

/** A reload right after the last letter of a caption, without a connection: this device keeps all of it. */
export const ReloadedWhileWritingACaption = meta.story({
  ...pageWith(captioned),
  beforeEach: [
    pageWith(captioned).beforeEach,
    ({ loaded }: { loaded: Loaded }) =>
      startSendingKept((loaded.pageServers as SamplePageServers).of, () => {}),
    // What it leaves unsent is sent as it ends.
    ({ loaded }: { loaded: Loaded }) =>
      () => {
        serverOf(loaded, page.id).reachable = true;
      },
  ],
  play: async ({ canvas, loaded, userEvent }) => {
    await pictures(canvas, 1);
    serverOf(loaded, page.id).reachable = false;
    await typeACaption(canvas, userEvent, "Runner beans, before a reload");
    window.dispatchEvent(new Event("pagehide"));
    // At once, as the window is gone by then.
    await expect(Object.values(localStorage).join()).toContain("Runner beans, before a reload");
  },
});

async function showLarge(canvas: Canvas, user: User) {
  await pictures(canvas, 1);
  await user.click(canvas.getByRole("button", { name: beans, description: "Show large" }));
  const dialog = await screen.findByRole("dialog", { name: "beans.jpg" });
  const large = within(dialog).getByRole("img", { name: beans });
  await waitFor(() => expect(large.clientWidth).toBeGreaterThan(100));
  await expect(within(dialog).getByText(beans)).toBeVisible();
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  await expect(left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight).toBe(true);
}

/** A click on a picture shows it large, over the Page. */
export const ShownLarge = meta.story({
  ...pageWith(captioned),
  play: ({ canvas, userEvent }) => showLarge(canvas, userEvent),
});

/** On a phone, where it is wider than it can be in the Page. */
export const ShownLargeOnAPhone = meta.story({
  ...pageWith(captioned),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const { clientWidth } = await textOf(canvas);
    await showLarge(canvas, userEvent);
    const large = within(screen.getByRole("dialog")).getByRole("img", { name: beans });
    await expect(large.clientWidth).toBeGreaterThan(clientWidth);
  },
});

/** Esc closes it, and the Page is as it was. */
export const LargeAndBack = meta.story({
  ...pageWith(captioned),
  play: async ({ canvas, loaded, userEvent }) => {
    await showLarge(canvas, userEvent);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(
      canvas.getByRole("button", { name: beans, description: "Show large" }),
    ).toHaveFocus();
    await expect(outline(loaded)).toHaveLength(3);
  },
});

const withFiles = docOf(
  line("What the garden centre sent:"),
  file(4, "Seed order 2027.pdf", 348_000),
  file(
    5,
    "Everything we measured and wrote down from March to October, by bed and by week.ods",
    12_800_000,
  ),
  file(6, "notes.txt", 900),
);

/** A file is a line with its name and size. A PDF opens in the browser, any other file is saved. */
export const Files = meta.story({
  ...pageWith(withFiles),
  play: async ({ canvas }) => {
    const pdf = await canvas.findByRole("link", { name: /Seed order 2027\.pdf/ });
    await expect(pdf).toHaveAttribute("target", "_blank");
    await expect(pdf).toHaveAttribute(
      "href",
      `/attachments/${sampleId(4)}/Seed%20order%202027.pdf`,
    );
    await expect(pdf).toHaveTextContent("340 KB");
    const notes = canvas.getByRole("link", { name: /notes\.txt/ });
    await expect(notes).toHaveAttribute("download", "notes.txt");
    await expect(notes).toHaveAttribute("href", `/attachments/${sampleId(6)}/notes.txt?save`);
  },
});

/** On a phone. */
export const FilesOnAPhone = meta.story({
  ...pageWith(withFiles),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: /notes\.txt/ })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "More for notes.txt" })).toBeVisible();
  },
});

const onTheWay = docOf(
  line("From the walk this morning:"),
  picture(7, "gate.jpg", { shown: "medium" }),
  file(8, "Walk.mp4", 64_000_000),
  line("The gate needs a new hinge."),
);

async function isSending(canvas: Canvas) {
  await pictures(canvas, 1);
  const bar = await canvas.findByRole("progressbar", { name: "Sending gate.jpg" });
  await expect(bar).toHaveAttribute("aria-valuenow", "60");
  await waitFor(() => expect(bar).toBeVisible());
  await expect(await canvas.findByText("18,3 MB of 61,0 MB")).toBeVisible();
}

/** Being sent: they stand in the Page from the start, and a line shows how far they are. */
export const BeingSent = meta.story({
  ...pageWith(onTheWay, () => {
    halfSent(7, 0.6);
    halfSent(8, 0.3);
  }),
  play: ({ canvas }) => isSending(canvas),
});

/** On a phone. */
export const BeingSentOnAPhone = meta.story({
  ...pageWith(onTheWay, () => {
    halfSent(7, 0.6);
    halfSent(8, 0.3);
  }),
  globals: phone,
  play: ({ canvas }) => isSending(canvas),
});

/** What is sent within a second says nothing of it, so a small file doesn't flicker. */
export const SentInAMoment = meta.story({
  ...pageWith(docOf(line("From the walk this morning:"), file(8, "Walk.mp4", 64_000_000))),
  play: async ({ canvas }) => {
    await canvas.findByText("61,0 MB");
    halfSent(8, 0.3);
    const bar = await canvas.findByRole("progressbar", { hidden: true });
    await expect(canvas.getByText("61,0 MB")).toBeVisible();
    await expect(bar).not.toBeVisible();
    useSending.setState({ files: {}, notKept: {} });
    await waitFor(() => expect(canvas.queryByRole("progressbar", { hidden: true })).toBeNull());
    await expect(canvas.getByText("61,0 MB")).toBeVisible();
  },
});

const notSent = docOf(
  line("From the walk this morning:"),
  picture(7, "gate.jpg", { shown: "medium" }),
  file(8, "Walk.mp4", 64_000_000),
  line("And from the phone, which is still in the garden:"),
  picture(9, "hinge.jpg", { shown: "medium" }),
);
/** The first two wait on this device; the last one is on another, which says so by itself. */
function wait(server: SampleAttachmentServer) {
  halfSent(7, 0.6, { waits: true });
  halfSent(8, 0.3, { waits: true });
  server.stands.set(sampleId(9), "unsent");
}
const saysNotSent = async (canvas: Canvas) => {
  await waitFor(() => expect(canvas.getAllByText("Not sent yet")).toHaveLength(3));
  await pictures(canvas, 1);
};

/** Not sent: without a connection they wait, and go on by themselves. */
export const NotSent = meta.story({
  ...pageWith(notSent, wait),
  play: ({ canvas }) => saysNotSent(canvas),
});

/** On a phone. */
export const NotSentOnAPhone = meta.story({
  ...pageWith(notSent, wait),
  globals: phone,
  play: ({ canvas }) => saysNotSent(canvas),
});

const failed = docOf(
  line("From the walk this morning:"),
  picture(7, "gate.jpg", { shown: "medium" }),
  file(8, "Walk.mp4", 64_000_000),
  picture(9, "hinge.jpg", { shown: "small" }),
  file(10, "Everything we measured and wrote down in March.ods", 12_800_000),
);
function fail() {
  halfSent(7, 0.6, { trouble: "refused" });
  halfSent(8, 0.3, { trouble: "refused" });
  halfSent(9, 0, { trouble: "unreadable" });
  halfSent(10, 0, { trouble: "unreadable" });
}
const saysFailed = async (canvas: Canvas) => {
  await pictures(canvas, 2);
  await expect(canvas.getAllByText("Not sent")).toHaveLength(2);
  await expect(canvas.getAllByText("Not sent: the file changed or is gone")).toHaveLength(2);
  await expect(canvas.getAllByRole("button", { name: /^Try again/ })).toHaveLength(4);
};

/** Loom couldn't take them, or they changed on this device meanwhile: they say so, and can be tried again. */
export const NotSentByItself = meta.story({
  ...pageWith(failed, fail),
  play: ({ canvas }) => saysFailed(canvas),
});

/** On a phone. */
export const NotSentByItselfOnAPhone = meta.story({
  ...pageWith(failed, fail),
  globals: phone,
  play: ({ canvas }) => saysFailed(canvas),
});

const gone = docOf(
  line("Before the work started:"),
  picture(10, "kitchen.jpg", { shown: "medium", caption: "The kitchen, from the door" }),
  file(11, "Quote.pdf", 90_000),
  line("After it:"),
  picture(12, "kitchen-after.jpg", { shown: "small" }),
);
function lose(server: SampleAttachmentServer) {
  for (const number of [10, 11, 12]) server.stands.set(sampleId(number), "missing");
}
const saysMissing = async (canvas: Canvas) => {
  for (const name of ["kitchen.jpg", "Quote.pdf", "kitchen-after.jpg"]) {
    await expect(await canvas.findByText(`${name} is missing. No backup has it.`)).toBeVisible();
  }
};

/** Missing: gone from Loom's folder, and from every backup. The Page says what it was. */
export const Missing = meta.story({
  ...pageWith(gone, lose),
  play: ({ canvas }) => saysMissing(canvas),
});

/** On a phone. */
export const MissingOnAPhone = meta.story({
  ...pageWith(gone, lose),
  globals: phone,
  play: ({ canvas }) => saysMissing(canvas),
});

/** A file of this many bytes, which takes no memory to say so. */
function hugeFile(name: string): File {
  const huge = small(name);
  Object.defineProperty(huge, "size", { value: maxAttachmentBytes + 1 });
  return huge;
}

/** Puts the caret behind a line and picks these files for "/picture" or "/file". */
async function pickFor(kind: "picture" | "file", files: File[], canvas: Canvas, user: User) {
  const text = await textOf(canvas);
  const words = "The gate needs a new hinge.";
  caretIn(await within(text).findByText(words), words.length);
  await user.keyboard(`{Enter}/${kind}`);
  await user.click(await screen.findByRole("option", { name: new RegExp(kind, "i") }));
  await choose(text, files);
}
/** What the browser's own window would bring back. */
async function choose(text: HTMLElement, files: File[]) {
  const input = text.parentElement!.querySelector<HTMLInputElement>("input[type=file]")!;
  const data = new DataTransfer();
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await fireEvent.change(input, { target: {}, dataTransfer: data });
}

const bare = docOf(line("The gate needs a new hinge."));

async function refuses(canvas: Canvas, loaded: Loaded, user: User) {
  await pickFor("file", [hugeFile("Holiday.mp4")], canvas, user);
  // The toast comes up from below.
  const refusal = await screen.findByText("Holiday.mp4 is too large. The limit is 100 MB.");
  await waitFor(() => expect(refusal).toBeVisible());
  await becomes(loaded, "The gate needs a new hinge.", "");
}

/** Over 100 MB: Loom says so, and nothing is added. */
export const TooLarge = meta.story({
  ...pageWith(bare),
  play: ({ canvas, loaded, userEvent }) => refuses(canvas, loaded, userEvent),
});

/** On a phone. */
export const TooLargeOnAPhone = meta.story({
  ...pageWith(bare),
  globals: phone,
  play: ({ canvas, loaded, userEvent }) => refuses(canvas, loaded, userEvent),
});

/** Opens the menu of what stands under this name, as the pointer or a thumb does. */
async function openMenu(canvas: Canvas, user: User, name: string, by: "grip" | "corner") {
  if (by === "corner") {
    await user.click(await canvas.findByRole("button", { name: `More for ${name}` }));
  } else {
    const text = await textOf(canvas);
    const shown = await waitFor(() => {
      const found = text.querySelector(`[data-name="${name}"] :is(img, .file-line)`);
      if (!found) throw new Error(`${name} doesn't show`);
      return found;
    });
    if (shown.matches("img")) await pictures(canvas, 1);
    await user.hover(shown);
    const { left, top } = shown.getBoundingClientRect();
    await fireEvent.pointerMove(shown, { clientX: left + 20, clientY: top + 20 });
    await user.click(await canvas.findByRole("button", { name: "Move or change this block" }));
  }
  return within(await screen.findByRole("menu"));
}

/** Search found the name of a picture, which stands nowhere in the Page: the picture comes into sight. */
export const FoundByItsName = meta.story({
  ...pageWith(
    docOf(...longText.content!, picture(2, "IMG_4711.jpg", { shown: "small" }), line("End.")),
    () => showPassage(step.page(page.id), "img_4711"),
  ),
  play: async ({ canvas }) => {
    const [shown] = await pictures(canvas, 1);
    await waitFor(() => {
      const { top, bottom } = shown!.getBoundingClientRect();
      return expect(top > 0 && bottom < innerHeight).toBe(true);
    });
  },
});

/** Its menu: the widths, the caption and the download come before what every block has. */
export const Menu = meta.story({
  ...pageWith(captioned),
  play: async ({ canvas, userEvent }) => {
    const menu = await openMenu(canvas, userEvent, "beans.jpg", "grip");
    await expect(menu.getAllByRole("menuitem").map(({ textContent }) => textContent)).toEqual([
      "Width",
      "Change the caption",
      "Download",
      "Put in a card",
      "Duplicate",
      "Copy link",
      "Copy and sync",
      "Move to…",
      expect.stringMatching(/^Move up/),
      expect.stringMatching(/^Move down/),
      "Put beside the block above",
      "Ask Claude",
      "Delete",
    ]);
  },
});

/** The three widths, with the one it has marked. */
export const WidthMenu = meta.story({
  ...pageWith(captioned),
  play: async ({ canvas, userEvent }) => {
    await openMenu(canvas, userEvent, "beans.jpg", "grip");
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await expect(await screen.findByRole("menuitem", { name: "Small" })).toBeVisible();
    await expect(
      within(screen.getByRole("menuitem", { name: /Medium/ })).getByLabelText("Now"),
    ).toBeVisible();
  },
});

/** A file's menu: a PDF is opened or downloaded. */
export const AFilesMenu = meta.story({
  ...pageWith(withFiles),
  play: async ({ canvas, userEvent }) => {
    const menu = await openMenu(canvas, userEvent, "Seed order 2027.pdf", "grip");
    await expect(menu.getByRole("menuitem", { name: "Open" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Download" })).toBeVisible();
    await expect(menu.queryByRole("menuitem", { name: "Width" })).toBeNull();
  },
});

/** On a phone it opens from the picture's corner. */
export const MenuOnAPhone = meta.story({
  ...pageWith(captioned),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await pictures(canvas, 1);
    const menu = await openMenu(canvas, userEvent, "beans.jpg", "corner");
    await expect(menu.getByRole("menuitem", { name: "Download" })).toBeVisible();
  },
});

const besideThePicture = docOf(
  line("Along the fence:"),
  picture(2, "beans.jpg"),
  line("Done by August."),
);
/** Marks the block under this line, and opens "⠿" on it. */
async function panelBelow(canvas: Canvas, user: User, words: string) {
  caretIn(await canvas.findByText(words), 5);
  await user.keyboard("{Escape}{ArrowDown}");
  return openPanel(canvas, user, "This block");
}

async function movesSideBySide(panel: Canvas) {
  const [up, down] = ["Move up", /^Move down/].map((name) =>
    panel.getByRole("button", { name }).getBoundingClientRect(),
  );
  await expect([down!.top, down!.left]).toEqual([up!.top, up!.right]);
}

/** On a phone "⠿" has the same about a picture that is marked. */
export const APicturesPanel = meta.story({
  ...pageWith(besideThePicture),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await pictures(canvas, 1);
    const panel = await panelBelow(canvas, userEvent, "Along the fence:");
    const download = panel.getByRole("link", { name: "Download" });
    await expect(download).toHaveAttribute("download", "beans.jpg");
    const buttons = panel.getAllByRole("button");
    await expect(buttons.map(({ textContent }) => textContent)).toEqual([
      "Width",
      "Add a caption",
      "Move up",
      "Move down",
      "Put in a card",
      "Duplicate",
      "Copy link",
      "Copy and sync",
      "Move to…",
      "Ask Claude",
      "Delete",
    ]);
    for (const row of [download, ...buttons]) {
      await expect(row.getBoundingClientRect().height).toBe(48);
    }
    await movesSideBySide(panel);
  },
});

/** The widths stay open there, and the caption takes the panel's place. */
export const ChangedInThePanel = meta.story({
  ...pageWith(besideThePicture),
  globals: phone,
  play: async ({ canvas, loaded, userEvent }) => {
    const panel = await panelBelow(canvas, userEvent, "Along the fence:");
    const width = (name: string) => panel.getByRole("button", { name });
    await userEvent.click(width("Width"));
    await expect(width("Full")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(width("Small"));
    await expect(width("Small")).toHaveAttribute("aria-pressed", "true");
    await becomes(
      loaded,
      "Along the fence:",
      "picture beans.jpg 1600×1200 small",
      "Done by August.",
    );
    await userEvent.click(width("Back"));
    await userEvent.click(panel.getByRole("button", { name: "Add a caption" }));
    const field = await canvas.findByRole("textbox", { name: "Caption" });
    await waitFor(() => expect(field).toHaveFocus());
    await expect(canvas.queryByRole("group", { name: "This block" })).toBeNull();
    await userEvent.keyboard("Runner beans{Enter}");
    await becomes(
      loaded,
      "Along the fence:",
      "picture beans.jpg 1600×1200 small: Runner beans",
      "Done by August.",
    );
    await expect(await textOf(canvas)).toHaveFocus();
  },
});

/** The keyboard that comes up for a caption leaves its field in sight. */
export const ACaptionOverTheKeyboard = meta.story({
  ...pageWith(
    docOf(
      ...Array.from({ length: 6 }, () => line("Peas.")),
      picture(2, "beans.jpg"),
      line("Done."),
    ),
  ),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await pictures(canvas, 1);
    caretIn(await canvas.findByText("Done."), 5);
    await userEvent.keyboard("{Escape}{ArrowUp}");
    const panel = await openPanel(canvas, userEvent, "This block");
    await userEvent.click(panel.getByRole("button", { name: "Add a caption" }));
    const field = await canvas.findByRole("textbox", { name: "Caption" });
    await waitFor(() => expect(field).toHaveFocus());
    await globalThis.loomSetSize?.({ width: 360, height: 430 });
    if (!globalThis.loomSetSize) return;
    await waitFor(() => {
      const seen = canvas.getByRole("main").getBoundingClientRect();
      const { top, bottom } = field.getBoundingClientRect();
      void expect(window.innerHeight).toBe(430);
      void expect(top).toBeGreaterThanOrEqual(seen.top);
      void expect(bottom).toBeLessThanOrEqual(seen.bottom);
    });
  },
});

/** A PDF's panel: it is opened or downloaded, and moved as any block is. */
export const AFilesPanel = meta.story({
  ...pageWith(docOf(line("The order:"), file(1, "Seed order 2027.pdf", 48_200))),
  globals: phone,
  play: async ({ canvas, loaded, userEvent }) => {
    const panel = await panelBelow(canvas, userEvent, "The order:");
    await expect(panel.getByRole("link", { name: "Open" })).toHaveAttribute("target", "_blank");
    await expect(panel.getByRole("link", { name: "Download" })).toBeVisible();
    await expect(panel.queryByRole("button", { name: "Width" })).toBeNull();
    await movesSideBySide(panel);
    await userEvent.click(panel.getByRole("button", { name: "Move up" }));
    await becomes(loaded, "file Seed order 2027.pdf", "The order:");
    await expect(panel.getByRole("link", { name: "Open" })).toBeVisible();
  },
});

/** The menu's widths, and the caption it leads to. */
export const ChangedInTheMenu = meta.story({
  ...pageWith(docOf(line("Along the fence:"), picture(2, "beans.jpg"), line("Done by August."))),
  play: async ({ canvas, loaded, userEvent }) => {
    const menu = await openMenu(canvas, userEvent, "beans.jpg", "grip");
    await expect(menu.getByRole("menuitem", { name: "Width" })).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Small" }));
    await becomes(
      loaded,
      "Along the fence:",
      "picture beans.jpg 1600×1200 small",
      "Done by August.",
    );
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    const again = await openMenu(canvas, userEvent, "beans.jpg", "grip");
    await userEvent.click(again.getByRole("menuitem", { name: "Add a caption" }));
    const field = await canvas.findByRole("textbox", { name: "Caption" });
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.type(field, "Runner beans");
    await becomes(
      loaded,
      "Along the fence:",
      "picture beans.jpg 1600×1200 small: Runner beans",
      "Done by August.",
    );
    // Without words it is no caption.
    await userEvent.clear(field);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.queryByRole("textbox", { name: "Caption" })).toBeNull());
    await becomes(
      loaded,
      "Along the fence:",
      "picture beans.jpg 1600×1200 small",
      "Done by August.",
    );
  },
});

/** An edge is dragged: the picture goes from one width to the next. */
export const AnEdgeIsDragged = meta.story({
  ...pageWith(docOf(picture(2, "beans.jpg"), line("Done by August."))),
  play: async ({ canvas, loaded }) => {
    const [shown] = await pictures(canvas, 1);
    const frame = shown!.closest(".picture-frame")!;
    const { left, width, top } = frame.getBoundingClientRect();
    const edge = frame.querySelector<HTMLElement>("[data-edge=right]")!;
    // The pointer is not a real one, which could be held.
    edge.setPointerCapture = () => {};
    const at = (share: number) => ({ button: 0, clientX: left + width * share, clientY: top + 50 });
    await fireEvent.pointerDown(edge, at(1));
    await fireEvent.pointerMove(edge, at(0.72));
    await waitFor(() => expect(shown!.clientWidth / width).toBeCloseTo(2 / 3, 1));
    await fireEvent.pointerMove(edge, at(0.4));
    await waitFor(() => expect(shown!.clientWidth / width).toBeCloseTo(1 / 3, 1));
    await expect(outline(loaded)[0]).toBe("picture beans.jpg 1600×1200 full");
    await fireEvent.pointerUp(edge, at(0.4));
    await becomes(loaded, "picture beans.jpg 1600×1200 small", "Done by August.");
  },
});

// ---------------------------------------------------------------- how they get there

/** Pictures and files are picked for "/": they stand below the caret's line, and the caret goes on under them. */
export const Picked = meta.story({
  ...pageWith(bare),
  play: async ({ canvas, loaded, userEvent }) => {
    const seeds = small("seeds.csv");
    await pickFor("file", [seeds, small("plan.pdf", "%PDF")], canvas, userEvent);
    await becomes(loaded, "The gate needs a new hinge.", "file seeds.csv", "file plan.pdf", "");
    await userEvent.keyboard("Both are from March.");
    await becomes(
      loaded,
      "The gate needs a new hinge.",
      "file seeds.csv",
      "file plan.pdf",
      "Both are from March.",
    );
    const { arrived } = attachmentsOf(loaded);
    await waitFor(() => expect(arrived.size).toBe(2));
    const id = serverOf(loaded, page.id).doc.child(1).attrs["id"] as string;
    // By `printf 'beans, peas, chard' | sha256sum`.
    await expect(id).toMatch(/^[0-9a-f]{64}$/);
    await expect(await arrived.get(id)!.text()).toBe("beans, peas, chard");
  },
});

/** Opens a panel of the phone's bar. */
async function openPanel(canvas: Canvas, user: User, name: string) {
  await user.click(await canvas.findByRole("button", { name }));
  return within(await canvas.findByRole("group", { name }));
}

/** On a phone the bar over the keyboard has a button for them, and "+" lists both by themselves. */
export const PickedOnAPhone = meta.story({
  ...pageWith(bare),
  globals: phone,
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    const words = "The gate needs a new hinge.";
    caretIn(await within(text).findByText(words), words.length);
    await userEvent.click(await canvas.findByRole("button", { name: "Add a photo or a file" }));
    // The keyboard is there again once the phone's own window is shut.
    await expect(text).toHaveFocus();
    await choose(text, [await screenshot("hinge.png"), small("plan.pdf", "%PDF")]);
    await becomes(loaded, words, "picture hinge.png 320×200 full", "file plan.pdf", "");
    await userEvent.keyboard("Both from March.");
    const panel = await openPanel(canvas, userEvent, "Add a block");
    await userEvent.click(panel.getByRole("button", { name: "File" }));
    await expect(canvas.queryByRole("group", { name: "Add a block" })).toBeNull();
    // Nothing picked, nothing is there.
    await becomes(
      loaded,
      words,
      "picture hinge.png 320×200 full",
      "file plan.pdf",
      "Both from March.",
    );
    await choose(text, [small("seeds.csv")]);
    await becomes(
      loaded,
      words,
      "picture hinge.png 320×200 full",
      "file plan.pdf",
      "Both from March.",
      "file seeds.csv",
      "",
    );
  },
});

const has = async (of: Blob, words: string) =>
  new TextDecoder("latin1").decode(await of.arrayBuffer()).includes(words);
const isColour = {
  red: ([r, g, b]: number[]) => r! > 200 && g! < 60 && b! < 60,
  green: ([r, g, b]: number[]) => r! < 60 && g! > 90 && b! < 60,
  blue: ([r, g, b]: number[]) => r! < 60 && g! < 60 && b! > 200,
  yellow: ([r, g, b]: number[]) => r! > 200 && g! > 200 && b! < 60,
};

/**
 * A photo from a phone, 4000 × 3000 pixels: it is sent upright and 2560 pixels long,
 * and what it says about the place it was taken stays on the phone. A smaller one goes
 * as it is.
 */
export const APhonesPhoto = meta.story({
  ...pageWith(bare),
  globals: phone,
  play: async ({ canvas, loaded, userEvent }) => {
    const [photo, little] = [
      await phonePhoto("IMG_4711.jpg"),
      await phonePhoto("IMG_4712.jpg", 800),
    ];
    await expect(await has(photo, "Exif")).toBe(true);

    await pickFor("picture", [photo, little], canvas, userEvent);
    await waitFor(
      () =>
        expect(outline(loaded)).toEqual([
          "The gate needs a new hinge.",
          "picture IMG_4711.jpg 1920×2560 full",
          "picture IMG_4712.jpg 600×800 full",
          "",
        ]),
      { timeout: 15_000 },
    );
    const { arrived } = attachmentsOf(loaded);
    await waitFor(() => expect(arrived.size).toBe(2), { timeout: 15_000 });

    const [first, second] = [1, 2].map((at) =>
      arrived.get(serverOf(loaded, page.id).doc.child(at).attrs["id"] as string)!,
    );
    await expect(first!.size).toBeLessThan(photo.size);
    await expect(await has(first!, "Exif")).toBe(false);
    await expect(await second!.arrayBuffer()).toEqual(await little.arrayBuffer());
    const sent = await createImageBitmap(first!);
    await expect([sent.width, sent.height]).toEqual([1920, 2560]);
    const drawn = document.createElement("canvas");
    [drawn.width, drawn.height] = [sent.width, sent.height];
    const context = drawn.getContext("2d")!;
    context.drawImage(sent, 0, 0);
    const corners = [
      [50, 50],
      [1870, 50],
      [1870, 2510],
      [50, 2510],
    ];
    for (const [index, [x, y]] of corners.entries()) {
      const pixel = [...context.getImageData(x!, y!, 1, 1).data];
      const colour = photoCorners[index]!;
      await expect([colour, isColour[colour](pixel)]).toEqual([colour, true]);
    }
  },
});

/** A clipboard or a drag with these files. */
function carrying(files: File[], html = "", words = ""): DataTransfer {
  const data = new DataTransfer();
  for (const each of files) data.items.add(each);
  if (html) data.setData("text/html", html);
  if (words) data.setData("text/plain", words);
  return data;
}
async function paste(canvas: Canvas, data: DataTransfer) {
  const text = await textOf(canvas);
  const event = { clipboardData: data, bubbles: true, cancelable: true };
  await fireEvent(text, new ClipboardEvent("paste", event));
}

/** The browser's own event, with what is dragged. Answers whether the browser would go on with it. */
const drag = (type: "dragover" | "drop", on: Element, dataTransfer: DataTransfer, at = {}) =>
  on.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true, ...at }));

/** A small PNG, as a screenshot is in the clipboard. */
async function screenshot(name = "image.png"): Promise<File> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [320, 200];
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!)));
  return new File([blob], name, { type: "image/png" });
}

/** A picture in the clipboard is pasted as one. What a program copies as words stays words. */
export const Pasted = meta.story({
  ...pageWith(bare),
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    caretIn(await within(text).findByText("The gate needs a new hinge."), 8);
    await paste(canvas, carrying([await screenshot()]));
    await becomes(loaded, "The gate needs a new hinge.", "picture image.png 320×200 full", "");
    // A spreadsheet copies its cells, and a picture of them.
    await paste(canvas, carrying([await screenshot()], "<p>Beans, 12</p>", "Beans, 12"));
    await waitFor(() => expect(outline(loaded).join("\n")).toContain("Beans, 12"));
    await expect(outline(loaded).filter((each) => each.startsWith("picture"))).toHaveLength(1);
  },
});

/** From an item in a callout a picture goes under all of the callout, which stays whole. */
export const PastedInACalloutsList = meta.story({
  ...pageWith(docOf(callout("💡", "Bring:", bullets(["Seeds"], ["Twine"])), line("Then dig."))),
  play: async ({ canvas, loaded }) => {
    caretIn(await within(await textOf(canvas)).findByText("Seeds"), 5);
    await paste(canvas, carrying([await screenshot()]));
    await becomes(loaded, "Bring:SeedsTwine", "picture image.png 320×200 full", "Then dig.");
  },
});

/** Copied and pasted on, in a Page of Loom's, a picture and a file stay what they are. In a callout their names stand. */
export const PastedOn = meta.story({
  ...pageWith(
    docOf(
      picture(2, "beans.jpg", { shown: "small", caption: beans }),
      file(4, "Seed order.pdf"),
      line("Here:"),
    ),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    await pictures(canvas, 1);
    const text = await textOf(canvas);
    caretIn(within(text).getByText("Here:"), 5);
    await userEvent.keyboard("{Escape}{Shift>}{ArrowUp}{ArrowUp}{/Shift}");
    const data = new DataTransfer();
    const event = { clipboardData: data, bubbles: true, cancelable: true };
    await fireEvent(text, new ClipboardEvent("copy", event));
    await expect(data.getData("text/plain")).toBe(`${beans}\n\nSeed order.pdf\n\nHere:`);
    await userEvent.keyboard("{ArrowRight}");
    caretIn(within(text).getByText("Here:"), 5);
    await userEvent.keyboard("{Enter}");
    await paste(canvas, data);
    const both = [`picture beans.jpg 1600×1200 small: ${beans}`, "file Seed order.pdf", "Here:"];
    await waitFor(() => expect(outline(loaded).filter(Boolean)).toEqual([...both, ...both]));
    await userEvent.keyboard("{Enter}/callout{Enter}");
    await paste(canvas, data);
    await waitFor(() =>
      expect(outline(loaded).join("\n")).toContain(`${beans}Seed order.pdfHere:`),
    );
  },
});

/** Files over the text: a line shows between which blocks they land. Beside it, a drop does nothing. */
export const Dropped = meta.story({
  ...pageWith(docOf(heading(1, "March"), line("Seeds are in."), line("The gate is stuck."))),
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    const seeds = await within(text).findByText("Seeds are in.");
    const dataTransfer = carrying([small("seeds.csv")]);
    const { bottom, left } = seeds.getBoundingClientRect();
    const at = { clientX: left + 40, clientY: bottom + 2 };
    drag("dragover", seeds, dataTransfer, at);
    const landing = text.parentElement!.querySelector("[data-slot=file-landing]")!;
    await expect(landing).toBeVisible();
    await expect(Math.abs(landing.getBoundingClientRect().top - bottom)).toBeLessThan(8);
    drag("drop", seeds, dataTransfer, at);
    await expect(landing).not.toBeVisible();
    await becomes(loaded, "March", "Seeds are in.", "file seeds.csv", "The gate is stuck.");
    // On the title: refused, so the browser doesn't leave Loom to show the file.
    const title = canvas.getByRole("textbox", { name: "Page title" });
    await expect(drag("drop", title, dataTransfer)).toBe(false);
    await expect(outline(loaded)).toHaveLength(4);
  },
});

/** While files are over the text: the line where they would land. */
export const AboutToBeDropped = meta.story({
  ...pageWith(docOf(heading(1, "March"), line("Seeds are in."), line("The gate is stuck."))),
  play: async ({ canvas }) => {
    const text = await textOf(canvas);
    const seeds = await within(text).findByText("Seeds are in.");
    const { bottom, left } = seeds.getBoundingClientRect();
    const at = { clientX: left + 40, clientY: bottom + 2 };
    drag("dragover", seeds, carrying([small("seeds.csv")]), at);
    await expect(text.parentElement!.querySelector("[data-slot=file-landing]")).toBeVisible();
  },
});

/** A file that is being made ready: a quiet line says so where it will stand. */
export const BeingAdded = meta.story({
  ...pageWith(bare),
  play: async ({ canvas, userEvent }) => {
    const seeds = small("seeds.csv");
    seeds.arrayBuffer = () => new Promise(() => {});
    await pickFor("file", [seeds], canvas, userEvent);
    await waitFor(() => expect(canvas.getByText("Adding seeds.csv…")).toBeVisible());
  },
});

/** While a large photo is made ready its place is held, and the person writes on. */
export const StillBeingAdded = meta.story({
  ...pageWith(bare),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    const seeds = small("seeds.csv");
    const read = Promise.withResolvers<ArrayBuffer>();
    seeds.arrayBuffer = () => read.promise;
    await pickFor("file", [seeds], canvas, userEvent);
    await waitFor(() => expect(canvas.getByText("Adding seeds.csv…")).toBeVisible());
    caretIn(within(text).getByText("The gate needs a new hinge."), 0);
    await userEvent.keyboard("Today: ");
    read.resolve(new TextEncoder().encode("beans, peas, chard").buffer);
    await becomes(loaded, "Today: The gate needs a new hinge.", "file seeds.csv", "");
    await expect(canvas.queryByText("Adding seeds.csv…")).toBeNull();
    // The caret stayed where the person writes.
    await userEvent.keyboard("again: ");
    await waitFor(() =>
      expect(outline(loaded)[0]).toBe("Today: again: The gate needs a new hinge."),
    );
  },
});

/** Without a connection it stands in the Page all the same, says so, and goes once Loom is back. */
export const SentOnceThereIsAConnection = meta.story({
  ...pageWith(bare, (server) => {
    server.isGone = true;
  }),
  play: async ({ canvas, loaded, userEvent }) => {
    const server = attachmentsOf(loaded);
    useConnection.setState({ open: false });
    await pickFor("file", [small("seeds.csv")], canvas, userEvent);
    await expect(await canvas.findByText("Not sent yet")).toBeVisible();
    await expect(server.arrived.size).toBe(0);
    server.isGone = false;
    useConnection.setState({ open: true });
    await waitFor(() => expect(server.arrived.size).toBe(1));
    await expect(await canvas.findByRole("link", { name: /seeds\.csv/ })).toBeVisible();
  },
});

/** Loom's disk is full: the file says that it wasn't sent, and "Try again" sends it once there is room. */
export const TriedAgain = meta.story({
  ...pageWith(bare, (server) => {
    server.isFull = true;
  }),
  play: async ({ canvas, loaded, userEvent }) => {
    const server = attachmentsOf(loaded);
    await pickFor("file", [small("full.csv", "a full disk")], canvas, userEvent);
    await userEvent.click(
      await canvas.findByRole("button", { name: "Try again to send full.csv" }),
    );
    await expect(await canvas.findByText("Not sent")).toBeVisible();
    server.isFull = false;
    await userEvent.click(
      await canvas.findByRole("button", { name: "Try again to send full.csv" }),
    );
    await waitFor(() => expect(server.arrived.size).toBe(1));
    await expect(await canvas.findByRole("link", { name: /full\.csv/ })).toBeVisible();
  },
});

/** Taken out of the Page before it was sent, a file isn't sent. Undo brings it back, and sends it. */
export const RemovedBeforeItWasSent = meta.story({
  ...pageWith(bare, (server) => {
    server.isGone = true;
  }),
  play: async ({ canvas, loaded, userEvent }) => {
    const server = attachmentsOf(loaded);
    useConnection.setState({ open: false });
    await pickFor("file", [small("removed.csv", "taken out again")], canvas, userEvent);
    await expect(await canvas.findByText("Not sent yet")).toBeVisible();
    const menu = await openMenu(canvas, userEvent, "removed.csv", "grip");
    await userEvent.click(menu.getByRole("menuitem", { name: "Delete" }));
    await waitFor(() => expect(canvas.queryByText("removed.csv")).toBeNull());
    server.isGone = false;
    useConnection.setState({ open: true });
    // One in each lane, so what was in it before has had its turn.
    const others = [small("one.csv", "first"), small("two.csv", "second")];
    await pickFor("file", others, canvas, userEvent);
    await waitFor(() => expect(server.arrived.size).toBe(2));
    await userEvent.keyboard("{Control>}zzzzz{/Control}");
    await expect(await canvas.findByText("removed.csv")).toBeVisible();
    await waitFor(() => expect(server.arrived.size).toBe(3));
  },
});

/** Only two are sent at a time. Those that wait their turn behind them say the same. */
export const SeveralNotSent = meta.story({
  ...pageWith(bare, (server) => {
    server.isGone = true;
  }),
  play: async ({ canvas, loaded, userEvent }) => {
    const server = attachmentsOf(loaded);
    useConnection.setState({ open: false });
    const names = ["seeds.csv", "beds.csv", "water.csv"];
    await pickFor(
      "file",
      names.map((name) => small(name, name)),
      canvas,
      userEvent,
    );
    await waitFor(() => expect(canvas.getAllByText("Not sent yet")).toHaveLength(3));
    await expect(server.arrived.size).toBe(0);
  },
});

/** All of them go once Loom is back. */
export const SeveralSentAfterAll = SeveralNotSent.extend({
  play: async ({ canvas, loaded, userEvent }) => {
    await SeveralNotSent.input.play!({ canvas, loaded, userEvent } as never);
    const server = attachmentsOf(loaded);
    server.isGone = false;
    useConnection.setState({ open: true });
    await waitFor(() => expect(server.arrived.size).toBe(3));
    await waitFor(() => expect(canvas.queryByText("Not sent yet")).toBeNull());
  },
});

/** The names of what this device keeps of a story's files. */
const keptNames = async (...names: string[]) =>
  (await keptFiles()).map(({ name }) => name).filter((name) => names.includes(name));

/** What a Page is given without a connection is kept on this device until it is there. */
export const KeptUntilItIsSent = meta.story({
  ...pageWith(bare, (server) => {
    server.isGone = true;
  }),
  play: async ({ canvas, loaded, userEvent }) => {
    const server = attachmentsOf(loaded);
    useConnection.setState({ open: false });
    await pickFor("file", [small("kept.csv")], canvas, userEvent);
    await expect(await canvas.findByText("Not sent yet")).toBeVisible();
    await waitFor(async () => expect(await keptNames("kept.csv")).toEqual(["kept.csv"]));
    server.isGone = false;
    useConnection.setState({ open: true });
    await waitFor(() => expect(server.arrived.size).toBe(1));
    await waitFor(async () => expect(await keptNames("kept.csv")).toEqual([]));
  },
});

/** Out of the Page again, a file isn't kept any more, so nothing sends it later. Undo keeps it again. */
export const KeptWhileThePageShowsIt = meta.story({
  ...pageWith(bare, (server) => {
    server.isGone = true;
  }),
  play: async ({ canvas, userEvent }) => {
    useConnection.setState({ open: false });
    await pickFor("file", [small("mistake.csv", "by mistake")], canvas, userEvent);
    await waitFor(async () => expect(await keptNames("mistake.csv")).toEqual(["mistake.csv"]));
    const menu = await openMenu(canvas, userEvent, "mistake.csv", "grip");
    await userEvent.click(menu.getByRole("menuitem", { name: "Delete" }));
    await waitFor(async () => expect(await keptNames("mistake.csv")).toEqual([]));
    await userEvent.keyboard("{Control>}z{/Control}");
    await expect(await canvas.findByText("Not sent yet")).toBeVisible();
    await waitFor(async () => expect(await keptNames("mistake.csv")).toEqual(["mistake.csv"]));
  },
});

const noLongerThere = () => Promise.reject(new DOMException("It changed", "NotReadableError"));

/** A file that was changed or deleted since is sent from what this device kept of it. */
export const SentFromWhatIsKept = meta.story({
  ...pageWith(bare, (server) => {
    server.isGone = true;
  }),
  play: async ({ canvas, loaded, userEvent }) => {
    const server = attachmentsOf(loaded);
    useConnection.setState({ open: false });
    await pickFor("file", [small("moved.csv", "moved since")], canvas, userEvent);
    await waitFor(async () => expect(await keptNames("moved.csv")).toEqual(["moved.csv"]));
    const [sending] = Object.values(useSending.getState().files);
    Object.assign(sending!.file, { slice: () => ({ arrayBuffer: noLongerThere }) });
    server.isGone = false;
    useConnection.setState({ open: true });
    await waitFor(() => expect(server.arrived.size).toBe(1));
    await expect([...server.arrived.values()][0]!.size).toBe("moved since".length);
    await waitFor(async () => expect(await keptNames("moved.csv")).toEqual([]));
  },
});

/** What a window that is gone had left here, whose server is still out of reach. */
const leftHere = {
  ...pageWith(
    docOf(
      line("From the garden, before Loom was closed:"),
      picture(21, "gate.jpg", { shown: "small" }),
      file(22, "seeds.csv", 1000),
    ),
    (server) => {
      server.isGone = true;
      useConnection.setState({ open: false });
      for (const each of [21, 22]) server.stands.set(sampleId(each), "unsent");
    },
  ),
  loaders: [
    async () => {
      const photo = await gardenPhoto("gate.jpg");
      await keepFile({ id: sampleId(21), name: "gate.jpg", file: photo }, page.id);
      const seeds = { id: sampleId(22), name: "seeds.csv", file: small("seeds.csv") };
      await keepFile(seeds, page.id);
      return {};
    },
  ],
};

/** After a reload it is there again from this device, marked, until it is sent. */
export const NotSentAfterAReload = meta.story({
  ...leftHere,
  play: async ({ canvas, loaded }) => {
    const stop = sendKeptFiles(attachmentsOf(loaded));
    await waitFor(() => expect(canvas.getAllByText("Not sent yet")).toHaveLength(2));
    await pictures(canvas, 1);
    // Both marks are seen without scrolling.
    for (const mark of canvas.getAllByText("Not sent yet")) {
      await expect(mark.getBoundingClientRect().bottom).toBeLessThan(window.innerHeight);
    }
    // The picture's stays within it, however small it is, and clear of its menu.
    const figure = canvas.getByRole("figure");
    const mark = within(figure).getByRole("status").getBoundingClientRect();
    await expect(mark.right).toBeLessThanOrEqual(figure.getBoundingClientRect().right);
    const menu = within(figure).getByRole("button", { name: "More for gate.jpg" });
    await expect(mark.top).toBeGreaterThanOrEqual(menu.getBoundingClientRect().bottom);
    stop();
  },
});

/** On a phone. */
export const NotSentAfterAReloadOnAPhone = NotSentAfterAReload.extend({ globals: phone });

/** It goes on by itself then, once: another window that is sending one is waited for. */
export const SentAfterAReload = meta.story({
  ...leftHere,
  play: async ({ canvas, loaded }) => {
    const server = attachmentsOf(loaded);
    server.isGone = false;
    useConnection.setState({ open: true });
    const { promise: other, resolve: otherIsDone } = Promise.withResolvers<void>();
    void navigator.locks.request(`loom.attachment.${sampleId(21)}`, () => other);
    const stop = sendKeptFiles(server);
    await waitFor(() => expect([...server.arrived.keys()]).toEqual([sampleId(22)]));
    // The other window has sent it by now, so there is nothing more to send.
    server.stands.set(sampleId(21), "here");
    server.begin = async () => ({ have: 0, here: true });
    otherIsDone();
    await waitFor(async () => expect(await keptNames("gate.jpg", "seeds.csv")).toEqual([]));
    await expect(server.arrived.size).toBe(1);
    await waitFor(() => expect(canvas.queryByText("Not sent yet")).toBeNull());
    await pictures(canvas, 1);
    stop();
  },
});

/** This device has no room to keep it: Loom says to stay open until it is sent. */
export const NoRoomToKeepAFile = meta.story({
  ...pageWith(bare, (server) => {
    server.isGone = true;
  }),
  play: async ({ canvas, userEvent }) => {
    const full = spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("There is no room", "QuotaExceededError");
    });
    try {
      useConnection.setState({ open: false });
      await pickFor("file", [small("gate-film.mp4")], canvas, userEvent);
      await expect(await canvas.findByRole("alert")).toHaveTextContent(
        "This device has no room left to keep gate-film.mp4 until it's sent. Leave Loom open until it is reached again.",
      );
      await expect(await canvas.findByText("Not sent yet")).toBeVisible();
    } finally {
      full.mockRestore();
    }
  },
});

/** Once it is sent there is nothing more to say. */
export const NoRoomUntilAFileIsSent = NoRoomToKeepAFile.extend({
  play: async ({ canvas, loaded, userEvent }) => {
    await NoRoomToKeepAFile.input.play!({ canvas, loaded, userEvent } as never);
    attachmentsOf(loaded).isGone = false;
    useConnection.setState({ open: true });
    await waitFor(() => expect(canvas.queryByRole("alert")).toBeNull());
  },
});

/** On a phone. */
export const NoRoomToKeepAFileOnAPhone = NoRoomToKeepAFile.extend({ globals: phone });
