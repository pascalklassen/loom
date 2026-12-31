import type { Page } from "@loom/contract";
import { textKeys } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { writtenIn } from "../../.storybook/message-box.ts";
import preview from "../../.storybook/preview.tsx";
import { garden, ids, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { beansGone, everything } from "../../.storybook/trash-data.ts";
import { file, sampleId } from "../attachments/attachment-samples.ts";
import { allProjectsChats, sampleLongChat, sampleSessions } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import {
  code,
  docOf,
  line,
  longText,
  samplePage,
  SamplePageServer,
  type SamplePageServers,
} from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { useRecent } from "../shell/recent-things.ts";
import { step } from "../shell/trail.ts";
import type { SampleSearchServer } from "./search-samples.ts";

// Search (Mod+K) in the whole app, over the sidebar's sample things and these Pages.
// The matching and the order are the server's own (search-samples.ts).

const id = (last: number) => `9d000000-0000-4000-8000-${`${last}`.padStart(12, "0")}`;
const plan = samplePage(id(1), "Garden plan", 30, { icon: "🌱" });
const pergola = samplePage(id(2), "What the pergola costs", 60 * 24);
const weeks = samplePage(id(3), "Week by week", 60 * 5);
const colours = samplePage(id(4), "The palette before this one", 60 * 50, {
  workspaceId: ids.closed,
});
const docsPage = samplePage(id(5), "Pergola, in the docs", 10, { projectId: "docs" });
const palette = samplePage(id(6), "A palette for the docs", 60 * 90, { projectId: "docs" });
const pages: Page[] = [plan, pergola, weeks, colours, docsPage, palette];

const texts: [string, string][] = [
  [
    textKeys.page(weeks.id),
    "Beans need something to climb, so they stand behind the peas.\nThe carpenter comes on Friday to look at where the pergola goes, and brings the oak.\nWhat was left of the compost went on the squash.",
  ],
  [textKeys.page(colours.id), "A warm grey, for the wall behind the pergola."],
  [
    textKeys.chat(sampleLongChat.session.id),
    "Set the posts first. The pergola needs four of them, and concrete that has had two days.",
  ],
];

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: ({ loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    const undo = seedSidebar(queryClient);
    queryClient.setQueryData(pagesQuery.queryKey, pages);
    queryClient.setQueryData(sessionsQuery.queryKey, (sessions) => [
      ...(sessions ?? []),
      sampleLongChat.session,
    ]);
    for (const [key, text] of texts) searchOf(loaded).texts.set(key, text);
    const written = loaded.pageServers as SamplePageServers;
    written.put(plan.id, new SamplePageServer(plan.title, docOf(line("Beans by the fence."))));
    written.put(weeks.id, new SamplePageServer(weeks.title, weekByWeek));
    return undo;
  },
});

/** The sample Trash, where one Page says something of a pergola. */
function withADeletedPergola({ loaded }: { loaded: Record<string, unknown> }) {
  const queryClient = loaded.queryClient as QueryClient;
  queryClient.setQueryData(projectsQuery.queryKey, (projects) => [...(projects ?? []), garden]);
  queryClient.setQueryData(trashQuery.queryKey, everything);
  searchOf(loaded).texts.set(textKeys.page(beansGone.id), "They climb up the pergola.");
}

const searchOf = (loaded: Record<string, unknown>) => loaded.search as SampleSearchServer;

/** Its passage is far below what fits. */
const weekByWeek = docOf(
  ...longText.content!.slice(0, 30),
  line("The carpenter comes on Friday to look at where the pergola goes, and brings the oak."),
  ...longText.content!.slice(30),
);

const slow = { timeout: 5000 };
const mod = () => (detectPlatform() === "mac" ? "Meta" : "Control");

/** Opens Search with Mod+K once the page shows. */
async function openSearch(name = "Search", breadcrumb = "Breadcrumb") {
  await within(document.body).findByRole("main", {}, slow);
  await screen.findByRole("navigation", { name: breadcrumb }, slow);
  await userEvent.keyboard(`{${mod()}>}k{/${mod()}}`);
  return within(await screen.findByRole("dialog", { name }));
}

type Box = Awaited<ReturnType<typeof openSearch>>;

/** Every line's text, from the top, once they answer what is typed. */
async function lines(box: Box): Promise<string[]> {
  const list = box.getByRole("listbox");
  await waitFor(() => expect(list).toHaveAttribute("aria-busy", "false"));
  return box.queryAllByRole("option").map((option) => option.textContent ?? "");
}

/** The words that are marked on the page. */
const marked = () =>
  [...(CSS.highlights.get("found") ?? [])].map((range) => (range as Range).toString());

/** Which of a text's parts are marked in a line of the list. */
const markedIn = (option: HTMLElement) =>
  [...option.querySelectorAll("mark")].map((mark) => mark.textContent);

const theLast = [
  step.page(plan.id),
  step.workspace(ids.idle),
  step.chat(sampleSessions[1]!.id),
  step.project("docs"),
  step.page(weeks.id),
  step.workspace(ids.needsYou),
  step.code({ projectId: "loom", workspaceId: ids.idle }),
  step.project("dotfiles"),
  step.chat(sampleSessions[0]!.id),
  step.page(pergola.id),
];

/**
 * Before anything is typed: the last eight things opened, without the one that is
 * open, so Mod+K, Enter goes back to the one before.
 */
export const BeforeTyping = meta.story({
  ...appAt(`/pages/${plan.id}`),
  beforeEach: () => {
    useRecent.setState({ keys: theLast });
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(
      plan.title,
    );
    const box = await openSearch();
    await expect(await lines(box)).toEqual([
      "Rename the Chat pageloom-reimagined",
      "Explain the live streamloom-reimagined",
      "loom-docsProject",
      "Week by weekloom-reimagined",
      "Rewrite the READMEloom-reimagined",
      expect.stringMatching(/^Code.*loom-reimagined$/),
      "dotfilesProject",
      "Tidy the READMEloom-reimagined",
    ]);
    await expect(box.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
  },
});

/** What a closed Workspace holds says so here too, and so does the Workspace. */
export const OpenedInAClosedWorkspace = meta.story({
  ...appAt("/"),
  beforeEach: () => {
    useRecent.setState({
      keys: [step.page(colours.id), step.workspace(ids.closed), step.page(plan.id)],
    });
  },
  play: async () => {
    const box = await openSearch();
    await expect(await lines(box)).toEqual([
      "The palette before this oneloom-reimagined· Closed",
      "Try a new paletteloom-reimagined· Closed",
      "🌱Garden planloom-reimagined",
    ]);
  },
});

/** Mod+K, Enter goes back to what was open before, and again to the one after. */
export const BackToTheLast = meta.story({
  ...appAt(`/pages/${plan.id}`),
  beforeEach: () => {
    useRecent.setState({ keys: theLast });
  },
  play: async ({ canvas }) => {
    await openSearch();
    await userEvent.keyboard("{Enter}");
    await expect(
      await canvas.findByRole("heading", { name: "Rename the Chat page", level: 1 }),
    ).toBeVisible();
    await openSearch();
    await userEvent.keyboard("{Enter}");
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(
      plan.title,
    );
  },
});

/** Loom opened here for the first time: nothing to go back to yet. */
export const NothingOpenedYet = meta.story({
  ...appAt("/"),
  play: async () => {
    const box = await openSearch();
    await expect(box.getByRole("status")).toHaveTextContent(
      "Finds Projects, Workspaces, Pages, chats, files and commands.",
    );
  },
});

/**
 * Names first, the Project the person is in before the others; then Pages by their
 * text, then chats by theirs, each with the words around the match.
 */
export const NamesAndText = meta.story({
  ...appAt("/projects/loom"),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("pergola");
    await expect(await lines(box)).toEqual([
      "What the pergola costsloom-reimagined",
      "Pergola, in the docsloom-docs",
      "Week by weekloom-reimagined…to look at where the pergola goes, and brings the oak.",
      "The palette before this oneloom-reimagined· Closed…the wall behind the pergola.",
      "Plan the kitchen gardenloom-reimaginedSet the posts first. The pergola needs four of them, and concrete that has had two days.",
    ]);
    await expect(box.getAllByRole("option").map(markedIn)).toEqual([
      ["pergola"],
      ["Pergola"],
      ["pergola"],
      ["pergola"],
      ["pergola"],
    ]);
  },
});

/** A slip in a name still finds it, below what has the word as typed. */
export const ATypo = meta.story({
  ...appAt("/projects/loom"),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("gardne plan");
    await expect(await lines(box)).toEqual([
      "🌱Garden planloom-reimagined",
      "Plan the kitchen gardenloom-reimagined",
    ]);
  },
});

/** What a closed Workspace holds stays to be found, below what else matches as well. */
export const InAClosedWorkspace = meta.story({
  ...appAt("/projects/loom"),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("palette");
    await expect(await lines(box)).toEqual([
      "A palette for the docsloom-docs",
      "The palette before this oneloom-reimagined· Closed",
      "Try a new paletteloom-reimagined· Closed",
    ]);
  },
});

/** What was deleted and matches is one quiet last line, below what a closed Workspace holds. */
export const InTheTrash = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withADeletedPergola,
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("pergola");
    await expect((await lines(box)).at(-1)).toBe("1 more in the Trash");
  },
});

/** That line opens the Trash with only those. */
export const OpeningTheTrash = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withADeletedPergola,
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("pergola");
    await lines(box);
    await userEvent.click(box.getByRole("option", { name: "1 more in the Trash" }));
    const list = within(await canvas.findByRole("list", { name: "Deleted" }));
    await expect(list.getAllByRole("listitem")).toHaveLength(1);
    await expect(list.getByText("Beans")).toBeVisible();
  },
});

/** Only the Trash has it: the line says so, below the new Page. */
export const OnlyInTheTrash = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: withADeletedPergola,
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("greenhouse");
    await expect(await lines(box)).toEqual([
      "New Page “greenhouse”loom-reimagined",
      "Ask Claude “greenhouse”All Projects",
      "1 in the Trash",
    ]);
  },
});

/** Nothing of that name: a Page can be made with it, in the Project the person is in, or Claude asked. */
export const NothingFound = meta.story({
  ...appAt("/projects/docs"),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("Winter reading");
    await expect(await lines(box)).toEqual([
      "New Page “Winter reading”loom-docs",
      "Ask Claude “Winter reading”All Projects",
    ]);
    await expect(box.getByRole("status")).toHaveTextContent("Nothing found for “Winter reading”.");
  },
});

/** Claude is asked from Home's message box, across all Projects; what was being written there stays. */
export const AskingClaudeInstead = meta.story({
  ...appAt("/projects/docs"),
  beforeEach: () => {
    const mentions = { home: [{ pageId: plan.id, at: { from: 5, to: 16 } }] };
    useComposerStore.setState({
      words: { home: "Read Garden plan" },
      mentions,
      projects: { home: "docs" },
    });
    return () =>
      useComposerStore.setState({ words: {}, mentions: {}, projects: {}, focusAsked: null });
  },
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("Winter reading");
    await lines(box);
    await userEvent.click(box.getByRole("option", { name: /^Ask Claude/ }));
    // The Project's page may still be there, with a message box of its own.
    const message = () => canvas.getByRole("textbox", { name: "Message" });
    await waitFor(() => expect(writtenIn(message())).toBe("Read 🌱Garden plan\nWinter reading"));
    await waitFor(() => expect(message()).toHaveFocus());
    await expect(canvas.getByRole("button", { name: "Project: All Projects" })).toBeVisible();
  },
});

/** The same from Home itself, where the message box shows already. */
export const AskingClaudeOnHome = meta.story({
  ...appAt("/"),
  beforeEach: () => () => useComposerStore.setState({ words: {}, projects: {}, focusAsked: null }),
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("Winter reading");
    await lines(box);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    const message = await canvas.findByRole("textbox", { name: "Message" });
    await waitFor(() => expect(message).toHaveFocus());
    await expect(writtenIn(message)).toBe("Winter reading");
  },
});

/** A chat across all Projects is found like any other. */
export const AChatAcrossAllProjects = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: ({ loaded }) => {
    (loaded.queryClient as QueryClient).setQueryData(sessionsQuery.queryKey, (sessions) => [
      ...(sessions ?? []),
      allProjectsChats.west.session,
    ]);
  },
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("land west");
    await expect(await lines(box)).toEqual(["The boats land in the westAll Projects"]);
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(canvas.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(
        "All Projects/The boats land in the west",
      ),
    );
  },
});

/** Taken, the Page opens with that name, and the person writes on in its text. */
export const ANewPageWithThatName = meta.story({
  ...appAt("/projects/docs"),
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("Winter reading");
    await lines(box);
    await userEvent.keyboard("{Enter}");
    await expect(await canvas.findByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(
      "loom-docs",
    );
    await waitFor(() => expect(document.activeElement).toHaveClass("ProseMirror"));
  },
});

/** Commands are below everything found, each with its shortcut in this platform's spelling. */
export const Commands = meta.story({
  ...appAt(`/projects/loom/workspaces/${ids.idle}/code`),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("sett");
    await expect(await lines(box)).toEqual([
      `Settings${formatChord("Mod+Comma", detectPlatform())}`,
      "Project settingsloom-reimagined",
      "Project settingsloom-docs",
      "Project settingsdotfiles",
    ]);
    await userEvent.clear(box.getByRole("combobox"));
    // One that can't run now says why, and can't be taken.
    await userEvent.keyboard("the che");
    await lines(box);
    const check = box.getByRole("option", { name: /^Run the check/ });
    await expect(check).toHaveAttribute("aria-disabled", "true");
    await expect(check).toHaveTextContent(
      "The Project has no check command: set one in Project settings.",
    );
    // Below the Workspace whose name has the words.
    await expect(box.getAllByRole("option")[0]).toHaveTextContent(/^Make the checkout faster/);
  },
});

/** A new Database, empty, from each of Loom's own Templates or from a file. */
export const NewDatabases = meta.story({
  ...appAt("/projects/loom"),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("new database");
    await expect(await lines(box)).toEqual([
      "New Database",
      "New Database: Tasks",
      "New Database: Daily notes",
      "New Database: Reading list",
      "New Database from a CSV file",
    ]);
  },
});

/** Where the reason doesn't fit beside the command, it is whole below it. */
export const CommandsOnAPhone = meta.story({
  ...appAt(`/projects/loom/workspaces/${ids.idle}`),
  globals: { viewport: { value: "phone" } },
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("the che");
    await lines(box);
    for (const reason of [
      "The Project has no check command: set one in Project settings.",
      "Sending the check waits for a failed check.",
    ]) {
      const { scrollWidth, clientWidth } = box.getByText(reason);
      await expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    }
  },
});

/** A command runs once Search has closed: Changes comes to the front. */
export const RunningACommand = meta.story({
  ...appAt(`/projects/loom/workspaces/${ids.idle}/code`),
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("Show the changes");
    await lines(box);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(
        within(canvas.getByRole("region", { name: "Right sidebar" })).getByRole("button", {
          name: /^Changes/,
        }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
  },
});

/** `#12` offers a Workspace made from it, with `#12` already searched for. */
export const AWorkspaceFromAnIssue = meta.story({
  ...appAt(`/projects/loom/workspaces/${ids.idle}`),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("#12");
    await expect(await lines(box)).toEqual(["New Workspace from #12"]);
    await userEvent.keyboard("{Enter}");
    const opened = within(await screen.findByRole("dialog", { name: "New Workspace" }));
    await expect(opened.getByRole("textbox", { name: "Create from" })).toHaveValue("#12");
    await expect(
      await opened.findByRole("option", { name: /#12 Show how old a Workspace is/ }),
    ).toBeVisible();
  },
});

/** The files of the Workspace the person is in, by their names, among the other names. */
export const FindingAFile = meta.story({
  ...appAt(`/projects/loom/workspaces/${ids.idle}/code`),
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("count-lines");
    await expect(await lines(box)).toEqual(["count-lines.tssrc"]);
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(canvas.getByRole("tab", { name: "count-lines.ts" })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
  },
});

/** Twenty at first, and the next ones as the person scrolls to them. */
export const MoreOnScrolling = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(
      pagesQuery.queryKey,
      Array.from({ length: 45 }, (_, index) =>
        samplePage(id(100 + index), `Harvest of week ${index + 1}`, index),
      ),
    ),
  ),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("harvest");
    await expect(await lines(box)).toHaveLength(20);
    const list = box.getByRole("listbox");
    for (const count of [40, 45]) {
      list.scrollTop = list.scrollHeight;
      await waitFor(() => expect(box.getAllByRole("option")).toHaveLength(count));
    }
    await expect(box.getAllByRole("option").at(-1)).toHaveTextContent(/^Harvest of week 45/);
  },
});

/** Loom's server couldn't answer; what this window knows by itself still shows. */
export const TheSearchFailed = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: ({ loaded }) => {
    searchOf(loaded).refusal = new Error("Loom's server isn't answering.");
  },
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("settings");
    await expect(await box.findByRole("status")).toHaveTextContent(
      "Couldn't search: Loom's server isn't answering.",
    );
    await expect(box.getByRole("option", { name: /^Settings/ })).toBeVisible();
  },
});

/** A match in a Page's text opens the Page there, marked until the person clicks or types. */
export const AtThePassageInAPage = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("carpenter");
    await lines(box);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(marked()).toEqual(["carpenter"]));
    const passage = canvas.getByText(/^The carpenter comes on Friday/);
    await waitFor(() => expect(inSight(passage)).toBe(true));
    // Holding a modifier types nothing.
    await userEvent.keyboard("{Shift}");
    await expect(marked()).toEqual(["carpenter"]);
  },
});

/** The Page is open already: it goes to the passage all the same, and a click takes the mark away. */
export const InThePageThatIsOpen = meta.story({
  ...appAt(`/pages/${weeks.id}`),
  play: async ({ canvas }) => {
    const passage = await canvas.findByText(/^The carpenter comes on Friday/);
    await expect(inSight(passage)).toBe(false);
    const box = await openSearch();
    await userEvent.keyboard("oak friday");
    await lines(box);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(marked()).toEqual(["Friday", "oak"]));
    await waitFor(() => expect(inSight(passage)).toBe(true));
    await userEvent.click(passage);
    await expect(marked()).toEqual([]);
  },
});

/** A Page with a contract in it, far below what fits, which says something of a deposit. */
const withAContract = {
  ...appAt("/projects/loom"),
  beforeEach: ({ loaded }: { loaded: Record<string, unknown> }) => {
    searchOf(loaded).pdfs.set(textKeys.page(pergola.id), {
      id: sampleId(7),
      name: "Contract with the carpenter.pdf",
      text: "Pergola of oak, 3 by 4 metres\n\nThe deposit is a third of the price, and is due when the oak is ordered.",
    });
    const written = loaded.pageServers as SamplePageServers;
    const text = docOf(
      ...longText.content!.slice(0, 30),
      file(7, "Contract with the carpenter.pdf"),
      ...longText.content!.slice(30),
    );
    written.put(pergola.id, new SamplePageServer(pergola.title, text));
  },
};

const isCut = (words: HTMLElement) => words.scrollWidth > words.clientWidth;

/** A match in a PDF that a Page holds: the line is the Page's, and says which PDF. */
export const AMatchInAPdf = meta.story({
  ...withAContract,
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("deposit oak");
    const [first] = await lines(box);
    await expect(first).toMatch(
      /^What the pergola costs.*in Contract with the carpenter\.pdf: The deposit is a third/,
    );
    await expect(markedIn(box.getAllByRole("option")[0]!)).toEqual(["deposit", "oak"]);
    await expect(isCut(box.getByText(/^\.pdf:/))).toBe(false);
  },
});

/** It opens the Page at the PDF, whose name is marked. */
export const AtThePdfInAPage = meta.story({
  ...withAContract,
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("deposit oak");
    await lines(box);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(marked()).toEqual(["Contract with the carpenter.pdf"]));
    const pdf = canvas.getByRole("link", { name: /^Contract with the carpenter\.pdf/ });
    await waitFor(() => expect(inSight(pdf)).toBe(true));
  },
});

/** On a phone the PDF's name gives way to the words around the match, but for its ending. */
export const AMatchInAPdfOnAPhone = meta.story({
  ...withAContract,
  globals: { viewport: { value: "phone" } },
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("deposit");
    await lines(box);
    const [mark] = box.getAllByRole("option")[0]!.querySelectorAll("mark");
    await expect(mark).toHaveTextContent("deposit");
    await expect(mark!.getBoundingClientRect().right).toBeLessThan(innerWidth);
    await expect(isCut(box.getByText("in Contract with the carpenter"))).toBe(true);
    await expect(isCut(box.getByText(/^\.pdf:/))).toBe(false);
  },
});

/** What Loom draws beside the text, such as the language of code, is no match; what the code says is. */
export const NotInLoomsOwnWords = meta.story({
  ...appAt(`/pages/${weeks.id}`),
  beforeEach: ({ loaded }) => {
    const says = "# Python 3 waters the beds";
    searchOf(loaded).texts.set(textKeys.page(weeks.id), says);
    (loaded.pageServers as SamplePageServers).put(
      weeks.id,
      new SamplePageServer(
        weeks.title,
        docOf(code("python", "water(beds)"), ...longText.content!, code(null, says)),
      ),
    );
  },
  play: async ({ canvas }) => {
    const passage = await canvas.findByText(/waters the beds/);
    await expect(inSight(passage)).toBe(false);
    const box = await openSearch();
    await userEvent.keyboard("python");
    await lines(box);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(marked()).toEqual(["Python"]));
    const [mark] = [...CSS.highlights.get("found")!] as Range[];
    await expect(passage).toContainElement(mark!.startContainer.parentElement);
    await waitFor(() => expect(inSight(passage)).toBe(true));
  },
});

/** A match in what was said opens the chat there, however far up. */
export const AtThePassageInAChat = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("posts pergola");
    await lines(box);
    await userEvent.keyboard("{Enter}");
    await expect(
      await canvas.findByRole("heading", { name: sampleLongChat.session.title, level: 1 }),
    ).toBeVisible();
    await waitFor(() => expect(marked()).toEqual(["posts", "pergola"]));
    await waitFor(() => expect(inSight(canvas.getByText(/^Set the posts first/))).toBe(true));
  },
});

/** On a phone it fills the screen, and Cancel leaves it; Home's top bar has the magnifier. */
export const OnAPhone = meta.story({
  ...appAt("/"),
  globals: { viewport: { value: "phone" } },
  beforeEach: () => {
    useRecent.setState({ keys: theLast });
  },
  play: async ({ canvas }) => {
    const magnifier = await canvas.findByRole("button", { name: "Search" });
    await userEvent.click(magnifier);
    const box = within(await screen.findByRole("dialog", { name: "Search" }));
    await userEvent.click(box.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(magnifier);
    const dialog = await screen.findByRole("dialog", { name: "Search" });
    await userEvent.keyboard("pergola");
    await expect(await lines(within(dialog))).toHaveLength(5);
    await waitFor(() => {
      const { width, height } = dialog.getBoundingClientRect();
      expect([width, height]).toEqual([window.innerWidth, window.innerHeight]);
    });
  },
});

/** Picks from one of the menus under the box. */
async function narrowTo(box: Box, menu: string, choice: string) {
  await userEvent.click(box.getByRole("button", { name: new RegExp(`^${menu}: `) }));
  await userEvent.click(await screen.findByRole("menuitem", { name: choice }));
}

/** Narrowed to a Project and a kind, only that is found, without commands; the box has the focus to type on. */
export const Narrowed = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(pagesQuery.queryKey, [
      ...pages.filter(({ id: each }) => each !== colours.id),
      { ...colours, updatedAt: colours.updatedAt - 8 * 24 * 60 * 60_000 },
    ]),
  ),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("pergola");
    await expect(await lines(box)).toHaveLength(5);
    await narrowTo(box, "Kind", "Pages");
    await narrowTo(box, "Project", "loom-reimagined");
    await waitFor(async () =>
      expect((await lines(box)).map((each) => each.split("loom-")[0])).toEqual([
        "What the pergola costs",
        "Week by week",
        "The palette before this one",
      ]),
    );
    await waitFor(() => expect(box.getByRole("combobox")).toHaveFocus());
    await narrowTo(box, "Changed", "Last 7 days");
    await waitFor(async () => expect(await lines(box)).toHaveLength(2));
    await expect(box.getByRole("button", { name: "Changed: Last 7 days" })).toBeVisible();
  },
});

/** From the keyboard: the arrows and Enter are the menu's while it is open, and the list's again after. */
export const NarrowedFromTheKeyboard = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas }) => {
    const box = await openSearch();
    await userEvent.keyboard("pergola");
    await lines(box);
    await userEvent.tab();
    await expect(box.getByRole("button", { name: "Project: All Projects" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: "loom-docs" });
    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: /^All Projects/ })).toHaveFocus(),
    );
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await waitFor(async () => expect(await lines(box)).toEqual(["Pergola, in the docsloom-docs"]));
    await waitFor(() => expect(box.getByRole("combobox")).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(
      docsPage.title,
    );
  },
});

/** Before typing it lists all that is left, what was changed last first. */
export const NarrowedBeforeTyping = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: () => {
    useRecent.setState({ keys: theLast });
  },
  play: async () => {
    const box = await openSearch();
    await narrowTo(box, "Project", "loom-docs");
    await narrowTo(box, "Kind", "Pages");
    await waitFor(async () =>
      expect(await lines(box)).toEqual([
        "Pergola, in the docsloom-docs",
        "A palette for the docsloom-docs",
      ]),
    );
  },
});

/** Nothing in what is left: one press searches everything for the same words. */
export const NothingInWhatIsLeft = meta.story({
  ...appAt("/projects/loom"),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard("carpenter");
    await expect(await lines(box)).toHaveLength(1);
    await narrowTo(box, "Kind", "Chats");
    await waitFor(async () =>
      expect(await lines(box)).toEqual(["Search everything for “carpenter”"]),
    );
    await expect(box.getByRole("status")).toHaveTextContent("Nothing found here for “carpenter”.");
    await userEvent.keyboard("{Enter}");
    await waitFor(async () =>
      expect(await lines(box)).toEqual([expect.stringMatching(/^Week by week/)]),
    );
    await expect(box.getByRole("button", { name: "Kind: Any kind" })).toBeVisible();
  },
});

/** Files alone, which only the window knows; there are none to pick in a Project without code. */
export const FilesAlone = meta.story({
  ...appAt(`/projects/loom/workspaces/${ids.idle}/code`),
  play: async () => {
    const box = await openSearch();
    await narrowTo(box, "Kind", "Files");
    await expect(await box.findByText("Type the name of a file.")).toBeVisible();
    await userEvent.keyboard("count");
    await waitFor(async () =>
      expect(await lines(box)).toEqual([expect.stringMatching(/^count-lines\.ts/)]),
    );
  },
});

/** Words in quotes are found and marked only as they stand together. */
export const AnExactPhrase = meta.story({
  ...appAt("/projects/loom"),
  play: async () => {
    const box = await openSearch();
    await userEvent.keyboard('"the pergola"');
    await expect((await lines(box)).map((each) => each.split("loom-")[0])).toEqual([
      "What the pergola costs",
      "Week by week",
      "The palette before this one",
      "Plan the kitchen garden",
    ]);
    await expect(box.getAllByRole("option").map(markedIn)).toEqual([
      ["the pergola"],
      ["the pergola"],
      ["the pergola"],
      ["The pergola"],
    ]);
  },
});

/** The three menus share a phone's line, in German too. */
export const NarrowedOnAPhone = meta.story({
  ...appAt("/"),
  globals: { viewport: { value: "phone" }, language: "de-DE" },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Suche" }));
    const box = within(await screen.findByRole("dialog", { name: "Suche" }));
    await narrowTo(box, "Geändert", "Letzte 12 Monate");
    await narrowTo(box, "Art", "Seiten");
    await narrowTo(box, "Projekt", "loom-reimagined");
    await userEvent.keyboard("pergola");
    await waitFor(async () => expect((await lines(box)).length).toBeGreaterThan(2));
    const menus = within(box.getByRole("group", { name: "Suche eingrenzen" })).getAllByRole(
      "button",
    );
    await expect(new Set(menus.map((each) => each.getBoundingClientRect().top)).size).toBe(1);
    await expect(menus.at(-1)!.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
  },
});

/** Whether an element's middle is in what the window shows. */
function inSight(element: HTMLElement): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  const middle = (top + bottom) / 2;
  return middle > 0 && middle < window.innerHeight;
}

/** Commands in German, by their titles and what else finds them. */
export const CommandsInGerman = meta.story({
  ...appAt(`/projects/loom/workspaces/${ids.idle}/code`),
  globals: { language: "de-DE" },
  play: async () => {
    const box = await openSearch("Suche", "Pfad");
    await userEvent.keyboard("einstell");
    await expect(await lines(box)).toEqual([
      `Einstellungen${formatChord("Mod+Comma", detectPlatform())}`,
      "Projekteinstellungenloom-reimagined",
      "Projekteinstellungenloom-docs",
      "Projekteinstellungendotfiles",
    ]);
    await userEvent.clear(box.getByRole("combobox"));
    await userEvent.keyboard("check aus");
    await lines(box);
    await expect(box.getByRole("option", { name: /^Check ausführen/ })).toHaveTextContent(
      "Das Projekt hat keinen Check-Befehl: Lege einen in den Projekteinstellungen fest.",
    );
  },
});
