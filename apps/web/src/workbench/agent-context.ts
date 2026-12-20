// Context added by a menu: "Add to agent context" on a tree file, a tab or an
// editor selection does what dropping it on a thread's composer does.
// - The wide workbench: the chips go to the thread tab the main area shows,
//   else the one open last, which comes to the front; with no thread open, the
//   draft tab for a new thread opens and its composer takes them.
// - A phone: the chips wait until the Agent panel's composer mounts, and the
//   phone shows that panel when they start waiting (`phone-workbench.tsx`).

import { useComposerStore } from "../chats/composer-store.ts";
import type { ContextChip } from "../chats/context-chips.ts";
import { openThreadDraft, threadTabFor } from "./dock.ts";
import { useDockApi } from "./dock-api.ts";
import { panelParamsOf } from "./panel-kinds.ts";

export function addToAgentContext(chips: readonly ContextChip[]): void {
  if (chips.length === 0) return;
  const composer = useComposerStore.getState();
  const api = useDockApi.getState().api;
  if (!api) {
    composer.addToAgentContext(chips);
    return;
  }
  const thread = threadTabFor(api);
  const sessionId = panelParamsOf(thread?.params)?.path;
  if (thread && sessionId) {
    // A thread's composer is keyed by its Session.
    composer.addChips(sessionId, chips);
    thread.api.setActive();
    return;
  }
  // The draft's composer takes them as it mounts, or now if it shows already.
  composer.addToAgentContext(chips);
  openThreadDraft(api);
}
