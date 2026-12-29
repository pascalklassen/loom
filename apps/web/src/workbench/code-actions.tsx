// What Code puts at the top bar's end: for the file that shows, that it can
// only be read or that it has a Draft to save; then Ask Claude, and the way to
// Files and Changes.

import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDraft } from "../files/drafts.ts";
import { saveDraft } from "../files/save-file.ts";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { askClaude, closeChat } from "./ask-claude.ts";
import { editsFile, tabParams } from "./panel-kinds.ts";
import type { WorkbenchPlace } from "./place.ts";

export function CodeActions({
  place,
  tab,
  chatShown,
  children,
}: {
  place: WorkbenchPlace;
  /** The tab that shows, if any. */
  tab: string | undefined;
  /** Whether a chat shows beside the code. */
  chatShown: boolean;
  /** What the layout adds after them: a wide one the sidebar's toggle, a phone the file's menu. */
  children?: ReactNode;
}) {
  const params = tab ? tabParams(tab) : undefined;
  const path = params && editsFile(params.kind) ? params.path : undefined;
  return (
    <>
      <TopBarEnd>
        {/* A phone's bar has the room for the file's name only. */}
        {params?.path && !place.workspaceId && (
          <span
            title="Files are edited in a Workspace"
            className="inline-flex h-5.5 items-center rounded-md bg-muted px-2 text-2xs font-medium whitespace-nowrap text-muted-foreground @max-md/bar:sr-only"
          >
            Read only
          </span>
        )}
        {place.workspaceId && path && (
          <SaveButton key={path} workspaceId={place.workspaceId} path={path} />
        )}
        <AskClaude shown={chatShown} />
      </TopBarEnd>
      <TopBarEnd corner>{children}</TopBarEnd>
    </>
  );
}

/**
 * Opens the checkout's chat beside the code, about the open file or its selected
 * lines, and closes it. A short bar has room for its icon only.
 */
function AskClaude({ shown }: { shown: boolean }) {
  const router = useRouter();
  const button = useRef<HTMLButtonElement>(null);
  // The chat that closes takes the focus with it: it comes back to where it opened.
  const showed = useRef(shown);
  useEffect(() => {
    if (showed.current && !shown && document.activeElement === document.body) {
      button.current?.focus();
    }
    showed.current = shown;
  }, [shown]);
  return (
    <Button
      ref={button}
      variant="choice"
      size="sm"
      aria-label="Ask Claude"
      title="Ask Claude"
      aria-pressed={shown}
      onClick={() => (shown ? closeChat(router) : askClaude(router))}
    >
      <Sparkles />
      <span className="hidden @2xl/bar:inline">Ask Claude</span>
    </Button>
  );
}

/** Save, while the file has a Draft: what the shortcut does. */
function SaveButton({ workspaceId, path }: { workspaceId: string; path: string }) {
  const draft = useDraft(workspaceId, path);
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  if (!draft) return null;
  return (
    <Button
      size="sm"
      disabled={saving}
      onClick={() => {
        setSaving(true);
        void saveDraft(queryClient, workspaceId, path).finally(() => setSaving(false));
      }}
    >
      Save
    </Button>
  );
}
