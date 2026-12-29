import type { MessageAttachment, Project, Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { garden, seedSidebar } from "../../.storybook/sidebar-data.ts";
import type { SampleAttachmentServer } from "../attachments/attachment-samples.ts";
import { gardenChats } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { pageIds, samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { projectsQuery } from "./projects-query.ts";

// The chats of a Project without a repository, in the frame: they have its Pages
// and the web, and no code to work on.

const { sowing, website, search } = gardenChats;
const started = fn(
  async (_input: { text: string; attachments?: MessageAttachment[] }) => sowing.session,
);

/** Garden with its chats; the repository it was given since, for the story that has one. */
const withChats = (repository: Partial<Project> = {}) =>
  seeded((queryClient: QueryClient) => {
    queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (all) => [
      ...all!,
      { ...garden, ...repository },
    ]);
    queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (all) => [
      ...all!,
      ...Object.values(gardenChats).map(({ session }) => session),
    ]);
    queryClient.setMutationDefaults(orpc.session.create.mutationKey(), { mutationFn: started });
  });

function resetComposers() {
  useComposerStore.setState(useComposerStore.getInitialState());
}

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: [
    seeded(seedSidebar),
    () => {
      started.mockClear();
      resetComposers();
      return resetComposers;
    },
  ],
});

type Canvas = ReturnType<typeof within>;
const mainOf = async (canvas: Canvas) => within(await canvas.findByRole("main"));
const body = () => within(document.body);
const chipsIn = (form: HTMLElement) =>
  within(form)
    .queryAllByRole("button", { name: /^Remove / })
    .map((button) => button.getAttribute("aria-label")!.replace("Remove ", ""));

/** Files dragged from the person's computer onto an element. */
function dropFiles(target: Element, ...files: File[]) {
  const dataTransfer = new DataTransfer();
  for (const file of files) dataTransfer.items.add(file);
  for (const type of ["dragenter", "dragover", "drop"]) {
    target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
  }
}

/** Its page has the message box and its chats, which are in the tree too. */
export const ItsPageWithChats = meta.story({
  ...appAt("/projects/garden"),
  beforeEach: withChats(),
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByRole("form", { name: "Start a Chat" })).toBeVisible();
    const chats = within(main.getByRole("list", { name: "Chats" }));
    await expect(chats.getAllByRole("link")).toHaveLength(3);
    await expect(main.queryByRole("button", { name: "New Workspace" })).toBeNull();
    // It has what it needs to go on; its "…" still offers a repository.
    await expect(main.queryByRole("button", { name: "Add a repository…" })).toBeNull();
    const tree = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    const inGarden = within(tree.getByRole("list", { name: "In Garden" }));
    await expect(inGarden.getByRole("link", { name: /What can I sow in March/ })).toBeVisible();
    await expect(inGarden.queryByRole("link", { name: "Code" })).toBeNull();
  },
});

/** Its page on a phone. */
export const ItsPageWithChatsOnAPhone = meta.story({
  ...appAt("/projects/garden"),
  globals: { viewport: { value: "phone" } },
  beforeEach: withChats(),
  play: async ({ canvas, canvasElement }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByRole("list", { name: "Chats" })).toBeVisible();
    const root = canvasElement.ownerDocument.documentElement;
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  },
});

/** A chat of it is a chat like any other, with the files that went with a message. */
export const OneOfItsChats = meta.story({
  ...appAt(`/projects/garden/chats/${sowing.session.id}`),
  beforeEach: withChats(),
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    const transcript = within(await main.findByRole("log", { name: "Transcript" }));
    const files = within(await transcript.findByRole("list", { name: "Files" }));
    await expect(files.getByRole("link", { name: /^seeds\.csv/ })).toBeVisible();
    await expect(files.getByRole("link", { name: /^bed-rules\.pdf/ })).toBeVisible();
    await expect(main.getByRole("form", { name: "Send a message" })).toBeVisible();
    await expect(main.queryByText(/can't open its files/)).toBeNull();
  },
});

/** Before it opens a website, Claude asks, with the whole address: words can leave in one. */
export const BeforeAWebsite = meta.story({
  ...appAt(`/projects/garden/chats/${website.session.id}`),
  beforeEach: withChats(),
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    const card = within(await main.findByRole("region", { name: "Approval" }));
    await expect(card.getByText("Open this website?")).toBeVisible();
    await expect(card.getByText(/^https:\/\/example\.com\/.*crop=broad-beans$/)).toBeVisible();
    await expect(card.getByRole("button", { name: "Allow for this Session" })).toBeEnabled();
  },
});

/** The same on a phone: the address wraps. */
export const BeforeAWebsiteOnAPhone = meta.story({
  ...appAt(`/projects/garden/chats/${website.session.id}`),
  globals: { viewport: { value: "phone" } },
  beforeEach: withChats(),
  play: async ({ canvas, canvasElement }) => {
    const main = await mainOf(canvas);
    const card = within(await main.findByRole("region", { name: "Approval" }));
    await expect(card.getByText(/crop=broad-beans$/)).toBeVisible();
    const root = canvasElement.ownerDocument.documentElement;
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  },
});

/** Before it searches the web, with the words it would send. */
export const BeforeASearch = meta.story({
  ...appAt(`/projects/garden/chats/${search.session.id}`),
  beforeEach: withChats(),
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    const card = within(await main.findByRole("region", { name: "Approval" }));
    await expect(card.getByText("Search the web for this?")).toBeVisible();
    await expect(card.getByText("heirloom broad bean seeds small growers")).toBeVisible();
  },
});

/** Files dropped on the message box, of any kind. What isn't added says why, such as the 21st. */
export const FilesForANewChat = meta.story({
  ...appAt("/projects/garden/chats/new"),
  beforeEach: withChats(),
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByText("In Garden, with its Pages and the web.")).toBeVisible();
    const form = main.getByRole("form", { name: "Start a Chat" });
    const message = within(form).getByRole("textbox", { name: "Message" });
    dropFiles(
      message,
      new File(["kale,12"], "seeds.csv", { type: "text/csv" }),
      new File(["%PDF-1.7\n"], "bed-rules.pdf", { type: "application/pdf" }),
      new File([new Uint8Array([80, 75, 3, 4, 0, 0])], "plan.docx"),
    );
    const added = ["seeds.csv", "bed-rules.pdf", "plan.docx"];
    await waitFor(() => expect(chipsIn(form)).toEqual(added));
    const pages = Array.from({ length: 18 }, (_, at) => new File([`Page ${at}`], `${at + 4}.txt`));
    dropFiles(message, ...pages);
    await waitFor(() => expect(chipsIn(form)).toHaveLength(20));
    const refusal = await body().findByText("21.txt wasn't added: a message takes 20 files.");
    await waitFor(() => expect(refusal).toBeVisible());
    // It leaves the message box free, Send included.
    const box = form.getBoundingClientRect();
    await waitFor(() => expect(refusal.getBoundingClientRect().bottom).toBeLessThan(box.top));
  },
});

/** What the chat that opens starts with, so that it shows the message that was sent. */
const asked = "What can I sow in March, from what I have left?";

/** A file goes with the message once Loom has it. */
export const SendingFiles = meta.story({
  ...appAt("/projects/garden/chats/new"),
  beforeEach: withChats(),
  play: async ({ canvas, loaded, userEvent }) => {
    const main = await mainOf(canvas);
    const form = await main.findByRole("form", { name: "Start a Chat" });
    const message = within(form).getByRole("textbox", { name: "Message" });
    dropFiles(
      message,
      new File(["kale,12"], "seeds.csv", { type: "text/csv" }),
      new File(["%PDF-1.7\n"], "bed-rules.pdf", { type: "application/pdf" }),
    );
    await waitFor(() => expect(chipsIn(form)).toHaveLength(2));
    await userEvent.type(message, `${asked}{Enter}`);
    await waitFor(() => expect(started).toHaveBeenCalledOnce());
    await expect(started.mock.calls[0]![0]).toMatchObject({
      projectId: "garden",
      text: asked,
      attachments: [{ name: "seeds.csv" }, { name: "bed-rules.pdf" }],
    });
    const [{ attachments = [] }] = started.mock.calls[0]!;
    const { arrived } = loaded.attachments as SampleAttachmentServer;
    await expect(await arrived.get(attachments[0]!.id)?.text()).toBe("kale,12");
    const transcript = within(await main.findByRole("log", { name: "Transcript" }));
    await expect(await transcript.findByText(asked)).toBeVisible();
  },
});

/** "@" lists Pages alone, as such a chat opens no files. */
export const MentioningAPage = meta.story({
  ...appAt("/projects/garden/chats/new"),
  beforeEach: [
    withChats(),
    seeded((queryClient: QueryClient) => {
      queryClient.setQueryData(pagesQuery.queryKey, [
        samplePage(pageIds.plan, "Seeds I have left", 5, { projectId: garden.id, icon: "🌱" }),
        samplePage(pageIds.workspace, "Reading list", 50),
      ]);
    }),
  ],
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    const form = await main.findByRole("form", { name: "Start a Chat" });
    const message = within(form).getByRole("textbox", { name: "Message" });
    await userEvent.type(message, "Read @zebra");
    await expect(await within(form).findByText("No Page has this in its name.")).toBeVisible();
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}");
    const list = within(await within(form).findByRole("listbox", { name: "Mention a Page" }));
    await expect(list.getAllByRole("option").map(({ textContent }) => textContent)).toEqual([
      "🌱Seeds I have left",
      "Reading listloom-reimagined",
    ]);
  },
});

/** The Project has a repository now: a chat from before says that it can't open it, and where to go. */
export const OlderThanTheRepository = meta.story({
  ...appAt(`/projects/garden/chats/${sowing.session.id}`),
  beforeEach: withChats({ path: "/home/ada/code/garden-planner", baseBranch: "main" }),
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByText(/can't open its files/)).toBeVisible();
    await expect(main.getByRole("link", { name: "Start a new chat" })).toHaveAttribute(
      "href",
      "/projects/garden/chats/new",
    );
  },
});
