import type { Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { wroteAsHtmlToo, wroteToClipboard } from "../../.storybook/link-story.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, ids, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { allProjectsChats } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { monacoReady, peekMonaco } from "../code/monaco.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { doneWorkspace, seedSampleWorkspace } from "../workspaces/workspace-samples.ts";

// "Copy link" for what a Page can link to besides Pages: in the "…" of a Workspace and
// of a chat, and in Code for a file and for the lines selected in it. What a Page makes
// of it is in pages/links-to-work.stories.tsx.

const chat = chats[1] as Session;

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  // A file first suspends while Monaco loads.
  loaders: [async () => void (await monacoReady())],
  beforeEach: seeded((queryClient: QueryClient) => {
    const undo = seedSidebar(queryClient);
    seedCheckoutFiles(queryClient, { projectId: "loom" });
    return undo;
  }),
});
const phone = { viewport: { value: "phone" } };
/** Radix hides the page behind an open menu from screen readers and keeps the focus in the menu. */
const underAMenu = {
  a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
};

type Canvas = ReturnType<typeof within>;
const at = (path: string) => window.location.origin + path;
const inTheMenu = async (name: string) =>
  userEvent.click(await screen.findByRole("menuitem", { name }));
const told = async () => waitFor(() => expect(screen.getByText("Link copied")).toBeVisible());

/** In the "…" of a Workspace. */
export const OfAWorkspace = meta.story({
  ...appAt(`/projects/loom/workspaces/${doneWorkspace.id}`),
  beforeEach: seeded((queryClient) => seedSampleWorkspace(queryClient, doneWorkspace)),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("log", { name: "Transcript" })).toBeVisible();
    const wrote = await wroteToClipboard(async () => {
      await userEvent.click(await canvas.findByRole("button", { name: "Workspace actions" }));
      await inTheMenu("Copy link");
    });
    await expect(wrote).toBe(at(`/projects/loom/workspaces/${doneWorkspace.id}`));
    await told();
  },
});

/** In the "…" of a chat. */
export const OfAChat = meta.story({
  ...appAt(`/projects/loom/chats/${chat.id}`),
  play: async ({ canvas }) => {
    const wrote = await wroteToClipboard(async () => {
      await userEvent.click(await canvas.findByRole("button", { name: "Chat actions" }));
      await inTheMenu("Copy link");
    });
    await expect(wrote).toBe(at(`/projects/loom/chats/${chat.id}`));
    await told();
  },
});

const { session: across } = allProjectsChats.west;
/** In the "…" of a chat across all Projects, whose address names none. */
export const OfAChatAcrossAllProjects = meta.story({
  ...appAt(`/chats/${across.id}`),
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(sessionsQuery.queryKey, (all: Session[] = []) => [...all, across]),
  ),
  play: async ({ canvas }) => {
    const wrote = await wroteToClipboard(async () => {
      await userEvent.click(await canvas.findByRole("button", { name: "Chat actions" }));
      await inTheMenu("Copy link");
    });
    await expect(wrote).toBe(at(`/chats/${across.id}`));
    await told();
  },
});

const code = `/projects/loom/workspaces/${ids.idle}/code`;
const theFile = appAt(`${code}?tab=file:src/count-lines.ts`);
const tabOf = async (canvas: Canvas, name: string) =>
  within(await canvas.findByRole("tab", { name })).getByText(name);

/** The editor of this file, once it is there. */
const editorOf = (name: string) =>
  waitFor(() => {
    const editor = peekMonaco()
      ?.editor.getEditors()
      .find((each) => each.getModel()?.uri.path.endsWith(name));
    expect(editor).toBeDefined();
    return editor!;
  });

/** In the menu of a file's tab. */
export const OfAFile = meta.story({
  ...theFile,
  play: async ({ canvas }) => {
    const { text, html } = await wroteAsHtmlToo(async () => {
      await userEvent.pointer({
        keys: "[MouseRight]",
        target: await tabOf(canvas, "count-lines.ts"),
      });
      await inTheMenu("Copy link");
    });
    await expect(text).toBe(at(`${code}?tab=file%3Asrc%2Fcount-lines.ts`));
    await expect(html).toBeNull();
    await told();
  },
});

/** In the menu of the editor, for the selected lines. What they say goes along, to find them by once they have moved. */
export const OfSelectedLines = meta.story({
  ...theFile,
  play: async ({ canvas }) => {
    await tabOf(canvas, "count-lines.ts");
    const editor = await editorOf("count-lines.ts");
    editor.focus();
    editor.setSelection({ startLineNumber: 4, startColumn: 3, endLineNumber: 5, endColumn: 9 });
    const { text, html } = await wroteAsHtmlToo(async () => {
      await editor.getAction("loom.copyLinkToSelection")!.run();
    });
    await expect(text).toBe(at(`${code}?tab=file%3Asrc%2Fcount-lines.ts&lines=L4-L5`));
    const link = new DOMParser().parseFromString(html!, "text/html").querySelector("a")!;
    await expect({ ...link.dataset }).toEqual({
      project: "loom",
      file: "src/count-lines.ts",
      lines: "L4-L5",
      words: editor.getModel()!.getLinesContent().slice(3, 5).join("\n"),
    });
    await expect(link.textContent).toBe("count-lines.ts:4–5");
    await told();
  },
});

/** On a phone the file's "…" has both, the lines once some are selected. */
export const OfAFileOnAPhone = meta.story({
  ...theFile,
  parameters: { ...theFile.parameters, ...underAMenu },
  globals: phone,
  play: async ({ canvas }) => {
    const editor = await editorOf("count-lines.ts");
    const openMenu = async () =>
      userEvent.click(await canvas.findByRole("button", { name: "File menu" }));
    const wrote = await wroteToClipboard(async () => {
      await openMenu();
      await expect(screen.queryByRole("menuitem", { name: /selected/ })).toBeNull();
      await inTheMenu("Copy link");
    });
    await expect(wrote).toBe(at(`${code}?tab=file%3Asrc%2Fcount-lines.ts`));
    editor.setSelection({ startLineNumber: 4, startColumn: 1, endLineNumber: 4, endColumn: 9 });
    const { text } = await wroteAsHtmlToo(async () => {
      await openMenu();
      await inTheMenu("Copy link to the selected lines");
    });
    await expect(text).toBe(at(`${code}?tab=file%3Asrc%2Fcount-lines.ts&lines=L4`));
    await openMenu();
    await expect(
      await screen.findByRole("menuitem", { name: "Copy link to the selected lines" }),
    ).toBeVisible();
  },
});

/** A link with lines opens the file there; a Markdown file as its source, whose lines they are. */
export const LinesOfAMarkdownFile = meta.story({
  ...appAt(`${code}?tab=markdown:README.md&lines=L3`),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("button", { name: "Source" })).toBePressed();
    const editor = await editorOf("README.md");
    await waitFor(() => expect(canvasElement.querySelectorAll(".bg-chosen.cdr")).toHaveLength(1));
    await expect(editor.getPosition()!.lineNumber).toBe(3);
  },
});

/** The same on a phone. */
export const LinesOfAMarkdownFileOnAPhone = LinesOfAMarkdownFile.extend({ globals: phone });
