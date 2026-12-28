// Where an address from before "one page at a time" leads now. The workbench
// used to be one page whose search params said what it showed (`?tab=`,
// `?thread=`, `?panel=`); each of those is a page of its own. The routes that
// still answer at the old paths ask here before they show anything.

import { z } from "zod";

/** The old params, on every route that had them. A malformed one is dropped. */
export const oldSearch = z.object({
  tab: z.string().optional().catch(undefined),
  thread: z.string().min(1).optional().catch(undefined),
  panel: z.string().optional().catch(undefined),
});
export type OldSearch = z.infer<typeof oldSearch>;

export interface OldPlace {
  projectId?: string;
  workspaceId?: string;
}

/** The tabs Code still has: a file, or its change. */
const codeTab = /^(?:file|diff|image|markdown|draft):.+$/;

/** The address that shows today what the old one showed, or null when it is a place's own. */
export function currentAddress(place: OldPlace, search: OldSearch): string | null {
  const { tab, thread, panel } = search;
  // These showed over any place.
  if (panel === "inbox") return "/inbox";
  if (tab === "settings") return "/settings";
  if (tab === "doctor") return "/settings#doctor";

  const here = placeAddress(place);
  if (here === "/") return tab || thread || panel ? "/" : null;

  const inCode = panel === "files" || panel === "changes" ? panel : undefined;
  if (inCode || (tab && codeTab.test(tab))) {
    const params = new URLSearchParams();
    if (tab && codeTab.test(tab)) params.set("tab", tab);
    if (inCode) params.set("panel", inCode);
    return `${here}/code?${params}`;
  }
  const chat = thread ?? (tab?.startsWith("thread:") ? tab.slice("thread:".length) : undefined);
  if (chat) return `${here}/chats/${encodeURIComponent(chat)}`;
  // The Workspace's page holds what these showed.
  const onItsPage = tab === "overview" || tab === "compare";
  return onItsPage || panel === "agent" || panel === "threads" || panel === "workspaces"
    ? here
    : null;
}

function placeAddress({ projectId, workspaceId }: OldPlace): string {
  if (!projectId) return "/";
  const project = `/projects/${encodeURIComponent(projectId)}`;
  return workspaceId ? `${project}/workspaces/${encodeURIComponent(workspaceId)}` : project;
}
