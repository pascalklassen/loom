// A Workspace's page is its chat: its title and state over the chat's column,
// what keeps it from its work as a card under them, and on the message box the
// bar with everything it changed, its Check and Land. Made without a first
// message, it opens on a message box that starts its first chat. Once it is
// over, its chat stays to read.

import type { Session, Workspace } from "@loom/contract";
import { workspaceActions, workspaceStateFacts } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { useRouter } from "@tanstack/react-router";
import { Ellipsis } from "lucide-react";
import { useEffect } from "react";
import { ChatColumn } from "../chats/chat-column.tsx";
import { NewWorkspaceChatComposer } from "../chats/composer.tsx";
import { rememberChat } from "../chats/last-chat.ts";
import { useWorkspaceSession } from "../chats/sessions-query.ts";
import { ThreadView } from "../chats/thread-view.tsx";
import { useWholeChange } from "../git/git-query.ts";
import { CodeButton } from "../shell/code-button.tsx";
import type { Checkout } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { ChangeBar } from "./change-bar.tsx";
import { CloseDialog } from "./close-dialog.tsx";
import { EndedNote } from "./ended-note.tsx";
import { LandDialog } from "./land-dialog.tsx";
import { workspaceMenu } from "./workspace-menu.ts";
import { Notes, WorkspaceStage } from "./workspace-stage.tsx";
import { WorkspaceStateTag } from "./workspace-state.tsx";
import { useWorkspaceStream } from "./workspaces-query.ts";

export function WorkspacePage({ projectId, workspaceId }: Checkout & { workspaceId: string }) {
  const snapshot = useWorkspaceStream(workspaceId);
  // The working chat, if any, else the current one: what the Workspace's state is about.
  const session = useWorkspaceSession(snapshot?.workspace);
  const readable =
    snapshot !== undefined && workspaceActions(snapshot.workspace, session).changes.allowed;
  const change = useWholeChange(workspaceId, readable);
  useEffect(() => rememberChat({ projectId, workspaceId }, null), [projectId, workspaceId]);
  if (!snapshot) return <Note busy>Loading the Workspace…</Note>;
  const { workspace, output } = snapshot;
  const { sessionId, worktree } = workspace;
  const { ended } = workspaceStateFacts[workspace.state];
  const bar = <ChangeBar workspace={workspace} session={session} checkOutput={output.check} />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TopBarEnd>
        {worktree && !ended && <CodeButton checkout={{ projectId, workspaceId }} />}
      </TopBarEnd>
      <TopBarEnd corner>
        <WorkspaceMenu workspace={workspace} session={session} />
      </TopBarEnd>
      <ChatColumn>
        <header className="flex min-h-11 items-center gap-2.5 py-1.5">
          <h1 title={workspace.title} className="min-w-0 truncate text-workspace-title text-strong">
            {workspace.title}
          </h1>
          <span data-testid="workspace-state" className="flex shrink-0">
            <WorkspaceStateTag
              workspace={workspace}
              session={session}
              unchanged={change.data?.files.length === 0}
            />
          </span>
        </header>
      </ChatColumn>
      <WorkspaceStage workspace={workspace} setupOutput={output.setup} />
      {sessionId !== null ? (
        <ThreadView
          key={sessionId}
          sessionId={sessionId}
          checkout={worktree?.path ?? null}
          bar={bar}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-end overflow-auto">
          {workspace.state === "open" && (
            <>
              <ChatColumn className="flex flex-col gap-3 pb-3">
                <p className="text-row text-muted-foreground">
                  No agent works here yet. Edit the files yourself, or start one with a message.
                </p>
                <Notes workspace={workspace} />
              </ChatColumn>
              {/* It takes the focus, as the Workspace opens on it. */}
              <NewWorkspaceChatComposer workspaceId={workspace.id} bar={bar} autoFocus />
            </>
          )}
          {workspace.state === "closed" && <EndedNote workspace={workspace} />}
        </div>
      )}
      <LandDialog workspace={workspace} />
      <CloseDialog workspace={workspace} session={session} />
    </div>
  );
}

function WorkspaceMenu({
  workspace,
  session,
}: {
  workspace: Workspace;
  session: Session | undefined;
}) {
  const router = useRouter();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Workspace actions">
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <TreeDropdownItems items={workspaceMenu(router, workspace, session)} />
    </DropdownMenu>
  );
}
