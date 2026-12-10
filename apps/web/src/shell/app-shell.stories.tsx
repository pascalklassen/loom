import type { QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { expect, userEvent, within } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import type { ActionContext } from "../keyboard/actions.ts";
import { installKeyboardRouter } from "../keyboard/keyboard-router.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { sampleSessions } from "../chats/chat-samples.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { routeTree } from "../routeTree.gen.ts";
import { settingsQuery } from "../settings/settings-query.ts";

/**
 * The whole app at an address: the full route tree in the framework's story
 * router, so the shell (routes/__root.tsx) renders around the page, from the
 * seeded cache. Two quirks of @storybook/tanstack-react 11.0.2:
 * - a path that is a route's typed id (`/needs-you`) renders the shell twice
 *   and no page, so `path` is the address as typed, which is not an id;
 * - Loom's own router can't be nested instead: the framework mocks
 *   @tanstack/react-router, and <Outlet> then reads the story router.
 */
function appAt(address: string, parameters: Record<string, unknown> = {}) {
  return {
    parameters: {
      ...parameters,
      // The address is deliberately not one of the typed ids (see above).
      tanstack: { router: { route: routeTree, path: address as "/" } },
    },
  };
}

/**
 * The app's shortcuts (Mod+K and the rest), as main.tsx installs them, bound to
 * the story's router (the framework puts it on the story context as
 * `tanstackRouter`), so a whole-app story answers the keyboard like the app.
 */
function KeyboardShortcuts({ router, queryClient }: { router: unknown; queryClient: QueryClient }) {
  useEffect(
    () =>
      installKeyboardRouter(
        { router } as ActionContext,
        detectPlatform(),
        () => queryClient.getQueryData(settingsQuery.queryKey)?.keybindings ?? {},
      ),
    [router, queryClient],
  );
  return null;
}

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story, context) => (
      <>
        <Story />
        <KeyboardShortcuts
          router={(context as { tanstackRouter?: unknown }).tanstackRouter}
          queryClient={context.loaded.queryClient as QueryClient}
        />
      </>
    ),
  ],
});

export const Projects = meta.story({
  ...appAt("/projects"),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
  },
});

export const ProjectWithBeside = meta.story({
  ...appAt(`/projects/loom?beside=chat:${sampleSessions[1]!.id}`),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "loom-reimagined", level: 1 }),
    ).toBeVisible();
  },
});

export const PaletteOpen = meta.story({
  ...appAt(`/projects/loom?beside=chat:${sampleSessions[1]!.id}`),
  beforeEach: () => {
    usePaletteStore.getState().setOpen(true);
    return () => usePaletteStore.getState().setOpen(false);
  },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement.ownerDocument.body).findByRole("dialog")).toBeVisible();
  },
});

// The palette closes with Esc and opens again with Mod+K, as in the app.
export const PaletteFromTheKeyboard = meta.story({
  ...appAt("/projects"),
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await canvas.findByRole("heading", { name: "Projects", level: 1 });
    const mod = detectPlatform() === "mac" ? "Meta" : "Control";
    await userEvent.keyboard(`{${mod}>}k{/${mod}}`);
    await expect(await body.findByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(body.queryByRole("dialog")).toBeNull();
    await userEvent.keyboard(`{${mod}>}k{/${mod}}`);
    await expect(await body.findByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
  },
});

// A shortcut that navigates: Mod+Comma goes to Settings through the story's router.
export const SettingsFromTheKeyboard = meta.story({
  ...appAt("/projects"),
  play: async ({ canvas }) => {
    await canvas.findByRole("heading", { name: "Projects", level: 1 });
    const mod = detectPlatform() === "mac" ? "Meta" : "Control";
    await userEvent.keyboard(`{${mod}>}[Comma]{/${mod}}`);
    await expect(await canvas.findByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  },
});

export const Chat = meta.story({ ...appAt(`/projects/loom/chats/${sampleSessions[0]!.id}`) });

export const NeedsYou = meta.story({
  ...appAt("/needs-you/"),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Needs you", level: 1 })).toBeVisible();
  },
});

export const Settings = meta.story({
  ...appAt("/settings/"),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  },
});

// A phone's width (plan step 6.7): the top bar, and the sidebar in a drawer.
export const NeedsYouOnAPhone = meta.story({
  ...appAt("/needs-you/"),
  globals: { viewport: { value: "mobile1" } },
});

export const ChatOnAPhone = meta.story({
  ...appAt(`/projects/loom/chats/${sampleSessions[0]!.id}`),
  globals: { viewport: { value: "mobile1" } },
});
