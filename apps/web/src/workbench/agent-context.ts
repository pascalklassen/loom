// Context added by a menu (docs/decisions/ui-and-editor.md, Context chips):
// "Add to agent context" on a tree file, a tab or an editor selection does
// what dropping it on the composer does. The chips go to the Agent panel's
// composer, and the Agent panel shows, opened again if it was closed. On a
// phone the chips wait until its composer mounts, and the phone shows the
// Agent panel when they start waiting (`phone-workbench.tsx`).

import { useComposerStore } from "../chats/composer-store.ts";
import type { ContextChip } from "../chats/context-chips.ts";
import { openAgent } from "./dock.ts";
import { useDockApi } from "./dock-api.ts";

export function addToAgentContext(chips: readonly ContextChip[]): void {
  if (chips.length === 0) return;
  useComposerStore.getState().addToAgentContext(chips);
  const api = useDockApi.getState().api;
  if (api) openAgent(api);
}
