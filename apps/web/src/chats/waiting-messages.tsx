// The messages that were sent before their files were there, from a box that the person has
// left since: each goes by itself once it can, wherever the person is. While its box
// shows, that sends it (composer.tsx).

import { hasRepository, workspaceStateFacts, type Workspace } from "@loom/contract";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { copyText } from "../shell/copy-text.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { useComposerStore, type SendsTo } from "./composer-store.ts";
import { useOnceThere } from "./message-files.ts";
import {
  useMessageIn,
  useSendMessage,
  useStartChat,
  useStartInWorkspace,
  whyNotNow,
  type ComposerMessage,
} from "./send-message.ts";
import { useSessions, useWorkingChat } from "./sessions-query.ts";

export function WaitingMessages() {
  const sendsLater = useComposerStore((state) => state.sendsLater);
  const boxes = useComposerStore((state) => state.boxes);
  return Object.entries(sendsLater).map(([key, to]) => {
    if (to === null || key in boxes) return null;
    if ("chat" in to) return <ToChat key={key} composerKey={key} sessionId={to.chat} />;
    if ("workspace" in to) {
      return <ToWorkspace key={key} composerKey={key} workspaceId={to.workspace} />;
    }
    return <ToProject key={key} composerKey={key} projectId={to.project} />;
  });
}

function ToChat({ composerKey, sessionId }: { composerKey: string; sessionId: string }) {
  const sessions = useSessions();
  const session = sessions?.find(({ id }) => id === sessionId);
  const { isOver, isFree } = useWorktree(session?.workspaceId, sessionId);
  const { isSending, send } = useSendMessage(sessionId);
  useGoesUnseen(composerKey, {
    to: { chat: sessionId },
    opensFiles: !session || session.toolSet === "everything",
    acrossProjects: session?.projectId === null,
    isGone: sessions !== undefined && (!session || isOver),
    isFree: session !== undefined && isFree && !isSending,
    send,
  });
  return null;
}

function ToProject({ composerKey, projectId }: { composerKey: string; projectId: string | null }) {
  const projects = useProjects();
  const project = projects?.find(({ id }) => id === projectId);
  const { isSending, send } = useStartChat(projectId, { composerKey, unseen: true });
  useGoesUnseen(composerKey, {
    to: { project: projectId },
    opensFiles: projectId !== null && (!project || hasRepository(project)),
    acrossProjects: projectId === null,
    isGone: projectId !== null && projects !== undefined && !project,
    isFree: projects !== undefined && !isSending,
    send,
  });
  return null;
}

function ToWorkspace({ composerKey, workspaceId }: { composerKey: string; workspaceId: string }) {
  const { isOver, isFree } = useWorktree(workspaceId);
  const { isSending, send } = useStartInWorkspace(workspaceId, { composerKey, unseen: true });
  useGoesUnseen(composerKey, {
    to: { workspace: workspaceId },
    opensFiles: true,
    acrossProjects: false,
    isGone: isOver,
    isFree: isFree && !isSending,
    send,
  });
  return null;
}

/** Whether a Workspace is over, or a chat could go on there now; without one nothing is in the way. */
function useWorktree(workspaceId: string | undefined, sessionId?: string) {
  const workspaces: Workspace[] | undefined = useQuery(workspacesQuery).data;
  const otherWorks = useWorkingChat(workspaceId, sessionId) !== undefined;
  if (workspaceId === undefined) return { isOver: false, isFree: true };
  const workspace = workspaces?.find(({ id }) => id === workspaceId);
  const isOver =
    workspaces !== undefined && (!workspace || workspaceStateFacts[workspace.state].ended);
  return {
    isOver,
    isFree: !otherWorks && workspace !== undefined && whyNotNow(workspace) === null,
  };
}

function useGoesUnseen(
  composerKey: string,
  {
    to,
    opensFiles,
    acrossProjects,
    isGone,
    isFree,
    send,
  }: {
    to: SendsTo;
    opensFiles: boolean;
    acrossProjects: boolean;
    /** What it was for isn't there any more. */
    isGone: boolean;
    /** Nothing is in its way there. */
    isFree: boolean;
    send: (message: ComposerMessage) => void;
  },
): void {
  const { message, isWhole } = useMessageIn(composerKey, { opensFiles, acrossProjects });
  const { text } = message;
  useOnceThere(composerKey, {
    to,
    canSend: isFree && isWhole && !isGone,
    send: () => send(message),
  });
  useEffect(() => {
    if (!isGone || !useComposerStore.getState().notLater(composerKey)) return;
    toast.error(t("chats.kept.notSent"), {
      description: t("chats.kept.closed"),
      duration: Infinity,
      ...(text
        ? { action: { label: t("chats.kept.copyIt"), onClick: () => copyText(text, "message") } }
        : {}),
    });
  }, [isGone, composerKey, text]);
}
