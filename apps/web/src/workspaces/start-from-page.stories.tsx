import type { CreateFromResults, Page, Project, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { ORPCError } from "@orpc/client";
import { expect, fn, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import { writtenIn } from "../../.storybook/message-box.ts";
import preview from "../../.storybook/preview.tsx";
import {
  garden,
  ids,
  sampleWorkspace,
  workspaces,
  workspaceSessions,
} from "../../.storybook/sidebar-data.ts";
import { kitchen, kitchenGone } from "../../.storybook/trash-data.ts";
import { writingOn } from "../../.storybook/page-story.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { docOf, line, pageIds, samplePage } from "../pages/page-samples.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { useNew } from "../shell/new-store.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { useNewWorkspaceStore } from "./new-workspace-store.ts";
import { seedWorkspaceStream, workspacesQuery } from "./workspaces-query.ts";

// A Workspace from a Page, in the frame: the button that starts one, New Workspace with
// all of it filled in, and the lines under the Page's title.

const phone = { viewport: { value: "phone" } };
const day = 24 * 60 * 60_000;

const landing = samplePage(pageIds.plan, "Make the landing page faster", 20, { icon: "🚀" });
const text = docOf(
  line("Visitors on a phone wait four seconds for the first picture."),
  line("Show the title and the button first, and load the pictures as they come into view."),
);
/** In a Project without a repository. */
const watering = samplePage(pageIds.workspace, "Water the beds by the forecast", 20, {
  icon: "🌱",
  projectId: garden.id,
});
const wateringText = docOf(line("Skip a day when it rains more than five millimetres."));

const from = (page: Page, workspace: Workspace, more: Partial<Workspace> = {}): Workspace => ({
  ...workspace,
  source: { kind: "page", pageId: page.id },
  ...more,
});
const of = (id: string) => workspaces.find((each) => each.id === id)!;

/** These start from the Page, beside those the sidebar has. */
const withStarted = (...started: Workspace[]) =>
  seeded((queryClient) => {
    queryClient.setQueryData<Workspace[]>(workspacesQuery.queryKey, (all) => [
      ...all!.filter(({ id }) => started.every((each) => each.id !== id)),
      ...started,
    ]);
    const undo = started.map((workspace) =>
      seedWorkspaceStream({
        workspace,
        output: { setup: "", check: "" },
        sessions: workspaceSessions.filter(({ workspaceId }) => workspaceId === workspace.id),
      }),
    );
    return () => {
      for (const each of undo) each();
    };
  });

/** What Create asks the server for; it doesn't answer. */
const create = fn((_input: unknown) => new Promise<Workspace>(() => {}));

const nothingFound: CreateFromResults = {
  items: [],
  branches: [],
  elsewhere: null,
  githubError: null,
};

const resetStores = () => {
  useComposerStore.setState(useComposerStore.getInitialState());
  useNewWorkspaceStore.setState(useNewWorkspaceStore.getInitialState());
};

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: [
    ({ loaded }) => {
      create.mockReset();
      create.mockImplementation(() => new Promise<Workspace>(() => {}));
      (loaded.queryClient as QueryClient).setMutationDefaults(orpc.workspace.create.mutationKey(), {
        mutationFn: create,
      });
      resetStores();
      return resetStores;
    },
  ],
});

/** At the Page, once its server is in the story, and then what else the story holds. */
const at = (page: Page, doc: typeof text, ...more: ReturnType<typeof seeded>[]) => {
  const story = writingOn(page, doc);
  return {
    ...story,
    beforeEach: [
      story.beforeEach,
      seeded((queryClient) => {
        queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (all) => [...all!, garden]);
        for (const projectId of ["loom", "docs"]) {
          queryClient.setQueryData(
            orpc.workspace.createFrom.queryKey({ input: { projectId, query: "", among: "all" } }),
            nothingFound,
          );
          queryClient.setQueryData(orpc.workspace.baseBranches.queryKey({ input: { projectId } }), {
            default: "main",
            branches: [{ name: "main", remote: true }],
            prefix: "pascalklassen",
          });
        }
      }),
      ...more,
    ],
  };
};

type Canvas = ReturnType<typeof within>;
const barOf = async (canvas: Canvas) => within(await canvas.findByRole("banner"));
const menuItem = (name: string) =>
  within(document.body).findByRole("menuitem", { name }) as Promise<HTMLElement>;
const openMenu = async (canvas: Canvas, userEvent: { click: (on: Element) => Promise<void> }) =>
  userEvent.click(
    await (await barOf(canvas)).findByRole("button", { name: /^More for Make the landing/ }),
  );

async function newWorkspace() {
  const dialog = await within(document.body).findByRole("dialog", { name: "New Workspace" });
  // Faded in, so the accessibility check reads its colours whole.
  await waitFor(() => expect(dialog.getAnimations().length).toBe(0));
  return within(dialog);
}

/** The Page's lines, as the row for each reads. */
async function linesOf(canvas: Canvas) {
  const list = await canvas.findByRole("list", { name: "Workspaces from this Page" });
  return within(list).getAllByRole("listitem");
}

/** No Workspace yet: the top bar has the way to start one, and the Page no lines. */
export const StartWorkspace = meta.story({
  ...at(landing, text),
  play: async ({ canvas }) => {
    const bar = await barOf(canvas);
    await expect(await bar.findByRole("button", { name: "Start Workspace" })).toBeVisible();
    await expect(canvas.queryByRole("list", { name: "Workspaces from this Page" })).toBeNull();
  },
});

/** New Workspace opens with the Page picked, its title as the name and a first message: Enter starts it. */
export const EverythingFilledIn = meta.story({
  ...at(landing, text),
  play: async ({ canvas, userEvent }) => {
    const bar = await barOf(canvas);
    await userEvent.click(await bar.findByRole("button", { name: "Start Workspace" }));
    const dialog = await newWorkspace();
    await expect(
      dialog.getByRole("button", { name: "Remove Make the landing page faster" }),
    ).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
      "Make the landing page faster",
    );
    await expect(writtenIn(dialog.getByRole("textbox", { name: "First message" }))).toBe(
      "Do what this Page describes.",
    );
    await expect(
      await dialog.findByText("pascalklassen/make-the-landing-page-faster"),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Create/ })).toHaveFocus();
  },
});

export const EnterStartsIt = meta.story({
  ...at(landing, text),
  play: async ({ canvas, userEvent }) => {
    const bar = await barOf(canvas);
    await userEvent.click(await bar.findByRole("button", { name: "Start Workspace" }));
    await newWorkspace();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    // Nothing for GitHub names the Page: only Loom knows it as the Source.
    await expect(create.mock.lastCall![0]).toEqual({
      projectId: "loom",
      name: "Make the landing page faster",
      text: "Do what this Page describes.",
      source: { kind: "page", pageId: landing.id },
      runSetup: true,
      permissionMode: "ask",
    });
  },
});

/** Left out again: the name and the message it brought go with it. */
export const ThePageLeftOut = meta.story({
  ...at(landing, text),
  play: async ({ canvas, userEvent }) => {
    const bar = await barOf(canvas);
    await userEvent.click(await bar.findByRole("button", { name: "Start Workspace" }));
    const dialog = await newWorkspace();
    await userEvent.click(
      dialog.getByRole("button", { name: "Remove Make the landing page faster" }),
    );
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("");
    await expect(writtenIn(dialog.getByRole("textbox", { name: "First message" }))).toBe("");
    // It is one of the Pages to pick, as any other.
    await expect(
      await dialog.findByRole("option", { name: "Make the landing page faster" }),
    ).toBeVisible();
  },
});

/** Its Project has no repository, so the person picks the one to change; the rest comes along. */
export const WithoutARepository = meta.story({
  ...at(watering, wateringText),
  play: async ({ canvas, userEvent }) => {
    const bar = await barOf(canvas);
    await userEvent.click(await bar.findByRole("button", { name: "Start Workspace" }));
    const dialog = await newWorkspace();
    await expect(
      dialog.getByText("“Garden” has no repository. Pick the Project to change."),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Pick a Project" })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
      "Water the beds by the forecast",
    );
    // Its prefix comes with the Project.
    await expect(dialog.getByText("Named after the Workspace")).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Create/ })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "loom-reimagined" })).toHaveFocus();
  },
});

export const TheProjectPicked = meta.story({
  ...at(watering, wateringText),
  play: async ({ canvas, userEvent }) => {
    const bar = await barOf(canvas);
    await userEvent.click(await bar.findByRole("button", { name: "Start Workspace" }));
    const before = await newWorkspace();
    await userEvent.click(before.getByRole("button", { name: "loom-docs" }));
    const dialog = await newWorkspace();
    await expect(dialog.getByRole("button", { name: "Project: loom-docs" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Create/ })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(create.mock.lastCall?.[0]).toMatchObject({
        projectId: "docs",
        name: "Water the beds by the forecast",
        text: "Do what this Page describes.",
        source: { kind: "page", pageId: watering.id },
      }),
    );
  },
});

/** No Project has a repository: the way to give this one its own. */
export const NoRepositoryAnywhere = meta.story({
  ...at(
    watering,
    wateringText,
    seeded((queryClient) => {
      queryClient.setQueryData(projectsQuery.queryKey, [garden]);
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    const bar = await barOf(canvas);
    await userEvent.click(await bar.findByRole("button", { name: "Start Workspace" }));
    const dialog = await newWorkspace();
    await expect(
      dialog.getByText("“Garden” has no repository. No other Project has one yet."),
    ).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Add a repository…" }));
    await expect(
      await within(document.body).findByRole("dialog", { name: /repository/i }),
    ).toBeVisible();
  },
});

/** Another window makes one from the Page while this one asks, so the server refuses. */
function anotherIsFaster(loaded: Record<string, unknown>) {
  const queryClient = loaded.queryClient as QueryClient;
  const other = from(landing, of(ids.working));
  create.mockImplementation(async () => {
    queryClient.setQueryData<Workspace[]>(workspacesQuery.queryKey, (all) =>
      all!.map((each) => (each.id === other.id ? other : each)),
    );
    throw new ORPCError("CONFLICT", {
      message:
        "“Make the landing page faster” already has an open Workspace, “Make the app fit a phone”. A Page has one at a time.",
      data: { reason: "page-has-workspace" },
    });
  });
}

/** Another window was faster: the words say so, with the way to the one that is open. */
export const AnotherWindowWasFaster = meta.story({
  ...at(landing, text),
  play: async ({ canvas, userEvent, loaded }) => {
    anotherIsFaster(loaded);
    const bar = await barOf(canvas);
    await userEvent.click(await bar.findByRole("button", { name: "Start Workspace" }));
    const dialog = await newWorkspace();
    await userEvent.keyboard("{Enter}");
    // Said once, where the Page is, and what was filled in is still there.
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      "“Make the landing page faster” already has an open Workspace.",
    );
    await expect(dialog.getAllByRole("alert")).toHaveLength(1);
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
      "Make the landing page faster",
    );
    await expect(dialog.getByRole("button", { name: /^Create/ })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Open Workspace" })).toBeVisible();
  },
});

export const ToTheFasterOne = meta.story({
  ...at(landing, text),
  play: async ({ canvas, userEvent, loaded }) => {
    anotherIsFaster(loaded);
    const bar = await barOf(canvas);
    await userEvent.click(await bar.findByRole("button", { name: "Start Workspace" }));
    await newWorkspace();
    await userEvent.keyboard("{Enter}");
    const dialog = await newWorkspace();
    await userEvent.click(await dialog.findByRole("button", { name: "Open Workspace" }));
    await expect(
      await canvas.findByRole("heading", { name: "Make the app fit a phone", level: 1 }),
    ).toBeVisible();
    // New Workspace is empty for the next one.
    await expect(useNewWorkspaceStore.getState().drafts["loom"]).toMatchObject({
      picked: null,
      name: "",
    });
  },
});

/** One is open: the button goes there, and the line under the title says how it is doing. */
export const OneLine = meta.story({
  ...at(landing, text, withStarted(from(landing, of(ids.working)))),
  play: async ({ canvas }) => {
    const bar = await barOf(canvas);
    const open = await bar.findByRole("button", { name: "Open Workspace" });
    await expect(bar.queryByRole("button", { name: "Start Workspace" })).toBeNull();
    const [only, ...others] = await linesOf(canvas);
    await expect(others).toEqual([]);
    await expect(only).toHaveTextContent("Make the app fit a phone");
    await expect(only).toHaveTextContent("Working");
    await expect(within(only!).getByRole("link")).toHaveAttribute(
      "href",
      `/projects/loom/workspaces/${ids.working}`,
    );
    await expect(open).toBeVisible();
  },
});

/** "Open Workspace" goes to it. */
export const OpenWorkspace = meta.story({
  ...at(landing, text, withStarted(from(landing, of(ids.idle)))),
  play: async ({ canvas, userEvent }) => {
    const bar = await barOf(canvas);
    await userEvent.click(await bar.findByRole("button", { name: "Open Workspace" }));
    await expect(
      await canvas.findByRole("heading", { name: "Rename the Chat page", level: 1 }),
    ).toBeVisible();
    await expect(
      canvas.getByRole("link", { name: "Started from Make the landing page faster" }),
    ).toBeVisible();
  },
});

/** Picked in New Workspace, a Page with an open one leads there too. */
export const PickingAPageThatHasOne = meta.story({
  ...at(landing, text, withStarted(from(landing, of(ids.idle)))),
  play: async ({ canvas, userEvent }) => {
    await barOf(canvas);
    useNew.getState().setWorkspaceIn("loom");
    const dialog = await newWorkspace();
    await userEvent.click(
      await dialog.findByRole("option", { name: /^Make the landing page faster Open Workspace$/ }),
    );
    await expect(
      await canvas.findByRole("heading", { name: "Rename the Chat page", level: 1 }),
    ).toBeVisible();
  },
});

const daysAgo = (days: number) => ({
  createdAt: Date.now() - days * day - 60 * 60_000,
  updatedAt: Date.now() - days * day,
});
const five = [
  from(landing, of(ids.landed), { title: "Load the pictures late", ...daysAgo(5) }),
  from(landing, of(ids.closed), { title: "Try it without a framework", ...daysAgo(3) }),
  from(landing, of(ids.failed), { title: "Measure it on a phone", ...daysAgo(2) }),
  from(landing, of(ids.landed), {
    id: "1a000000-0000-4000-8000-0000000000f1",
    title: "Send smaller pictures to phones and to everyone on a slow connection",
    ...daysAgo(1),
  }),
  from(landing, of(ids.idle), { title: "Make the landing page faster", ...daysAgo(0) }),
];

/** Five of them, the newest first: three show, and the rest on asking. */
export const FiveLines = meta.story({
  ...at(landing, text, withStarted(...five)),
  play: async ({ canvas }) => {
    const lines = await linesOf(canvas);
    await expect(lines).toHaveLength(3);
    for (const [index, words] of [
      ["Make the landing page faster", "Ready to land"],
      ["Send smaller pictures", "Landed"],
      ["Measure it on a phone", "Couldn't start"],
    ].entries()) {
      for (const each of words) await expect(lines[index]).toHaveTextContent(each);
    }
    await expect(canvas.getByRole("button", { name: "Show 2 more" })).toBeVisible();
  },
});

export const AllFiveLines = meta.story({
  ...at(landing, text, withStarted(...five)),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Show 2 more" }));
    const lines = await linesOf(canvas);
    await expect(lines).toHaveLength(5);
    await expect(lines[4]).toHaveTextContent("Load the pictures late");
    // The button is gone: the first line it showed has the focus.
    await expect(within(lines[3]!).getByRole("link")).toHaveFocus();
    await expect(canvas.queryByRole("button", { name: /^Show/ })).toBeNull();
  },
});

/** Started in other Projects, one of which was removed since: its line stays, and says where it is. */
export const InOtherProjects = meta.story({
  ...at(
    landing,
    text,
    withStarted(
      from(landing, of(ids.docs), {
        title: "Say in the docs that it is faster",
        ...daysAgo(1),
      }),
      sampleWorkspace("1a000000-0000-4000-8000-0000000000f2", "The same for the planner", 0, {
        ...daysAgo(4),
        projectId: kitchen.id,
        source: { kind: "page", pageId: landing.id },
        state: "closed",
      }),
    ),
    seeded((queryClient) => {
      queryClient.setQueryData(trashQuery.queryKey, [kitchenGone]);
    }),
  ),
  play: async ({ canvas }) => {
    const [docs, planner] = await linesOf(canvas);
    await expect(docs).toHaveTextContent("loom-docs");
    await expect(planner).toHaveTextContent("The same for the planner");
    await expect(planner).toHaveTextContent("Kitchen, in the Trash");
  },
});

/** The line of a Workspace whose Project is in the Trash leads to where it can be restored. */
export const ToTheRemovedProject = meta.story({
  ...InOtherProjects.input,
  play: async ({ canvas, userEvent }) => {
    const [, planner] = await linesOf(canvas);
    await userEvent.click(within(planner!).getByRole("link"));
    await expect(await canvas.findByRole("button", { name: "Restore" })).toBeVisible();
  },
});

/** On a phone the way to start one is in "…". */
export const OnAPhone = meta.story({
  ...at(landing, text, withStarted(...five.slice(0, 4))),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await expect(
      (await barOf(canvas)).queryByRole("button", { name: "Start Workspace" }),
    ).toBeNull();
    await openMenu(canvas, userEvent);
    await expect(await menuItem("Start Workspace")).toBeVisible();
  },
});

export const OpenWorkspaceOnAPhone = meta.story({
  ...at(landing, text, withStarted(...five)),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await openMenu(canvas, userEvent);
    await userEvent.click(await menuItem("Open Workspace"));
    // The Page has the same title: only the Workspace has the way back to it.
    await expect(
      await canvas.findByRole("link", { name: "Started from Make the landing page faster" }),
    ).toBeVisible();
  },
});

/** Everything filled in is in view, down to the first message; the results open once the person goes to them. */
export const EverythingFilledInOnAPhone = meta.story({
  ...at(landing, text),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await openMenu(canvas, userEvent);
    await userEvent.click(await menuItem("Start Workspace"));
    const dialog = await newWorkspace();
    const message = dialog.getByRole("textbox", { name: "First message" });
    await expect(writtenIn(message)).toBe("Do what this Page describes.");
    const footer = dialog.getByRole("button", { name: /^Create/ }).parentElement!;
    await expect(message.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      footer.getBoundingClientRect().top,
    );
    await expect(dialog.queryByRole("group", { name: "Results" })).toBeNull();
  },
});

export const PickingAnotherOnAPhone = meta.story({
  ...at(landing, text),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await openMenu(canvas, userEvent);
    await userEvent.click(await menuItem("Start Workspace"));
    const dialog = await newWorkspace();
    await userEvent.click(dialog.getByRole("tab", { name: "Pages" }));
    await expect(dialog.getByRole("group", { name: "Results" })).toBeVisible();
    await expect(
      dialog.getByRole("option", { name: "Make the landing page faster" }),
    ).toBeVisible();
  },
});

export const WithoutARepositoryOnAPhone = meta.story({
  ...at(watering, wateringText),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await (await barOf(canvas)).findByRole("button", { name: /^More for Water the beds/ }),
    );
    await userEvent.click(await menuItem("Start Workspace"));
    const dialog = await newWorkspace();
    await expect(
      dialog.getByText("“Garden” has no repository. Pick the Project to change."),
    ).toBeVisible();
  },
});
