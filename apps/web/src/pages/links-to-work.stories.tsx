import type { LinkTarget, Page, Project, Session, TrashEntry, Workspace } from "@loom/contract";
import { linkNode, linkTargetOf, pageSchema, type PageDoc } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
import {
  caretAfter,
  copied,
  list,
  listIsGone,
  offered,
  paste,
  select,
} from "../../.storybook/link-story.ts";
import {
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { ids, sampleWorkspace, workspaceSession } from "../../.storybook/sidebar-data.ts";
import { keyboardUp } from "../../.storybook/touch.ts";
import { sampleSessions } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { seedCheckoutFiles, sampleFilePaths } from "../files/file-samples.ts";
import { fileTreeKey } from "../files/files-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { bullets, docOf, line, lineWith, pageIds, samplePage } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Links in a Page to what isn't a Page: a Workspace, a chat, a file or some lines of
// one. Links to Pages and websites are in links.stories.tsx.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const id = (last: number) => `9e000000-0000-4000-8000-00000000000${last}`;
const page = samplePage(pageIds.plan, "Landing without a PR", 50);
const landing = samplePage(id(1), "How landing works", 30, { icon: "🛬" });
const elsewhere = samplePage(id(2), "Landing page copy", 5, { projectId: "docs" });

const landed = {
  route: "local",
  commit: "abc1234",
  prUrl: null,
  checkOverride: null,
  at: Date.now(),
  note: null,
} as const;
const work = {
  open: sampleWorkspace(id(3), "Land when the checks pass", 1),
  landed: sampleWorkspace(id(4), "Land a Workspace locally", 2, {
    state: "closed",
    landing: landed,
    updatedAt: landed.at,
  }),
  closed: sampleWorkspace(id(5), "Land by itself", 3, { state: "closed", updatedAt: 1 }),
};
const chat: Session = {
  ...sampleSessions[1]!,
  id: id(6),
  title: "Why landing failed",
  updatedAt: 9,
};
const across: Session = {
  ...chat,
  id: id(7),
  title: "What is due this week",
  projectId: null,
  toolSet: "pages",
};
/** The chat of an open Workspace: that Workspace is it. */
const current = { ...workspaceSession(work.open.id, "idle"), title: "Land it" };
const files = [...sampleFilePaths, "src/git/landing.ts", "src/git/landing.test.ts"];

const inLoom = { kind: "file", projectId: "loom" } as const;
const to = {
  page: { kind: "page", id: landing.id },
  open: { kind: "workspace", id: work.open.id },
  landed: { kind: "workspace", id: work.landed.id },
  closed: { kind: "workspace", id: work.closed.id },
  chat: { kind: "chat", id: chat.id },
  file: { ...inLoom, path: "src/count-lines.ts", lines: null },
  lines: { ...inLoom, path: "src/count-lines.ts", lines: { from: 4, to: 8 } },
  gone: { kind: "chat", id: id(9) },
} satisfies Record<string, LinkTarget>;
const linkOf = (target: LinkTarget) => linkNode(pageSchema, target).toJSON() as PageDoc;

/** The story at the Page with this text, among this work. */
function writing(
  doc: PageDoc,
  {
    here = page,
    more,
  }: {
    here?: Page;
    more?: (queryClient: QueryClient) => void;
  } = {},
) {
  const story = writingOn(here, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      queryClient.setQueryData(pagesQuery.queryKey, [here, landing, elsewhere]);
      queryClient.setQueryData(trashQuery.queryKey, []);
      queryClient.setQueryData(workspacesQuery.queryKey, (all: Workspace[] = []) => [
        ...all,
        ...Object.values(work),
      ]);
      queryClient.setQueryData(sessionsQuery.queryKey, (all: Session[] = []) => [
        ...all,
        chat,
        current,
      ]);
      seedCheckoutFiles(queryClient, { workspaceId: work.open.id });
      for (const checkout of [{ projectId: "loom" }, { workspaceId: work.open.id }]) {
        queryClient.setQueryData(fileTreeKey(checkout), { paths: files });
      }
      more?.(queryClient);
      return undo;
    },
  };
}
const phone = { viewport: { value: "phone" } };

/** What the first line of the server's text links to. */
const targets = (loaded: Loaded, of = page): (LinkTarget | string)[] =>
  serverOf(loaded, of.id).doc.firstChild!.children.map(
    (node) => linkTargetOf(node) ?? node.text ?? "",
  );
const linkIn = async (canvas: Canvas, name: string): Promise<HTMLElement> =>
  within(await textOf(canvas)).findByRole("link", { name });

// ---------------------------------------------------------------- "@"

/** With words "@" has Pages first, then at most three Workspaces, chats and files, and last a new Page. */
export const TheLongerList = meta.story({
  ...writing(docOf(line("As in "))),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "As in");
    await userEvent.keyboard(" @");
    // Before anything is typed there is no work.
    await expect(await offered()).toEqual([
      "🛬 How landing works",
      "Landing page copy loom-docs",
      "Today 15 Dec 2026",
      "Remind me: Tomorrow, 09:00 16 Dec 2026",
      "New Page in this Page",
    ]);
    await userEvent.keyboard("land");
    await expect(await offered()).toEqual([
      "🛬 How landing works",
      "Landing page copy loom-docs",
      "Land a Workspace locally Landed",
      "Why landing failed",
      "landing.ts src/git",
      "New Page “land” in this Page",
    ]);
  },
});

/** Where only one kind has the words, all three are of that kind; its folder may hold some of them. */
export const ThreeOfOneKind = meta.story({
  ...writing(docOf(line("As in "))),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "As in ");
    await userEvent.keyboard("@git land");
    await expect(await offered()).toEqual([
      "landing.ts src/git",
      "landing.test.ts src/git",
      "New Page “git land” in this Page",
    ]);
  },
});

/** Each is taken as a Page is: with the arrows and Enter, and a space to go on after. */
export const ChoosingAWorkspaceAChatAndAFile = meta.story({
  ...writing(docOf(line("As in "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "As in ");
    for (const downs of [2, 3, 4]) {
      await userEvent.keyboard("@land");
      await offered();
      await userEvent.keyboard(`${"{ArrowDown}".repeat(downs)}{Enter}`);
    }
    await waitFor(() =>
      expect(targets(loaded)).toEqual([
        "As in ",
        to.landed,
        " ",
        to.chat,
        " ",
        { ...inLoom, path: "src/git/landing.ts", lines: null },
        " ",
      ]),
    );
    // Undo takes back the last of them alone.
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() =>
      expect(targets(loaded).slice(0, 5)).toEqual(["As in ", to.landed, " ", to.chat, " @land"]),
    );
  },
});

/** The one of the list that Enter takes, if it takes any. */
const marked = async () => within(await list()).queryAllByRole("option", { selected: true });

/** A name that ends a sentence is still offered, but not marked: Enter ends the line, and an arrow key takes it. */
export const ANameThatEndsASentence = meta.story({
  ...writing(docOf(line("Ask ")), {
    more: (queryClient) =>
      queryClient.setQueryData(fileTreeKey({ projectId: "loom" }), {
        paths: ["src/home.ts", "src/petter.md", "src/petter.ts"],
      }),
  }),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Ask ");
    // A slip is forgiven in a name, but not once a sentence ends there.
    await userEvent.keyboard("@peter");
    await expect((await offered())[0]).toBe("petter.md src");
    await userEvent.keyboard(".");
    await listIsGone();
    await userEvent.keyboard("{Enter}Then go @home.");
    await expect((await offered())[0]).toBe("home.ts src");
    await expect(await marked()).toEqual([]);
    await userEvent.keyboard("{Enter}");
    await listIsGone();
    await userEvent.keyboard("As in @home.");
    await expect(await marked()).toEqual([]);
    await userEvent.keyboard("{ArrowDown}");
    await expect(await marked()).toHaveLength(1);
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(
        serverOf(loaded, page.id).doc.children.map((each) =>
          each.children.map((node) => linkTargetOf(node) ?? node.text),
        ),
      ).toEqual([
        ["Ask @peter."],
        ["Then go @home."],
        ["As in ", { ...inLoom, path: "src/home.ts", lines: null }, " "],
      ]),
    );
    await userEvent.keyboard("{Enter}Not @home.");
    await list();
  },
});

/** One of another Project says which, and a closed Workspace there how it ended as well. */
export const AClosedWorkspaceOfAnotherProject = meta.story({
  ...writing(docOf(line("As in ")), {
    more: (queryClient) =>
      queryClient.setQueryData(workspacesQuery.queryKey, [
        { ...work.landed, projectId: "docs" },
        { ...work.closed, projectId: "docs" },
        { ...work.open, projectId: "docs" },
      ]),
  }),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "As in ");
    await userEvent.keyboard("@land ");
    await expect((await offered()).slice(2, 5)).toEqual([
      "Land a Workspace locally loom-docs · Landed",
      "Why landing failed",
      "landing.ts src/git",
    ]);
  },
});

/** A chat across all Projects says so in the list. Its link, chosen or pasted, shows its name and opens it. */
export const AChatAcrossAllProjects = meta.story({
  ...writing(docOf(line("As in ")), {
    more: (queryClient) =>
      queryClient.setQueryData(sessionsQuery.queryKey, (all: Session[] = []) => [...all, across]),
  }),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "As in ");
    await userEvent.keyboard("@what is due");
    await expect(await offered()).toEqual([
      "What is due this week All Projects",
      "New Page “what is due” in this Page",
    ]);
    await userEvent.keyboard("{Enter}");
    await paste(canvas, { "text/plain": `${window.location.origin}/chats/${across.id}` });
    const target = { kind: "chat", id: across.id };
    await waitFor(() => expect(targets(loaded)).toEqual(["As in ", target, " ", target]));
    const links = within(await textOf(canvas)).getAllByRole("link", { name: across.title });
    await expect(links.map((link) => link.getAttribute("href"))).toEqual([
      `/chats/${across.id}`,
      `/chats/${across.id}`,
    ]);
  },
});

/** A file whose name has a control character in it, as macOS's "Icon", has no address: it isn't offered. */
export const AFileThatCantBeLinked = meta.story({
  ...writing(docOf(line("As in ")), {
    more: (queryClient) =>
      queryClient.setQueryData(fileTreeKey({ projectId: "loom" }), {
        paths: ["Icon\r", "a/Icon\r", "b/Icon\r", "src/icons.ts"],
      }),
  }),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "As in ");
    await userEvent.keyboard("@icon");
    await expect(await offered()).toEqual(["icons.ts src", "New Page “icon” in this Page"]);
  },
});

/** A Page of a Project without a repository has no files to offer, and none of another Project's. */
export const NoFilesWithoutARepository = meta.story({
  ...writing(docOf(line("As in ")), {
    more: (queryClient) =>
      queryClient.setQueryData(projectsQuery.queryKey, (all: Project[] = []) =>
        all.map(
          (each) =>
            (each.id === "loom" ? { ...each, path: null, baseBranch: null } : each) as Project,
        ),
      ),
  }),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "As in ");
    await userEvent.keyboard("@count-lines");
    await expect(await offered()).toEqual(["New Page “count-lines” in this Page"]);
  },
});

/** The list on a phone. */
export const TheLongerListOnAPhone = TheLongerList.extend({ globals: phone });

/** A story with the phone's keyboard up. */
function onAPhone(doc: PageDoc) {
  const story = writing(doc);
  return {
    ...story,
    globals: phone,
    parameters: { ...story.parameters, viewport: keyboardUp },
  };
}
const barFor = (canvas: Canvas, name: string) => canvas.findByRole("toolbar", { name });

/** From the bar over a phone's keyboard, the list stands on the bar, and a tap links a Workspace or a file. */
export const FromThePhonesBar = meta.story({
  ...onAPhone(docOf(line("As in"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const link = async (words: string, name: RegExp) => {
      const bar = await barFor(canvas, "Writing");
      await userEvent.click(within(bar).getByRole("button", { name: "Link to" }));
      await userEvent.keyboard(words);
      const option = await within(await list()).findByRole("option", { name });
      await expect((await list()).getBoundingClientRect().bottom).toBeLessThanOrEqual(
        bar.getBoundingClientRect().top,
      );
      await userEvent.click(option);
      await listIsGone();
    };
    await caretAfter(canvas, "As in");
    await link("locally", /^Land a Workspace locally/);
    await link("landing.ts", /^landing\.ts/);
    await waitFor(() =>
      expect(targets(loaded)).toEqual([
        "As in ",
        to.landed,
        " ",
        { ...inLoom, path: "src/git/landing.ts", lines: null },
        " ",
      ]),
    );
    await expect(await textOf(canvas)).toHaveFocus();
    await userEvent.click(
      within(await barFor(canvas, "Writing")).getByRole("button", { name: "Link to" }),
    );
    await userEvent.keyboard("land");
    await expect(await offered()).toHaveLength(6);
  },
});

/** The address of a file's lines, put in on a phone, links to them in the place of the words. */
export const AFilesAddressInThePhonesBar = meta.story({
  ...onAPhone(docOf(line("See the loop"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await select(canvas, "the loop");
    const bar = await barFor(canvas, "Selected text");
    await userEvent.click(within(bar).getByRole("button", { name: "Link" }));
    const field = await canvas.findByRole("textbox", { name: "Address" });
    await userEvent.type(
      field,
      `${window.location.origin}/projects/loom/code?tab=file%3Asrc%2Fcount-lines.ts&lines=L4-L8`,
    );
    const form = await canvas.findByRole("group", { name: "Link" });
    await userEvent.click(within(form).getByRole("button", { name: "Link" }));
    await waitFor(() => expect(targets(loaded)).toEqual(["See ", to.lines]));
    await expect(await linkIn(canvas, "count-lines.ts:4–8")).toBeVisible();
  },
});

// ---------------------------------------------------------------- the links

const everyLink = docOf(
  lineWith("A Page is ", linkOf(to.page), " and a Workspace ", linkOf(to.open), "."),
  lineWith("In the chat ", linkOf(to.chat), " we looked at ", linkOf(to.file), "."),
  lineWith("The words are counted in ", linkOf(to.lines), ", in a loop."),
  bullets(["Then we landed it"]),
);

/** Each kind has its sign and the name it has now. */
export const EveryKindOfLink = meta.story({
  ...writing(everyLink),
  play: async ({ canvas, loaded }) => {
    const names = async () =>
      within(await textOf(canvas))
        .getAllByRole("link")
        .map((link) => link.textContent);
    await expect(await names()).toEqual([
      "🛬How landing works",
      "Land when the checks pass",
      "Why landing failed",
      "count-lines.ts",
      "count-lines.ts:4–8",
    ]);
    await expect(await linkIn(canvas, chat.title)).toHaveAttribute(
      "href",
      `/projects/loom/chats/${chat.id}`,
    );
    // Renamed, wherever that was done.
    (loaded.queryClient as QueryClient).setQueryData(sessionsQuery.queryKey, (all) =>
      all?.map((each) => (each.id === chat.id ? { ...each, title: "Landing, again" } : each)),
    );
    await expect(await linkIn(canvas, "Landing, again")).toBeVisible();
  },
});

/** Every kind on a phone, where a long name goes over two lines. */
export const EveryKindOfLinkOnAPhone = meta.story({ ...writing(everyLink), globals: phone });

/** A click on one with lines opens the file in Code there, with the lines marked. */
export const AFileAtItsLines = meta.story({
  ...writing(everyLink),
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await linkIn(canvas, "count-lines.ts:4–8"));
    await expect(await canvas.findByRole("tab", { name: /count-lines\.ts/ })).toBeVisible();
    await waitFor(() => expect(canvasElement.querySelectorAll(".bg-chosen.cdr")).toHaveLength(5));
  },
});

const theCard = () => screen.findByRole("tooltip");

/** Resting on a file's link shows its path, its lines and its Project. */
export const AFilesCard = meta.story({
  ...writing(everyLink),
  play: async ({ canvas, userEvent }) => {
    const link = await linkIn(canvas, "count-lines.ts:4–8");
    await userEvent.hover(link);
    await expect(await theCard()).toHaveTextContent(
      "src/count-lines.tsLines 4–8 · loom-reimagined",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    // Others have none: their name says it all.
    await userEvent.hover(await linkIn(canvas, chat.title));
    await new Promise((resolve) => setTimeout(resolve, 500));
    await expect(screen.queryByRole("tooltip")).toBeNull();
    await userEvent.hover(link);
    await expect(await theCard()).toBeVisible();
  },
});

/** A long path goes over several lines, inside the page. */
export const AFilesCardWithALongPath = meta.story({
  ...writing(
    docOf(
      lineWith(
        "It is in ",
        linkOf({
          kind: "file",
          projectId: "docs",
          path: "guides/for-people-who-write/how-to-land-a-workspace-without-a-pull-request/index.md",
          lines: null,
        }),
        ".",
      ),
    ),
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.hover(await linkIn(canvas, "index.md"));
    await expect(await theCard()).toHaveTextContent(/index\.mdloom-docs$/);
  },
});

const inWorkspace = { ...page, workspaceId: work.open.id };

/** In a Workspace's Page a file is the Workspace's copy, until that is closed. */
export const TheWorkspacesCopyOfAFile = meta.story({
  ...writing(docOf(lineWith("Here it is: ", linkOf(to.lines), ".")), { here: inWorkspace }),
  play: async ({ canvas, loaded }) => {
    const link = await linkIn(canvas, "count-lines.ts:4–8");
    const address = "code?tab=file%3Asrc%2Fcount-lines.ts&lines=L4-L8";
    await expect(link).toHaveAttribute(
      "href",
      `/projects/loom/workspaces/${work.open.id}/${address}`,
    );
    (loaded.queryClient as QueryClient).setQueryData(workspacesQuery.queryKey, (all) =>
      all?.map((each) => (each.id === work.open.id ? { ...each, state: "closed" } : each)),
    );
    await waitFor(() => expect(link).toHaveAttribute("href", `/projects/loom/${address}`));
  },
});

/** A Workspace that is closed stays linked, and the link says how it ended. */
export const AWorkspaceThatLanded = meta.story({
  ...writing(
    docOf(
      lineWith("We tried ", linkOf(to.closed), " first."),
      lineWith("It came with ", linkOf(to.landed), "."),
    ),
  ),
  play: async ({ canvas }) => {
    await expect((await linkIn(canvas, work.landed.title)).parentElement).toHaveTextContent(
      "Land a Workspace locallylanded",
    );
    await expect((await linkIn(canvas, work.closed.title)).parentElement).toHaveTextContent(
      "Land by itselfclosed",
    );
  },
});

/** Deleted for good, its name went with it. Nothing is left to open. */
export const AChatThatIsGone = meta.story({
  ...writing(
    docOf(
      lineWith("We settled it in ", linkOf(to.gone), "."),
      lineWith("The work was ", linkOf({ kind: "workspace", id: id(9) }), "."),
    ),
  ),
  play: async ({ canvas }) => {
    for (const name of ["Deleted chat", "Deleted Workspace"]) {
      const link = await linkIn(canvas, name);
      await expect(link).toBeVisible();
      await expect(link).not.toHaveAttribute("href");
    }
  },
});

/** What is in the Trash with its Project says so, and leads to where that can be restored. */
export const InTheTrashWithTheirProject = meta.story({
  ...writing(
    docOf(
      lineWith("The Workspace ", linkOf({ kind: "workspace", id: ids.docs }), "."),
      lineWith(
        "The file ",
        linkOf({ kind: "file", projectId: "docs", path: "guide.md", lines: null }),
        ".",
      ),
    ),
    {
      more: (queryClient) => {
        const projects = queryClient.getQueryData(projectsQuery.queryKey)!;
        const docs = projects.find((each) => each.id === "docs")!;
        const entry: TrashEntry = {
          kind: "project",
          id: docs.id,
          at: Date.now() - 86_400_000,
          by: { kind: "person" },
          project: docs,
          pages: [elsewhere],
        };
        queryClient.setQueryData(trashQuery.queryKey, [entry]);
        queryClient.setQueryData(
          projectsQuery.queryKey,
          projects.filter((each) => each !== docs),
        );
      },
    },
  ),
  play: async ({ canvas }) => {
    for (const name of ["Read the sidebar code", "guide.md"]) {
      const link = await linkIn(canvas, name);
      await expect(link.parentElement).toHaveTextContent(`${name}deleted`);
      await expect(link).toHaveAttribute("href", expect.stringMatching(/^\/projects\/docs\//));
    }
  },
});

// ---------------------------------------------------------------- the clipboard

/** The addresses that "Copy link" gives, pasted: a link of their own each, over words in their place. */
export const PastingTheirAddresses = meta.story({
  ...writing(docOf(line("See"), line("and the old one"), line("It was elsewhere:"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const { origin } = window.location;
    await caretAfter(canvas, "See");
    for (const address of [
      `${origin}/projects/loom/workspaces/${work.open.id}`,
      `https://loom.example.ts.net/projects/loom/chats/${chat.id}`,
      `${origin}/projects/loom/workspaces/${work.open.id}/code?tab=file%3Asrc%2Fcount-lines.ts&lines=L4-L8`,
    ]) {
      await userEvent.keyboard(" ");
      await paste(canvas, { "text/plain": address });
    }
    await waitFor(() =>
      expect(targets(loaded)).toEqual(["See ", to.open, " ", to.chat, " ", to.lines]),
    );
    await select(canvas, "the old one");
    await paste(canvas, { "text/plain": `${origin}/projects/loom/workspaces/${work.landed.id}` });
    await expect(await linkIn(canvas, work.landed.title)).toBeVisible();
    // Of a Project Loom doesn't have, it is a link like any other.
    await caretAfter(canvas, "It was elsewhere:");
    const strange = "https://loom.example/projects/other/code?tab=file%3Aa.ts";
    await paste(canvas, { "text/plain": strange });
    await expect(await linkIn(canvas, strange)).toHaveAttribute("target", "_blank");
  },
});

/** Copied out of a Page they are names with addresses; within Loom they stay the links they are. */
export const CopyingThem = meta.story({
  ...writing(docOf(lineWith("See ", linkOf(to.landed), linkOf(to.chat), linkOf(to.lines)))),
  play: async ({ canvas, loaded, userEvent }) => {
    await linkIn(canvas, chat.title);
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("{Control>}a{/Control}");
    const taken = await copied(canvas);
    await expect(taken.getData("text/plain")).toBe(
      "See Land a Workspace locallyWhy landing failedcount-lines.ts:4–8",
    );
    const html = taken.getData("text/html");
    await expect(html).toContain(`${window.location.origin}/projects/loom/chats/${chat.id}`);
    await userEvent.keyboard("{Backspace}");
    await waitFor(() => expect(targets(loaded)).toEqual([]));
    await paste(canvas, { "text/html": html, "text/plain": "" });
    await waitFor(() => expect(targets(loaded)).toEqual(["See ", to.landed, to.chat, to.lines]));
  },
});

/** Lines copied in Code bring what they say along, which stays with the link, over words too. */
export const PastingLinesOfAFile = meta.story({
  ...writing(docOf(line("See "), line("and the old one"))),
  play: async ({ canvas, loaded }) => {
    const link = document.createElement("a");
    const words = "for (const line of lines) {\n  count += 1;";
    link.href = `${window.location.origin}/projects/loom/code?tab=file%3Asrc%2Fcount-lines.ts&lines=L4-L5`;
    Object.assign(link.dataset, {
      project: "loom",
      file: "src/count-lines.ts",
      lines: "L4-L5",
      words,
    });
    link.append("count-lines.ts:4–5");
    const lines = { "text/html": link.outerHTML, "text/plain": link.href };
    await caretAfter(canvas, "See ");
    await paste(canvas, lines);
    await select(canvas, "the old one");
    await paste(canvas, lines);
    const kept = {
      projectId: "loom",
      path: "src/count-lines.ts",
      lines: { from: 4, to: 5 },
      words,
    };
    await waitFor(() =>
      expect(serverOf(loaded, page.id).doc.children.map((each) => each.lastChild!.attrs)).toEqual([
        kept,
        kept,
      ]),
    );
  },
});
