// The app's shortcuts in stories of the whole app, as main.tsx installs them.

import type { QueryClient } from "@tanstack/react-query";
import { useEffect, type ComponentType } from "react";
import type { ActionContext } from "../src/keyboard/actions.ts";
import { installKeyboardRouter } from "../src/keyboard/keyboard-router.ts";
import { detectPlatform } from "../src/keyboard/platform.ts";
import { settingsQuery } from "../src/settings/settings-query.ts";

/**
 * The keyboard router bound to the story's router (the framework puts it on
 * the story context as `tanstackRouter`), with the settings' keybindings.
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

/** A decorator: the story, with the app's shortcuts working. */
export function withKeyboardShortcuts(
  Story: ComponentType,
  context: { loaded: Record<string, unknown> },
) {
  return (
    <>
      <Story />
      <KeyboardShortcuts
        router={(context as { tanstackRouter?: unknown }).tanstackRouter}
        queryClient={context.loaded.queryClient as QueryClient}
      />
    </>
  );
}
