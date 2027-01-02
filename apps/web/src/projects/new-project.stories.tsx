import type { Project, ProjectAddInput } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, cornerMore, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { garden, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { sampleBackups, sampleKeptBackups } from "../../.storybook/story-data.ts";
import { backupsQuery } from "../backups/backups-query.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { host } from "../host.ts";
import { orpc } from "../rpc/client.ts";
import { useNew } from "../shell/new-store.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { projectsQuery } from "./projects-query.ts";

// Making a Project, and giving one its repository later, in the frame. The
// server's part is played here, its refusals in its own words
// (apps/server/src/projects/projects.ts).

const added = fn();
const repositoryAdded = fn();

/** The server takes every folder but these. */
const refusals: Record<string, string> = {
  "/home/ada/photos": "/home/ada/photos isn't inside a git repository",
  "/home/ada/loom": "/home/ada/loom is already in Loom, as the Project loom-reimagined",
  "/root/plans": "Loom can't read /root/plans: your account isn't allowed to open it",
};
const take = (path: string | undefined) => {
  const refusal = refusals[path ?? ""];
  if (refusal) throw new Error(refusal);
  return path === undefined ? { path: null, baseBranch: null } : { path, baseBranch: "main" };
};

const server = seeded((queryClient: QueryClient) => {
  added.mockReset();
  repositoryAdded.mockReset();
  queryClient.setMutationDefaults(orpc.project.add.mutationKey(), {
    mutationFn: async (input: ProjectAddInput): Promise<Project> => {
      added(input);
      return { ...garden, ...take(input.path), id: "garden-planner", name: input.name!.trim() };
    },
  });
  queryClient.setMutationDefaults(orpc.project.addRepository.mutationKey(), {
    mutationFn: async (input: { id: string; path: string }): Promise<Project> => {
      repositoryAdded(input);
      const after = { ...garden, ...take(input.path) };
      seedCheckoutFiles(queryClient, { projectId: input.id });
      queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (all) =>
        all?.map((each) => (each.id === input.id ? after : each)),
      );
      return after;
    },
  });
});

const empty = seeded((queryClient: QueryClient) => {
  queryClient.setQueryData(projectsQuery.queryKey, []);
  queryClient.setQueryData(workspacesQuery.queryKey, []);
  queryClient.setQueryData(sessionsQuery.queryKey, []);
});

const withGarden = seeded((queryClient: QueryClient) =>
  queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (all) => [...all!, garden]),
);

/** The desktop window, whose picker answers `folder`. */
const inDesktopApp = (folder: string | null) => () => {
  const { has, pickFolder } = host;
  host.has = (capability) => capability === "folderPicker" || has(capability);
  host.pickFolder = async () => folder;
  return () => Object.assign(host, { has, pickFolder });
};

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: [seeded(seedSidebar), server],
});

type Canvas = ReturnType<typeof within>;
const first = "What is your first Project called?";
const mainOf = async (canvas: Canvas) => within(await canvas.findByRole("main"));
const body = () => within(document.body);

/** An empty Loom asks one thing. */
export const AnEmptyLoom = meta.story({
  ...appAt("/"),
  beforeEach: empty,
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByRole("heading", { level: 1, name: first })).toBeVisible();
    await expect(main.getByRole("textbox", { name: first })).toHaveFocus();
    await expect(main.getByRole("button", { name: "Create Project" })).toBeDisabled();
    // There is nothing yet to chat about or to change.
    await expect(main.getAllByRole("textbox")).toHaveLength(1);
  },
});

/** Who used Loom before starts from a backup: a dialog asks for its folder. */
export const AnEmptyLoomFromABackup = meta.story({
  ...appAt("/"),
  beforeEach: [
    empty,
    seeded((queryClient: QueryClient) => {
      queryClient.setMutationDefaults(orpc.backup.look.mutationKey(), {
        mutationFn: async (input: unknown) => ({
          folder: (input as { folder: string }).folder,
          backups: sampleKeptBackups
            .slice(1, 4)
            .map(({ name, madeAt, size }) => ({ name, madeAt, size })),
        }),
      });
      queryClient.setQueryData(backupsQuery.queryKey, { ...sampleBackups, secondCopy: null });
    }),
  ],
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByText(/^Used Loom before\?/)).toBeVisible();
    await userEvent.click(main.getByRole("button", { name: "Restore a backup" }));
    const dialog = within(await body().findByRole("dialog"));
    await userEvent.type(
      dialog.getByRole("textbox", { name: "Folder with backups" }),
      "/media/ada/disk/loom{Enter}",
    );
    const list = await dialog.findByRole("list", { name: "Backups" });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  },
});

/** The same on a phone. */
export const AnEmptyLoomOnAPhone = meta.story({
  ...appAt("/"),
  globals: { viewport: { value: "phone" } },
  beforeEach: empty,
  play: async ({ canvas, canvasElement, userEvent }) => {
    const main = await mainOf(canvas);
    // The keyboard stays away until it is asked for.
    await expect(await main.findByRole("textbox", { name: first })).not.toHaveFocus();
    await userEvent.click(main.getByRole("button", { name: "Add a repository folder" }));
    await userEvent.type(
      main.getByRole("textbox", { name: "Repository folder" }),
      "/home/ada/code/garden-planner",
    );
    const root = canvasElement.ownerDocument.documentElement;
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  },
});

/** A name alone makes a Project, and it opens. */
export const ANameAlone = meta.story({
  ...appAt("/"),
  beforeEach: empty,
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    await userEvent.type(await main.findByRole("textbox", { name: first }), "Garden{Enter}");
    await expect(await main.findByRole("heading", { level: 1, name: "Garden" })).toBeVisible();
    await expect(added).toHaveBeenCalledOnce();
    await expect(added).toHaveBeenCalledWith({ name: "Garden" });
    await expect(main.getByText(/^With a repository/)).toBeVisible();
  },
});

/** The first Project with a folder, picked in the desktop window: its name is offered. */
export const TheFirstWithAFolder = meta.story({
  ...appAt("/"),
  beforeEach: [empty, inDesktopApp("D:\\code\\garden-planner")],
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    await userEvent.click(await main.findByRole("button", { name: "Choose a repository folder" }));
    await expect(await main.findByRole("textbox", { name: "Repository folder" })).toHaveValue(
      "D:\\code\\garden-planner",
    );
    await expect(main.getByRole("textbox", { name: first })).toHaveValue("garden-planner");
    // Left out again, what it offered goes with it.
    await userEvent.click(main.getByRole("button", { name: "Leave the repository out" }));
    await expect(main.getByRole("textbox", { name: first })).toHaveValue("");
    await expect(main.getByRole("button", { name: "Choose a repository folder" })).toHaveFocus();
    await userEvent.click(main.getByRole("button", { name: "Choose a repository folder" }));
    await expect(await main.findByRole("button", { name: "Create Project" })).toBeEnabled();
  },
});

/** A browser has no picker: the person types the path, and a name of their own stays. */
export const AFolderTyped = meta.story({
  ...appAt("/"),
  beforeEach: empty,
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    const name = await main.findByRole("textbox", { name: first });
    await userEvent.type(name, "Garden");
    await userEvent.click(main.getByRole("button", { name: "Add a repository folder" }));
    const folder = main.getByRole("textbox", { name: "Repository folder" });
    await expect(folder).toHaveFocus();
    await userEvent.type(folder, "/home/ada/code/garden-planner");
    await expect(name).toHaveValue("Garden");
    await userEvent.click(main.getByRole("button", { name: "Create Project" }));
    await expect(await main.findByRole("heading", { level: 1, name: "Garden" })).toBeVisible();
    await expect(added).toHaveBeenCalledOnce();
    await expect(added).toHaveBeenCalledWith({
      name: "Garden",
      path: "/home/ada/code/garden-planner",
    });
    // It has a repository: a message box, and its code.
    await expect(main.getByRole("form", { name: "Start a Chat" })).toBeVisible();
  },
});

/** Asks for a Project in `path`, and is refused. */
const refused = async (type: (field: HTMLElement, text: string) => Promise<void>, path: string) => {
  const dialog = await body().findByRole("dialog", { name: "What is the Project called?" });
  const form = within(dialog);
  form.getByRole("button", { name: "Add a repository folder" }).click();
  const folder = await form.findByRole("textbox", { name: "Repository folder" });
  await type(folder, `${path}{Enter}`);
  const why = `${refusals[path]}.`;
  await expect(await form.findByRole("alert")).toHaveTextContent(why);
  await expect(folder).toHaveAccessibleDescription(why);
  // Nothing was made, and what is filled in stays.
  await expect(folder).toHaveValue(path);
  await expect(form.getByRole("button", { name: "Create Project" })).toBeEnabled();
  return { folder, form };
};
const newProject = {
  ...appAt("/projects/loom"),
  beforeEach: () => {
    useNew.setState({ addingProject: true });
  },
};

/** New Project asks the same, over the page. */
export const NewProject = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = within(await canvas.findByRole("navigation", { name: "Sidebar" }));
    await userEvent.click(nav.getByRole("button", { name: "New Project" }));
    const dialog = await body().findByRole("dialog", { name: "What is the Project called?" });
    const name = within(dialog).getByRole("textbox", { name: "What is the Project called?" });
    await waitFor(() => expect(name).toHaveFocus());
    await expect(within(dialog).getByText(/You can add one later/)).toBeVisible();
  },
});

/** The folder isn't a repository. Changing it takes the refusal away. */
export const NotARepository = meta.story({
  ...newProject,
  play: async ({ userEvent }) => {
    const { folder, form } = await refused(userEvent.type, "/home/ada/photos");
    await userEvent.type(folder, "x");
    await expect(form.queryByRole("alert")).toBeNull();
    await userEvent.type(folder, "{Backspace}{Enter}");
    await expect(await form.findByRole("alert")).toBeVisible();
  },
});

/** The repository is another Project's already. */
export const AlreadyInLoom = meta.story({
  ...newProject,
  play: async ({ userEvent }) => {
    await refused(userEvent.type, "/home/ada/loom");
  },
});

/** The folder can't be read. */
export const CantBeRead = meta.story({
  ...newProject,
  play: async ({ userEvent }) => {
    await refused(userEvent.type, "/root/plans");
  },
});

const tree = async (canvas: Canvas) =>
  within(await canvas.findByRole("list", { name: "Projects" }));

/** A Project without a repository, on its page and in the tree: no code and no Workspaces. */
export const WithoutARepository = meta.story({
  ...appAt("/projects/garden"),
  beforeEach: withGarden,
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByRole("heading", { level: 1, name: "Garden" })).toBeVisible();
    await expect(main.getByRole("form", { name: "Start a Chat" })).toBeVisible();
    await expect(main.queryByRole("button", { name: "New Workspace" })).toBeNull();
    const bar = within(canvas.getByRole("banner"));
    await expect(bar.queryByRole("link", { name: "Code" })).toBeNull();
    const rows = await tree(canvas);
    await expect(rows.getByRole("link", { name: "Garden" })).toBeVisible();
    await expect(rows.queryByRole("list", { name: "In Garden" })).toBeNull();
    rows.getByRole("link", { name: "Garden" }).focus();
    await expect(rows.getByRole("button", { name: "New in Garden" })).toBeVisible();
    await expect(
      within(main.getByRole("list", { name: "Start with" })).getAllByRole("button"),
    ).toHaveLength(4);
    // New still offers a Workspace, in a Project that can have one.
    await userEvent.click(canvas.getByRole("button", { name: "New" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Workspace" }));
    const dialog = within(await body().findByRole("dialog", { name: "New Workspace" }));
    const picker = dialog.getByRole("button", { name: "Project: loom-reimagined" });
    await userEvent.click(picker);
    const items = await body().findAllByRole("menuitem");
    await expect(items.map((item) => item.textContent)).not.toContain("Garden");
    await userEvent.keyboard("{Escape}{Escape}");
    await waitFor(() => expect(body().queryByRole("dialog")).toBeNull());
  },
});

/** Its page on a phone. */
export const WithoutARepositoryOnAPhone = meta.story({
  ...appAt("/projects/garden"),
  globals: { viewport: { value: "phone" } },
  beforeEach: withGarden,
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByRole("button", { name: "Add a repository…" })).toBeVisible();
  },
});

/** The address of its code leads nowhere. */
export const ItsCode = meta.story({
  ...appAt("/projects/garden/code"),
  beforeEach: withGarden,
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByRole("heading", { name: "Nothing here" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Favorite" })).toBeNull();
  },
});

/** Its settings: a name and its instructions, and no more until it has a repository. */
export const ItsSettings = meta.story({
  ...appAt("/projects/garden/settings"),
  beforeEach: withGarden,
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    const form = within(await main.findByRole("form", { name: "Project settings" }));
    const fields = form.getAllByRole("textbox");
    await expect(fields).toHaveLength(2);
    await expect(fields[0]).toHaveAccessibleName(/^Name/);
    await expect(fields[1]).toHaveAccessibleName(/^Instructions for Claude/);
    await expect(form.getByRole("button", { name: "Add a repository…" })).toBeVisible();
  },
});

/** Search lists it, but no code of it. */
export const InSearch = meta.story({
  ...appAt("/projects/garden"),
  beforeEach: withGarden,
  play: async ({ canvas, userEvent }) => {
    await mainOf(canvas);
    await userEvent.click(await canvas.findByRole("button", { name: /^Search/ }));
    const search = within(await body().findByRole("dialog"));
    await userEvent.type(search.getByRole("combobox"), "garden");
    const options = (await search.findAllByRole("option")).map((option) => option.textContent);
    await expect(options.slice(0, 2)).toEqual(["GardenProject", "Project settingsGarden"]);
    await expect(options).not.toContain("CodeGarden");
    // What Claude or a shortcut would do in its repository isn't listed either.
    await expect(options).not.toContain("Show the files");
  },
});

/** Home of a Loom where no Project has a repository: Claude is asked in it all the same. */
export const HomeWithoutRepositories = meta.story({
  ...appAt("/"),
  beforeEach: [
    empty,
    seeded((queryClient: QueryClient) =>
      queryClient.setQueryData(projectsQuery.queryKey, [garden]),
    ),
  ],
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByRole("form", { name: "Start a Chat" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Project: Garden" })).toBeVisible();
  },
});

/** Opens "Add a repository…" from the Project's "…" over its page. */
const askForRepository = async (canvas: Canvas, click: (element: Element) => Promise<void>) => {
  await click(await cornerMore(canvas));
  await click(await body().findByRole("menuitem", { name: "Add a repository…" }));
  return within(await body().findByRole("dialog", { name: "Add a repository to Garden" }));
};

/** "Add a repository…", in the "…" of a Project without one. */
export const AddingARepository = meta.story({
  ...appAt("/projects/garden"),
  beforeEach: withGarden,
  play: async ({ canvas, userEvent }) => {
    const dialog = await askForRepository(canvas, userEvent.click);
    const folder = dialog.getByRole("textbox", { name: "Repository folder" });
    await waitFor(() => expect(folder).toHaveFocus());
    await expect(dialog.getByRole("button", { name: "Add repository" })).toBeDisabled();
    await userEvent.type(folder, "/home/ada/photos{Enter}");
    await expect(await dialog.findByRole("alert")).toHaveTextContent(/isn't inside a git/);
  },
});

/** Afterwards it has code in the tree and Workspaces, and nothing more to add. */
export const ARepositoryAdded = meta.story({
  ...appAt("/projects/garden"),
  beforeEach: [withGarden, inDesktopApp("/home/ada/code/garden-planner")],
  play: async ({ canvas, userEvent }) => {
    const dialog = await askForRepository(canvas, userEvent.click);
    await userEvent.click(dialog.getByRole("button", { name: "Choose a folder" }));
    const add = dialog.getByRole("button", { name: "Add repository" });
    await waitFor(() => expect(add).toBeEnabled());
    await userEvent.click(add);
    await waitFor(() => expect(body().queryByRole("dialog")).toBeNull());
    await expect(repositoryAdded).toHaveBeenCalledOnce();
    await expect(repositoryAdded).toHaveBeenCalledWith({
      id: "garden",
      path: "/home/ada/code/garden-planner",
    });
    const main = await mainOf(canvas);
    await expect(await main.findByRole("form", { name: "Start a Chat" })).toBeVisible();
    await expect(main.getByRole("button", { name: "New Workspace" })).toBeVisible();
    const inGarden = within((await tree(canvas)).getByRole("list", { name: "In Garden" }));
    await expect(inGarden.getByRole("link", { name: "Code" })).toBeVisible();
    await userEvent.click(await cornerMore(canvas));
    const items = await body().findAllByRole("menuitem");
    await expect(items.map((item) => item.textContent)).toEqual([
      "New Template",
      "Project settings",
      "Import…",
      "Export…It has no Pages.",
      "Remove from Loom",
    ]);
    await userEvent.keyboard("{Escape}");
  },
});
