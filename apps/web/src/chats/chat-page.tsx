// A chat as a page: its Session's transcript and composer, under its title and
// state, in one reading column. A chat of a Project works in the Project's own
// folder, or on its Pages alone, a chat of a Workspace in its Worktree, and one across
// all Projects on every Page; a Workspace's current chat is on the Workspace's own page
// instead (`workspace-page.tsx`).

import { hasRepository, type Session } from "@loom/contract";
import { t } from "@loom/language";
import { Link, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { CodeButton } from "../shell/code-button.tsx";
import { copyLinkItem } from "../shell/copy-link.ts";
import { newWindowItems } from "../shell/open-in-window.ts";
import { CornerMenu } from "../shell/corner-menu.tsx";
import { chatLink, type Checkout } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { Gone } from "../shell/nothing-here.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { useFindItem } from "../find/use-find-item.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { ChatColumn } from "./chat-column.tsx";
import { useFullWidthItems } from "./chat-width.ts";
import { NewChatComposer, NewWorkspaceChatComposer } from "./composer.tsx";
import { rememberChat } from "./last-chat.ts";
import { SessionStateTag } from "./session-state.tsx";
import { useSessions } from "./sessions-query.ts";
import { ThreadView } from "./thread-view.tsx";
import { useTranscriptStatus } from "./transcript-store.ts";

export function ChatPage({
  chatId,
  checkout,
}: {
  chatId: string;
  /** Where the address says it is; null for a chat across all Projects. */
  checkout: Checkout | null;
}) {
  const sessions = useSessions();
  const session = sessions?.find((candidate) => candidate.id === chatId);
  const here = session !== undefined && belongsTo(session, checkout);
  return (
    <>
      {checkout && (
        <TopBarEnd>
          <CodeButton checkout={checkout} />
        </TopBarEnd>
      )}
      {!sessions ? (
        <Note busy>{t("chats.loading")}</Note>
      ) : !here ? (
        <Gone note={notHere(checkout, session)}>
          {session && !checkout && (
            <Link
              {...chatLink(session)}
              className="flex items-center self-start text-row text-link underline-offset-4 hover:underline touch:min-h-11"
            >
              {t("chats.openThere")}
            </Link>
          )}
        </Gone>
      ) : (
        <OpenChat key={session.id} session={session} />
      )}
    </>
  );
}

/** Says that the address names a chat the checkout doesn't have, or Loom; `session` is one that is elsewhere. */
export function notHere(checkout: Checkout | null, session?: Session): string {
  if (!checkout && session) return t("chats.elsewhere");
  return t(`chats.notIn.${!checkout ? "loom" : checkout.workspaceId ? "workspace" : "project"}`);
}

/** The folder a chat works in: its Workspace's Worktree, or its Project's own; null for one that opens no files. */
export function useChatFolder(session: Session | undefined): string | null {
  const workspace = useWorkspace(session?.workspaceId ?? "");
  const project = useProjects()?.find((candidate) => candidate.id === session?.projectId);
  if (session?.toolSet !== "everything") return null;
  return (session.workspaceId ? workspace?.worktree?.path : project?.path) ?? null;
}

function OpenChat({ session }: { session: Session }) {
  const folder = useChatFolder(session);
  const { id, projectId, workspaceId } = session;
  useEffect(() => {
    if (projectId !== null) rememberChat({ projectId, workspaceId }, id);
  }, [id, projectId, workspaceId]);
  const findItem = useFindItem();
  const widthItems = useFullWidthItems();
  const router = useRouter();
  return (
    <>
      <CornerMenu
        of={session.title}
        items={[
          findItem,
          ...newWindowItems(router, chatLink(session)),
          copyLinkItem(router, chatLink(session)),
          ...widthItems,
        ]}
      />
      <ThreadView
        sessionId={session.id}
        checkout={folder}
        header={<ChatHeader session={session} />}
      />
    </>
  );
}

/** The chat's title and state, live. */
function ChatHeader({ session }: { session: Session }) {
  const status = useTranscriptStatus(session.id);
  return (
    <ChatColumn>
      <header className="flex min-h-11 items-center gap-2.5 py-1.5">
        <h1 className="min-w-0 truncate text-workspace-title text-strong">{session.title}</h1>
        <span data-testid="chat-state" className="flex shrink-0">
          {status === "reconnecting" ? (
            <span className="text-2xs text-muted-foreground">{t("chats.reconnecting")}</span>
          ) : (
            <SessionStateTag session={session} />
          )}
        </span>
      </header>
    </ChatColumn>
  );
}

/** A chat before its first message: the composer that starts it. */
export function NewChatPage({ checkout }: { checkout: Checkout }) {
  return (
    <div className="flex h-full min-h-0 flex-col justify-end">
      <TopBarEnd>
        <CodeButton checkout={checkout} />
      </TopBarEnd>
      <NewChat checkout={checkout} title={t("things.newChat")} autoFocus />
    </div>
  );
}

/** What a new chat is about to work on, and the composer that starts it. */
export function NewChat({
  checkout,
  title,
  autoFocus,
  onStarted,
}: {
  checkout: Checkout;
  /** Its heading, where it is the page. */
  title?: string;
  autoFocus?: boolean;
  /** Shows the chat once it has started; it opens as a page without. */
  onStarted?: (session: Session) => void;
}) {
  const { projectId, workspaceId } = checkout;
  const project = useProjects()?.find((candidate) => candidate.id === projectId);
  const workspace = useWorkspace(workspaceId ?? "");
  const name = project?.name ?? t("chats.thisProject");
  return (
    <>
      <ChatColumn className="flex flex-col gap-1 pb-3">
        {title && <h1 className="text-workspace-title text-strong">{title}</h1>}
        <p className="text-row text-muted-foreground">
          {t("chats.sayWhat")}{" "}
          <span>
            {workspaceId
              ? t("chats.inWorkspace", { workspace: workspace?.title ?? t("chats.thisWorkspace") })
              : project && !hasRepository(project)
                ? t("chats.inProject", { project: name })
                : t("chats.inFolder", { project: name })}
          </span>
        </p>
      </ChatColumn>
      {workspaceId ? (
        <NewWorkspaceChatComposer
          workspaceId={workspaceId}
          autoFocus={autoFocus}
          onStarted={onStarted}
        />
      ) : (
        <ChatColumn className="pb-4">
          <NewChatComposer projectId={projectId} autoFocus={autoFocus} onStarted={onStarted} />
        </ChatColumn>
      )}
    </>
  );
}

/** Whether a Session is a chat of the checkout: its Workspace's, or its Project's own. Without one, whether it is in no Project. */
export function belongsTo(session: Session, checkout: Checkout | null): boolean {
  if (!checkout) return session.projectId === null;
  const { projectId, workspaceId } = checkout;
  if (workspaceId) return session.workspaceId === workspaceId;
  return session.projectId === projectId && !session.workspaceId;
}
