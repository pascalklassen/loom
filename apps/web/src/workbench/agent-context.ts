// Context added by a menu: "Add to agent context" on a tree file, a tab or an
// editor selection does what dropping it on a chat's composer does. No composer
// shows beside Code, so the chips wait for the next one, and Code gives way to
// the checkout's chat, whose composer takes them as it appears.

import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { useComposerStore } from "../chats/composer-store.ts";
import type { ContextChip } from "../chats/context-chips.ts";
import { lastChatLink } from "../chats/last-chat.ts";
import type { Checkout } from "../shell/links.ts";

export function addToAgentContext(chips: readonly ContextChip[]): void {
  if (chips.length > 0) useComposerStore.getState().addToAgentContext(chips);
}

/** Opens the checkout's chat once context waits for a composer. */
export function useContextOpensChat({ projectId, workspaceId }: Checkout): void {
  const router = useRouter();
  useEffect(
    () =>
      useComposerStore.subscribe((state, before) => {
        if (state.waiting.length <= before.waiting.length) return;
        void router.navigate(lastChatLink(router, { projectId, workspaceId }));
      }),
    [router, projectId, workspaceId],
  );
}
