import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { routeTree } from "../routeTree.gen.ts";

/**
 * The pages the workbench hasn't taken in yet, under its top bar, at their
 * addresses (as typed, not typed route ids; see workbench.stories.tsx).
 */
function pageAt(address: string) {
  return { parameters: { tanstack: { router: { route: routeTree, path: address as "/" } } } };
}

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
});

export const Projects = meta.story({
  ...pageAt("/projects"),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Loom" })).toBeVisible();
  },
});

export const NeedsYou = meta.story({
  ...pageAt("/needs-you/"),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Needs you", level: 1 })).toBeVisible();
  },
});

export const Chat = meta.story({ ...pageAt(`/projects/loom/chats/${sampleSessions[0]!.id}`) });

export const NotFound = meta.story({
  ...pageAt("/nowhere"),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Nothing here", level: 1 }),
    ).toBeVisible();
  },
});
