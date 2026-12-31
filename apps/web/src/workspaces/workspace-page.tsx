// A Workspace's page is its chat: its title and state over the chat's column,
// with the Page it was started from, what keeps it from its work as a card under
// them, and on the message box the bar with everything it changed, its Check and
// Land. Made without a first message, it opens on a message box that starts its
// first chat. Once it is over, its chat stays to read.

import type { Session, Workspace } from "@loom/contract";
import { workspaceActions, workspaceStateFacts } from "@loom/contract";
import { t } from "@loom/language";
import { useDialogOpen } from "../use-dialog-open.ts";
import { useIsMutating } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { ChatColumn } from "../chats/chat-column.tsx";
import { useFullWidthItems } from "../chats/chat-width.ts";
import {
  firstChatKey,
  isWritten,
  newWorkspaceChatKey,
  useComposerStore,
} from "../chats/composer-store.ts";
import { NewWorkspaceChatComposer } from "../chats/composer.tsx";
import { rememberChat } from "../chats/last-chat.ts";
import { useWorkspaceSession } from "../chats/sessions-query.ts";
import { ThreadView } from "../chats/thread-view.tsx";
import { useFindItem } from "../find/use-find-item.ts";
import { useWholeChange } from "../git/git-query.ts";
import { PageChip } from "../pages/page-chip.tsx";
import { orpc } from "../rpc/client.ts";
import { CodeButton } from "../shell/code-button.tsx";
import { copyLinkItem } from "../shell/copy-link.ts";
import { newWindowItems } from "../shell/open-in-window.ts";
import { CornerMenu } from "../shell/corner-menu.tsx";
import { chatLink, newChatLink, workspaceLink, type Checkout } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { ChangeBar } from "./change-bar.tsx";
import { CloseDialog } from "./close-dialog.tsx";
import { EndedNote } from "./ended-note.tsx";
import { LandDialog } from "./land-dialog.tsx";
import { workspaceMenu } from "./workspace-menu.ts";
import { Notes, WorkspaceStage } from "./workspace-stage.tsx";
import { WorkspaceStateTag } from "./workspace-state.tsx";
import { useWorkspace, useWorkspaceStream } from "./workspaces-query.ts";

export function WorkspacePage({ projectId, workspaceId }: Checkout & { workspaceId: string }) {
  const snapshot = useWorkspaceStream(workspaceId);
  // The working chat, if any, else the current one: what the Workspace's state is about.
  const session = useWorkspaceSession(snapshot?.workspace);
  const readable =
    snapshot !== undefined && workspaceActions(snapshot.workspace, session).changes.allowed;
  const change = useWholeChange(workspaceId, readable);
  useEffect(() => rememberChat({ projectId, workspaceId }, null), [projectId, workspaceId]);
  if (!snapshot) return <Note busy>{t("workspaces.page.loading")}</Note>;
  const { workspace, output } = snapshot;
  const { worktree } = workspace;
  const { ended } = workspaceStateFacts[workspace.state];
  const bar = <ChangeBar workspace={workspace} session={session} checkOutput={output.check} />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TopBarEnd>
        {worktree && !ended && <CodeButton checkout={{ projectId, workspaceId }} />}
      </TopBarEnd>
      <WorkspaceMenu workspace={workspace} session={session} />
      <ChatColumn>
        {/* On a phone the Page it came from is a line of its own. */}
        <header className="flex min-h-11 items-center gap-x-2.5 gap-y-1 py-1.5 max-md:flex-col max-md:items-start max-md:justify-center">
          <div className="flex max-w-full min-w-0 items-center gap-2.5">
            <h1
              title={workspace.title}
              className="min-w-0 truncate text-workspace-title text-strong"
            >
              {workspace.title}
            </h1>
            <span data-testid="workspace-state" className="flex shrink-0">
              <WorkspaceStateTag
                workspace={workspace}
                session={session}
                unchanged={change.data?.files.length === 0}
              />
            </span>
          </div>
          {workspace.source?.kind === "page" && <PageChip id={workspace.source.pageId} />}
        </header>
      </ChatColumn>
      <WorkspaceStage workspace={workspace} setupOutput={output.setup} />
      <WorkspaceChat workspace={workspace} bar={bar} />
      <LandDialog workspace={workspace} />
      <CloseDialog workspace={workspace} session={session} />
    </div>
  );
}

/** The Workspace's current chat, or before there is one the message box that starts it. */
function WorkspaceChat({ workspace, bar }: { workspace: Workspace; bar: ReactNode }) {
  const [sessionId, startedHere] = useShownChat(workspace);
  useEffect(() => {
    const written = firstChatKey(workspace.id);
    if (sessionId && isWritten(written)) {
      useComposerStore.getState().handOn(written, sessionId);
    }
  }, [workspace.id, sessionId]);
  if (sessionId !== null) {
    return (
      <ThreadView
        key={sessionId}
        sessionId={sessionId}
        checkout={workspace.worktree?.path ?? null}
        bar={bar}
      />
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end overflow-auto">
      {workspace.state === "open" && (
        <>
          <ChatColumn className="flex flex-col gap-3 pb-3">
            <p className="text-row text-muted-foreground">{t("workspaces.page.noAgent")}</p>
            <Notes workspace={workspace} />
          </ChatColumn>
          {/* It takes the focus, as the Workspace opens on it. */}
          <NewWorkspaceChatComposer
            workspaceId={workspace.id}
            bar={bar}
            autoFocus
            onStarted={({ id }) => startedHere(id)}
          />
        </>
      )}
      {workspace.state === "closed" && <EndedNote workspace={workspace} />}
    </div>
  );
}

/**
 * Which chat the page shows: the Workspace's current one. When another window starts
 * a further one, that takes its place, unless the person writes here: then what they
 * write in goes on as a page of its own, where every further chat is. An open dialog
 * would close with what it is over, so the page waits for it.
 */
function useShownChat({ id, projectId, sessionId }: Workspace) {
  const router = useRouter();
  const [shown, setShown] = useState(sessionId);
  // The list and the Workspace's own stream each say it in their time; a chat's page goes by the list.
  const listed = useWorkspace(id)?.sessionId;
  const starting = useIsMutating({ mutationKey: orpc.workspace.startSession.mutationKey() }) > 0;
  const isDialogOpen = useDialogOpen();
  useLayoutEffect(() => {
    if (sessionId === null || sessionId === shown || isDialogOpen) return;
    // The first chat's message box took the focus by itself: only words count there.
    const written = hasWords(shown ?? newWorkspaceChatKey(id));
    if (!written && (shown === null || !isInMessageBox())) {
      // The first chat's box takes the place of the one before it, caret and all.
      if (shown === null) useComposerStore.getState().handOn(newWorkspaceChatKey(id), sessionId);
      setShown(sessionId);
      return;
    }
    // Perhaps it is the one that starts from here.
    if (starting || listed === shown) return;
    const checkout = { projectId, workspaceId: id };
    void router.navigate({
      ...(shown ? chatLink({ ...checkout, id: shown }) : newChatLink(checkout)),
      replace: true,
    });
  }, [router, id, projectId, sessionId, shown, listed, starting, isDialogOpen]);
  return [shown, setShown] as const;
}

const hasWords = (composerKey: string) =>
  Boolean(useComposerStore.getState().words[composerKey]?.trim());
const isInMessageBox = () => Boolean(document.activeElement?.closest("[data-slot=message-box]"));

function WorkspaceMenu({
  workspace,
  session,
}: {
  workspace: Workspace;
  session: Session | undefined;
}) {
  const router = useRouter();
  const findItem = useFindItem();
  const widthItems = useFullWidthItems();
  const items = [
    ...newWindowItems(router, workspaceLink(workspace)),
    copyLinkItem(router, workspaceLink(workspace)),
    ...widthItems,
    ...workspaceMenu(router, workspace, session),
  ];
  return (
    <CornerMenu
      of={workspace.title}
      items={workspace.sessionId === null ? items : [findItem, ...items]}
    />
  );
}
