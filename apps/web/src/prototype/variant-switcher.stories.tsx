import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { FolderGit2, GitBranch } from "lucide-react";
import { expect, userEvent } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleProjects } from "../../.storybook/story-data.ts";
import { WorkspaceTree } from "../workbench/workspace-tree.tsx";
import { VariantSwitcher, Variants, type Variant } from "./variant-switcher.tsx";

// Three ways to show the Projects list, to have something to flip between.
const projectVariants: Variant[] = [
  {
    key: "a",
    name: "Rows",
    render: () => (
      <ul className="m-6 flex max-w-xl flex-col divide-y rounded-lg border">
        {sampleProjects.map((project) => (
          <li key={project.id} className="flex items-center gap-3 px-4 py-3">
            <FolderGit2 className="size-4 text-muted-foreground" />
            <span className="text-row font-medium">{project.name}</span>
            <span className="font-mono text-2xs text-muted-foreground">{project.path}</span>
          </li>
        ))}
      </ul>
    ),
  },
  {
    key: "b",
    name: "Cards with a branch",
    render: () => (
      <div className="m-6 grid max-w-xl grid-cols-2 gap-3">
        {sampleProjects.map((project) => (
          <section key={project.id} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
            <h2 className="text-row font-medium">{project.name}</h2>
            <p className="flex items-center gap-1 text-2xs text-muted-foreground">
              <GitBranch className="size-3" />
              {project.baseBranch}
            </p>
            <Button size="sm" variant="outline">
              Open
            </Button>
          </section>
        ))}
      </div>
    ),
  },
  {
    key: "c",
    name: "Search first",
    render: () => (
      <div className="m-6 flex max-w-xl flex-col gap-3">
        <Input aria-label="Find a project" placeholder="Find a project" />
        <p className="text-row text-muted-foreground">{sampleProjects.length} Projects</p>
      </div>
    ),
  },
];

const meta = preview.meta({
  component: VariantSwitcher,
  parameters: { layout: "fullscreen" },
});

/** The bar over the first variant; the arrows and ← → cycle, and wrap. */
export const Default = meta.story({
  render: () => <Variants variants={projectVariants} />,
  play: async ({ canvas }) => {
    const bar = await canvas.findByRole("toolbar", { name: "Design variants" });
    await expect(bar).toHaveTextContent("Rows");
    await expect(bar).toHaveTextContent("1 of 3");
    await userEvent.click(canvas.getByRole("button", { name: "Next variant" }));
    await expect(bar).toHaveTextContent("Cards with a branch");
    await userEvent.keyboard("{ArrowRight}");
    await expect(bar).toHaveTextContent("Search first");
    await userEvent.keyboard("{ArrowRight}");
    await expect(bar).toHaveTextContent("Rows");
    await userEvent.keyboard("{ArrowLeft}");
    await expect(bar).toHaveTextContent("Search first");
  },
});

/** A review opens each variant in its own story, so they sit side by side. */
export const StartingOnB = meta.story({
  render: () => <Variants variants={projectVariants} initial="b" />,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("toolbar")).toHaveTextContent("2 of 3");
    await expect(canvas.getAllByRole("button", { name: "Open" })).toHaveLength(2);
  },
});

/** ← and → stay with a field that has focus. */
export const ArrowsInAField = meta.story({
  render: () => <Variants variants={projectVariants} initial="c" />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("textbox", { name: "Find a project" }));
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("toolbar")).toHaveTextContent("Search first");
  },
});

/** The bar's own light/dark flip, for a review page with no theme toolbar. */
export const FlippingTheTheme = meta.story({
  render: () => <Variants variants={projectVariants} />,
  play: async ({ canvas }) => {
    const root = document.documentElement;
    const startedDark = root.classList.contains("dark");
    const flip = () =>
      userEvent.click(
        canvas.getByRole("button", {
          name: root.classList.contains("dark") ? "Light theme" : "Dark theme",
        }),
      );
    await flip();
    await expect(root.classList.contains("dark")).toBe(!startedDark);
    await flip();
    await expect(root.classList.contains("dark")).toBe(startedDark);
  },
});

/** A screen's variants inside the app, beside the real workspace tree and its data. */
export const ScreenInTheApp = meta.story({
  render: () => (
    <div className="flex h-svh">
      <div className="w-64 shrink-0 border-r">
        <WorkspaceTree />
      </div>
      <main className="min-w-0 flex-1 overflow-auto">
        <Variants variants={projectVariants} />
      </main>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("navigation", { name: "Workspaces" })).toBeVisible();
    await expect(canvas.getByRole("toolbar")).toHaveTextContent("Rows");
  },
});

/** At a phone's width the name shortens before the bar outgrows the screen. */
export const OnAPhone = meta.story({
  render: () => <Variants variants={projectVariants} initial="b" />,
  globals: { viewport: { value: "mobile1" } },
});
