import type { Project, ProjectUpdateInput } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { garden, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { orpc } from "../rpc/client.ts";
import { projectsQuery } from "./projects-query.ts";

// A Project's settings, in the frame. Saving is answered as the server answers it.

const updated = fn();

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: [
    seeded(seedSidebar),
    seeded((queryClient: QueryClient) => {
      updated.mockReset();
      queryClient.setQueryData(
        orpc.workspace.baseBranches.queryKey({ input: { projectId: "loom" } }),
        {
          default: "main",
          branches: [
            { name: "main", remote: true },
            { name: "develop", remote: true },
            { name: "try-things", remote: false },
          ],
          prefix: null,
        },
      );
      queryClient.setMutationDefaults(orpc.project.update.mutationKey(), {
        mutationFn: async (input: ProjectUpdateInput) => {
          updated(input);
          const projects = queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (all) =>
            all?.map((each) => (each.id === input.id ? ({ ...each, ...input } as Project) : each)),
          );
          return projects!.find((each) => each.id === input.id)!;
        },
      });
    }),
  ],
});

type Canvas = ReturnType<typeof within>;
const form = async (canvas: Canvas) =>
  within(await canvas.findByRole("form", { name: "Project settings" }));

/** From the Project's "…": its name, its base branch and its commands. */
export const FromTheMenu = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = within(await canvas.findByRole("navigation", { name: "Sidebar" }));
    nav.getByRole("link", { name: "loom-reimagined" }).focus();
    await userEvent.click(nav.getByRole("button", { name: "More for loom-reimagined" }));
    await userEvent.click(
      await within(document.body).findByRole("menuitem", { name: "Project settings" }),
    );
    const settings = await form(canvas);
    await expect(settings.getByRole("textbox", { name: /^Name/ })).toHaveValue("loom-reimagined");
    await expect(settings.getByRole("button", { name: "Base branch: main" })).toBeVisible();
    await expect(settings.getByRole("textbox", { name: /^Setup command/ })).toHaveValue("");
    await expect(settings.getByRole("textbox", { name: /^Check command/ })).toHaveValue("");
    await expect(settings.getByRole("definition")).toHaveTextContent("D:\\loom-reimagined");
    // Its repository has a CLAUDE.md for that.
    await expect(instructionsIn(settings)).toBeNull();
    await expect(settings.getByRole("button", { name: "Save" })).toBeDisabled();
    await expect(canvas.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(
      "loom-reimagined/Project settings",
    );
  },
});

/** Only what changed is saved, and the new name shows everywhere at once. */
export const Saved = meta.story({
  ...appAt("/projects/loom/settings"),
  play: async ({ canvas, userEvent }) => {
    const settings = await form(canvas);
    const name = settings.getByRole("textbox", { name: /^Name/ });
    await userEvent.clear(name);
    // A Project always has one.
    await expect(settings.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.type(name, "Loom");
    await userEvent.click(settings.getByRole("button", { name: "Base branch: main" }));
    await userEvent.click(await within(document.body).findByRole("menuitem", { name: "develop" }));
    await userEvent.type(settings.getByRole("textbox", { name: /^Check command/ }), "pnpm check");
    await userEvent.click(settings.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(updated.mock.calls).toEqual([
        [{ id: "loom", name: "Loom", baseBranch: "develop", checkCommand: "pnpm check" }],
      ]),
    );
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await expect(await nav.findByRole("link", { name: "Loom" })).toBeVisible();
    await expect(settings.getByRole("button", { name: "Save" })).toBeDisabled();
  },
});

/** Another window saves while the person types here: its fields follow, and only what was typed here is saved. */
export const ChangedElsewhere = meta.story({
  ...appAt("/projects/loom/settings"),
  play: async ({ canvas, loaded, userEvent }) => {
    const settings = await form(canvas);
    const savedElsewhere = (saved: Partial<Project>) =>
      (loaded.queryClient as QueryClient).setQueryData<Project[]>(projectsQuery.queryKey, (all) =>
        all?.map((each) => (each.id === "loom" ? ({ ...each, ...saved } as Project) : each)),
      );
    const field = (name: RegExp) => settings.getByRole("textbox", { name });
    await userEvent.type(field(/^Check command/), "pnpm check");
    savedElsewhere({ name: "Loom", setupCommand: "pnpm install", checkCommand: "pnpm test" });
    await waitFor(() => expect(field(/^Setup command/)).toHaveValue("pnpm install"));
    await expect(field(/^Name/)).toHaveValue("Loom");
    await expect(field(/^Check command/)).toHaveValue("pnpm check");
    await userEvent.click(settings.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(updated.mock.calls).toEqual([[{ id: "loom", checkCommand: "pnpm check" }]]),
    );
    // What was saved here is nobody's typing any more.
    savedElsewhere({ checkCommand: "pnpm test" });
    await waitFor(() => expect(field(/^Check command/)).toHaveValue("pnpm test"));
    await expect(settings.getByRole("button", { name: "Save" })).toBeDisabled();
  },
});

/** The server refuses: the form says why, and keeps what was typed. */
export const Refused = meta.story({
  ...appAt("/projects/loom/settings"),
  beforeEach: ({ loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.project.update.mutationKey(), {
      mutationFn: async () => {
        throw new Error("loom-reimagined has no branch `try-things`");
      },
    });
  },
  play: async ({ canvas, userEvent }) => {
    const settings = await form(canvas);
    await userEvent.click(settings.getByRole("button", { name: "Base branch: main" }));
    await userEvent.click(
      await within(document.body).findByRole("menuitem", { name: /^try-things/ }),
    );
    await userEvent.click(settings.getByRole("button", { name: "Save" }));
    await expect(await settings.findByRole("alert")).toHaveTextContent(
      "Couldn't save: loom-reimagined has no branch try-things.",
    );
    await expect(settings.getByRole("button", { name: "Base branch: try-things" })).toBeVisible();
    await expect(settings.getByRole("button", { name: "Save" })).toBeEnabled();
  },
});

/** Garden, with these fields, beside the others. */
const withGarden = (fields: Partial<Project> = {}) =>
  seeded((queryClient: QueryClient) =>
    queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (all) => [
      ...all!,
      { ...garden, ...fields },
    ]),
  );

const instructionsIn = (settings: Awaited<ReturnType<typeof form>>) =>
  settings.queryByRole("textbox", { name: /^Instructions for Claude/ });

/** Without a repository it says what Claude is to keep to in every chat here. */
export const InstructionsForClaude = meta.story({
  ...appAt("/projects/garden/settings"),
  beforeEach: withGarden(),
  play: async ({ canvas, userEvent }) => {
    const settings = await form(canvas);
    const field = instructionsIn(settings)!;
    await expect(field).toHaveValue("");
    await userEvent.type(field, "Write in German.{Enter}What I sow goes into the Database Beds.");
    await userEvent.click(settings.getByRole("button", { name: "Save" }));
    const instructions = "Write in German.\nWhat I sow goes into the Database Beds.";
    await waitFor(() => expect(updated.mock.calls).toEqual([[{ id: "garden", instructions }]]));
    await expect(settings.getByRole("button", { name: "Save" })).toBeDisabled();
    await expect(field).toHaveValue(instructions);
  },
});

/** Given a repository since, it keeps the instructions it has, and they can be changed. */
export const InstructionsFromBeforeTheRepository = meta.story({
  ...appAt("/projects/garden/settings"),
  beforeEach: withGarden({
    path: "/home/ada/garden",
    baseBranch: "main",
    instructions: "Write in German.",
  }),
  play: async ({ canvas }) => {
    await expect(instructionsIn(await form(canvas))).toHaveValue("Write in German.");
  },
});

/** The same on a phone, in German. */
export const InstructionsInGermanOnAPhone = meta.story({
  ...appAt("/projects/garden/settings"),
  beforeEach: withGarden(),
  globals: { viewport: { value: "phone" }, language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("textbox", { name: /^Anweisungen für Claude/ }),
    ).toBeVisible();
  },
});

/** On a phone. */
export const OnAPhone = meta.story({
  ...appAt("/projects/loom/settings"),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await expect((await form(canvas)).getByRole("button", { name: "Save" })).toBeVisible();
  },
});

/** In German, on a phone. */
export const InGermanOnAPhone = meta.story({
  ...appAt("/projects/loom/settings"),
  globals: { viewport: { value: "phone" }, language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Speichern" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Basis-Branch: main" })).toBeVisible();
  },
});
