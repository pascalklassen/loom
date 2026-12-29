import type { FileNow, LinesSaid, LinkedFile, Workspace } from "@loom/contract";
import { linkNode, linkTargetOf, pageSchema, type PageDoc } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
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
import { sampleWorkspace } from "../../.storybook/sidebar-data.ts";
import { keyboardUp } from "../../.storybook/touch.ts";
import { monacoReady } from "../code/monaco.ts";
import { fileNowQuery } from "../files/file-now-query.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { commitAge } from "../git/commit-age.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { docOf, line, lineWith, pageIds, samplePage } from "./page-samples.ts";

// What became of a file since a Page linked it: the text keeps the link as it is, and
// the link says where the file is today. All other links are in links-to-work.stories.tsx.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  // Code first suspends while Monaco loads.
  loaders: [async () => void (await monacoReady())],
});
const phone = { viewport: { value: "phone" } };

const page = samplePage(pageIds.plan, "Landing without a PR", 50);
const work = sampleWorkspace(
  "9f000000-0000-4000-8000-000000000001",
  "Land when the checks pass",
  1,
);
const project = { projectId: "loom" };

const linked = (path: string, lines: LinkedFile["lines"] = null): LinkedFile => ({
  kind: "file",
  ...project,
  path,
  lines,
});
const words = "export async function countLines(path) {";
const linkOf = (to: LinkedFile, said: LinesSaid = words): PageDoc => {
  const link = linkNode(pageSchema, to).toJSON() as PageDoc;
  return { ...link, attrs: { ...link.attrs, words: to.lines && said } };
};

const thereAt = (path: string, more: Partial<Extract<FileNow, { state: "there" }>> = {}) =>
  ({
    state: "there",
    checkout: project,
    path,
    lines: null,
    rewritten: false,
    words: null,
    ...more,
  }) satisfies FileNow;
const commit = {
  hash: "7c1d9e24b0f35a6687e2d4c9b1a0f3e5d6c7b8a9",
  subject: "Drop the old way of landing",
  at: new Date(2026, 11, 3, 14, 20).getTime(),
};

const answer = (queryClient: QueryClient, to: LinkedFile, now: FileNow, said: LinesSaid = words) =>
  queryClient.setQueryData(fileNowQuery(to, said, project).queryKey, now);

/** The story at a Page with this text, whose links lead to files of which this is known. */
function linking(doc: PageDoc, known: [LinkedFile, FileNow][], workspaces: Workspace[] = [work]) {
  const story = writingOn(page, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      queryClient.setQueryData(workspacesQuery.queryKey, (all: Workspace[] = []) => [
        ...all,
        ...workspaces,
      ]);
      seedCheckoutFiles(queryClient, project);
      for (const [to, now] of known) answer(queryClient, to, now);
      return undo;
    },
  };
}

const linkIn = async (canvas: Canvas, name: string, role: "link" | "button" = "link") =>
  within(await textOf(canvas)).findByRole(role, { name });
/** The link with what stands after it. */
const says = async (link: HTMLElement, all: string) =>
  expect(link.parentElement).toHaveTextContent(all);
/** What the server has as the first line's links. */
const kept = (loaded: Loaded) =>
  serverOf(loaded, page.id).doc.firstChild!.children.flatMap((node) => linkTargetOf(node) ?? []);
/** The day as whoever reads it writes it. */
const deletedBy = `Deleted ${commitAge(commit.at)} by 7c1d9e2`;
/** The commit's hash in the card, in the font of code. */
async function theHash(): Promise<HTMLElement> {
  const hash = await screen.findByText("7c1d9e2");
  await expect(hash).toBeVisible();
  await expect(getComputedStyle(hash).fontFamily).toContain("Mono");
  return hash;
}
const isClosed = () => waitFor(() => expect(screen.queryByText(/7c1d9e2/)).toBeNull());
const theCard = () => screen.findByRole("tooltip");

const moved = linked("src/lines.ts", { from: 2, to: 4 });

/** It has the name and the lines of today. Resting on it says what it was linked as. */
export const AFileThatMoved = meta.story({
  ...linking(docOf(lineWith("They are counted in ", linkOf(moved), ", in a loop.")), [
    [moved, thereAt("src/count-lines.ts", { lines: { from: 4, to: 6 } })],
  ]),
  play: async ({ canvas, loaded, userEvent }) => {
    const link = await linkIn(canvas, "count-lines.ts:4–6");
    await says(link, "count-lines.ts:4–6");
    await expect(link).toHaveAttribute(
      "href",
      "/projects/loom/code?tab=file%3Asrc%2Fcount-lines.ts&lines=L4-L6",
    );
    await userEvent.hover(link);
    await expect(await theCard()).toHaveTextContent(
      "src/count-lines.tsLinked as src/lines.ts · Lines 4–6 · loom-reimagined",
    );
    // The text is as it was written.
    await expect(kept(loaded)).toEqual([moved]);
  },
});

/** Words that other lines say too, so what is above them goes along. */
const counting = { words: "count += 1;", above: ["for (const each of lines) {"], below: [] };

/** Links to the same lines, made at different times: each says, and copies, where its own are. */
export const TwoLinksToTheSameLines = meta.story({
  ...linking(docOf(lineWith("First ", linkOf(moved), ", then ", linkOf(moved, counting))), [
    [moved, thereAt(moved.path, { lines: { from: 7, to: 9 } })],
  ]),
  play: async ({ canvas, loaded, userEvent }) => {
    const second = thereAt(moved.path, { lines: moved.lines });
    answer(loaded.queryClient as QueryClient, moved, second, counting);
    await expect(await linkIn(canvas, "lines.ts:7–9")).toBeVisible();
    await expect(await linkIn(canvas, "lines.ts:2–4")).toBeVisible();
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("{Control>}a{/Control}");
    const taken = await copied(canvas);
    await expect(taken.getData("text/plain")).toBe("First lines.ts:7–9, then lines.ts:2–4");
    const html = new DOMParser().parseFromString(taken.getData("text/html"), "text/html");
    const lines = [...html.querySelectorAll("a")].map(({ href }) =>
      new URL(href).searchParams.get("lines"),
    );
    await expect(lines).toEqual(["L7-L9", "L2-L4"]);
    // Pasted over all of it, both are the links they were.
    const said = () =>
      serverOf(loaded, page.id)
        .doc.firstChild!.children.filter((node) => linkTargetOf(node))
        .map(({ attrs }) => attrs["words"] as LinesSaid);
    await userEvent.keyboard("{Backspace}");
    await waitFor(() => expect(said()).toEqual([]));
    await paste(canvas, { "text/html": taken.getData("text/html") });
    await waitFor(() => expect(said()).toEqual([words, counting]));
    document.getSelection()!.collapseToEnd();
  },
});

const gone = linked("src/git/land-by-hand.ts");
const aDeletedFile = linking(
  docOf(
    lineWith("It was in ", linkOf(gone), " until we changed it."),
    line("Now a Workspace lands by itself."),
  ),
  [[gone, { state: "deleted", path: gone.path, by: commit }]],
);

/** It stays, marked. A click says when it was deleted and by which commit. */
export const ADeletedFile = meta.story({
  ...aDeletedFile,
  play: async ({ canvas, userEvent }) => {
    const link = await linkIn(canvas, "land-by-hand.ts", "button");
    await says(link, "land-by-hand.tsdeleted");
    const about = `src/git/land-by-hand.ts${deletedBy}“Drop the old way of landing”loom-reimagined`;
    await userEvent.click(link);
    await expect((await theHash()).closest("[data-link-card]")).toHaveTextContent(about);
    // It stays until it is put away: by the same again, Escape, or a click elsewhere.
    await userEvent.click(link);
    await isClosed();
    link.focus();
    await userEvent.keyboard("{Enter}");
    await expect(await screen.findByText(/7c1d9e2/)).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await isClosed();
    await userEvent.click(link);
    await userEvent.click(canvas.getByText("Now a Workspace lands by itself."));
    await isClosed();
    await userEvent.click(link);
    await expect(await screen.findByText(/7c1d9e2/)).toBeVisible();
  },
});

/** A tap says the same on a phone, and leaves its keyboard down. */
export const ADeletedFileOnAPhone = meta.story({
  ...aDeletedFile,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await linkIn(canvas, "land-by-hand.ts", "button"));
    await expect((await theHash()).parentElement).toHaveTextContent(deletedBy);
    await expect(await textOf(canvas)).not.toHaveFocus();
  },
});

/** Tapped while the text is written in: the card stands clear of the bar, and the keyboard stays. */
export const ADeletedFileOverThePhonesBar = meta.story({
  ...aDeletedFile,
  globals: phone,
  parameters: { ...aDeletedFile.parameters, viewport: keyboardUp },
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "lands by itself.");
    const bar = await canvas.findByRole("toolbar", { name: "Writing" });
    await userEvent.click(await linkIn(canvas, "land-by-hand.ts", "button"));
    const card = (await theHash()).closest("[data-link-card]")!;
    await expect(card.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      bar.getBoundingClientRect().top,
    );
    await expect(await textOf(canvas)).toHaveFocus();
    // The bar goes on working, and a tap on it puts the card away.
    await userEvent.click(within(bar).getByRole("button", { name: "Link to" }));
    await isClosed();
    await userEvent.click(await canvas.findByRole("button", { name: "Close" }));
    await userEvent.click(await linkIn(canvas, "land-by-hand.ts", "button"));
    await theHash();
  },
});

/** Deleted in the Project's folder, and not committed. */
export const ADeletionNotCommittedYet = meta.story({
  ...linking(docOf(lineWith("It was in ", linkOf(gone), ".")), [
    [gone, { state: "deleted", path: gone.path, by: null }],
  ]),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await linkIn(canvas, "land-by-hand.ts", "button"));
    await expect(await screen.findByText("Deleted, but not committed yet")).toBeVisible();
  },
});

const old = linked("src/count-lines.ts", { from: 5, to: 7 });
const linesRewritten = linking(docOf(lineWith("The limit is set in ", linkOf(old), ".")), [
  [old, thereAt(old.path, { lines: { from: 4, to: 6 }, rewritten: true })],
]);

/** The link says so, and its card in more words. */
export const LinesThatWereRewritten = meta.story({
  ...linesRewritten,
  play: async ({ canvas, userEvent }) => {
    const link = await linkIn(canvas, "count-lines.ts:4–6");
    await says(link, "count-lines.ts:4–6changed");
    await userEvent.hover(link);
    await expect(await theCard()).toHaveTextContent(
      "src/count-lines.tsThese lines have changedLines 4–6 · loom-reimagined",
    );
  },
});

/** The file opens near the old place, and Loom says so there. */
export const OpeningRewrittenLines = meta.story({
  ...linesRewritten,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await linkIn(canvas, "count-lines.ts:4–6"));
    await expect(await canvas.findByRole("tab", { name: /count-lines\.ts/ })).toBeVisible();
    await waitFor(() => expect(canvasElement.querySelectorAll(".bg-chosen.cdr")).toHaveLength(3));
    await waitFor(() => expect(screen.getByText("These lines have changed")).toBeVisible());
  },
});

/** The same on a phone, where no card has said it before. The top bar has room for the file's name. */
export const OpeningRewrittenLinesOnAPhone = meta.story({
  ...linesRewritten,
  globals: phone,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await linkIn(canvas, "count-lines.ts:4–6"));
    await waitFor(() =>
      expect(canvasElement.querySelectorAll(".bg-chosen.cdr")).not.toHaveLength(0),
    );
    await waitFor(() => expect(screen.getByText("These lines have changed")).toBeVisible());
    const way = within(canvas.getByRole("navigation", { name: "Breadcrumb" }));
    const name = way.getByText("count-lines.ts").getBoundingClientRect();
    const end = canvas.getByRole("button", { name: "Ask Claude" }).getBoundingClientRect();
    await expect(name.right).toBeLessThanOrEqual(
      way.getByRole("list").getBoundingClientRect().right,
    );
    await expect(name.right).toBeLessThanOrEqual(end.left);
  },
});

const added = linked("src/git/checks.ts");
const inWork = thereAt(added.path, { checkout: { workspaceId: work.id } });
const onlyThere = linking(
  docOf(
    lineWith("The checks are read in ", linkOf(added), "."),
    line("They are asked for every half a minute."),
  ),
  [[added, inWork]],
);

/** It is marked with the Workspace's name and leads there, until that lands. */
export const AFileOnlyInAWorkspace = meta.story({
  ...onlyThere,
  play: async ({ canvas, loaded, userEvent }) => {
    const link = await linkIn(canvas, "checks.ts");
    await says(link, "checks.tsLand when the checks pass");
    await expect(link).toHaveAttribute(
      "href",
      `/projects/loom/workspaces/${work.id}/code?tab=file%3Asrc%2Fgit%2Fchecks.ts`,
    );
    await userEvent.hover(link);
    await expect(await theCard()).toHaveTextContent(
      "src/git/checks.tsOnly in “Land when the checks pass” until it landsloom-reimagined",
    );
    // Once it has landed it is asked for again.
    const queryClient = loaded.queryClient as QueryClient;
    const { queryKey } = fileNowQuery(added, null, project);
    await expect(queryClient.getQueryState(queryKey)?.fetchStatus).toBe("idle");
    queryClient.setQueryData(workspacesQuery.queryKey, (all) =>
      all?.map((each) => (each.id === work.id ? { ...each, state: "closed" } : each)),
    );
    await waitFor(() => expect(queryClient.getQueryState(queryKey)?.fetchStatus).toBe("fetching"));
  },
});

/** A long name is cut, on a phone too. */
export const AFileOnlyInAWorkspaceWithALongName = meta.story({
  ...linking(
    docOf(lineWith("The checks are read in ", linkOf(added), " every half a minute.")),
    [[added, inWork]],
    [
      {
        ...work,
        title: "Land a Workspace by itself as soon as every one of its checks has passed",
      },
    ],
  ),
  globals: phone,
});

/** Its Workspace closed without landing, or the Project's folder is behind. */
export const NotInThisProjectsCode = meta.story({
  ...linking(docOf(lineWith("The checks are read in ", linkOf(added), ".")), [
    [added, { state: "not-here" }],
  ]),
  play: async ({ canvas, userEvent }) => {
    const link = await linkIn(canvas, "checks.ts", "button");
    await says(link, "checks.tsnot in this Project's code");
    await userEvent.click(link);
    await expect(await screen.findByText("Not in this Project's code")).toBeVisible();
  },
});
export const NotInThisProjectsCodeOnAPhone = NotInThisProjectsCode.extend({ globals: phone });

const twenty = Array.from({ length: 20 }, (_, index) => linked(`src/part-${index + 1}.ts`));

/** Many links are there at once, by the names they were linked with; git is still at it. */
export const BeforeGitHasAnswered = meta.story({
  ...linking(docOf(...twenty.map((to) => lineWith("See ", linkOf(to), "."))), []),
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    await waitFor(() => expect(within(text).getAllByRole("link")).toHaveLength(20));
    await expect(await linkIn(canvas, "part-7.ts")).toHaveAttribute(
      "href",
      "/projects/loom/code?tab=file%3Asrc%2Fpart-7.ts",
    );
    // It takes too long over one, and finds another.
    const queryClient = loaded.queryClient as QueryClient;
    answer(queryClient, twenty[6]!, { state: "unknown" });
    answer(queryClient, twenty[7]!, thereAt("src/eighth.ts"));
    await expect(await linkIn(canvas, "eighth.ts")).toBeVisible();
    await says(await linkIn(canvas, "part-7.ts"), "part-7.ts");
  },
});

/** An address with lines, pasted after "See ", which say this today. Answers with the links there. */
async function pastingLines(
  { canvas, loaded, userEvent }: Parameters<NonNullable<typeof AFileThatMoved.input.play>>[0],
  said: string,
) {
  const queryClient = loaded.queryClient as QueryClient;
  const { queryKey } = fileNowQuery(pasted, null, project);
  queryClient.setQueryData(queryKey, thereAt(pasted.path, { lines: pasted.lines, words: said }));
  await caretAfter(canvas, "See");
  await userEvent.keyboard(" ");
  await paste(canvas, {
    "text/plain": `${window.location.origin}/projects/loom/code?tab=file%3Asrc%2Fcount-lines.ts&lines=L4`,
  });
  return () =>
    serverOf(loaded, page.id)
      .doc.firstChild!.children.filter((node) => linkTargetOf(node))
      .map(({ attrs }) => attrs);
}
const pasted = linked("src/count-lines.ts", { from: 4, to: 4 });
const pastedWith = (said: string) => ({ ...pasted, kind: undefined, words: said });

/** The link remembers what its lines say today. */
export const PastingAnAddressOfLines = meta.story({
  ...linking(docOf(line("See"), lineWith("As in ", linkOf(moved))), []),
  play: async (story) => {
    const { canvas, loaded, userEvent } = story;
    answer(
      loaded.queryClient as QueryClient,
      pasted,
      thereAt(pasted.path, { lines: pasted.lines }),
    );
    const links = await pastingLines(story, words);
    await waitFor(() => expect(links()).toEqual([pastedWith(words)]));
    // The caret goes on after it, and Undo knows only of what the person did.
    await userEvent.keyboard("!");
    await waitFor(() =>
      expect(serverOf(loaded, page.id).doc.firstChild!.lastChild!.text).toBe("!"),
    );
    await userEvent.keyboard("{Control>}z{/Control}");
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(links()).toEqual([]));
    // Done again, it is the link it was.
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await waitFor(() => expect(links()).toEqual([pastedWith(words)]));
    await expect(await linkIn(canvas, "count-lines.ts:4")).toBeVisible();
  },
});

/** Of very long lines it remembers the start. */
export const PastingAnAddressOfLongLines = meta.story({
  ...linking(docOf(line("See")), []),
  play: async (story) => {
    const long = `const all = [${"1, ".repeat(5000)}];`;
    const links = await pastingLines(story, long);
    await waitFor(() => expect(links()).toEqual([pastedWith(long.slice(0, 10_000))]));
    await expect(await linkIn(story.canvas, "count-lines.ts:4")).toBeVisible();
  },
});
