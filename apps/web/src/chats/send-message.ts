// Sending what a message box holds: to a chat, or as the first message of a new one, in
// a Project, across all of them or in a Workspace. The box itself sends by these
// (composer.tsx), and what waits for its files after the person has gone elsewhere
// (waiting-messages.tsx).

import {
  saysSomething,
  workspaceActions,
  type Reasoning,
  type Session,
  type Workspace,
} from "@loom/contract";
import { t } from "@loom/language";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { sayWithReason } from "../failure.ts";
import { addMade } from "../live/live-query.ts";
import { orpc } from "../rpc/client.ts";
import type { CodeSearch } from "../search.ts";
import { chatLink, workspaceLink } from "../shell/links.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { defaultAgentWay, type AgentWay } from "./agent-choice.tsx";
import { isWritten, useComposerStore } from "./composer-store.ts";
import { contextMessage, isOnDisk, type ContextChip, type PlacedMention } from "./context-chips.ts";
import { leaveFilesOut } from "./message-files.ts";
import { sessionsQuery } from "./sessions-query.ts";

/** What a composer sends: its words with the chips' mentions, its images and Attachments, and what it brings from Pages. */
export type ComposerMessage = ReturnType<typeof contextMessage>;

/** Why nothing can be said to Claude in a Workspace now, in words: it is being set up, say. */
export function whyNotNow(workspace: Workspace | undefined): string | null {
  const answer = workspace && workspaceActions(workspace).startSession;
  return !answer || answer.allowed ? null : withheldWords("sending", answer.reason);
}

/**
 * Takes what a composer sends off it, and returns what then becomes of it. What the
 * person writes there meanwhile is their next message, and stays theirs.
 */
function takeToSend(composerKey: string) {
  const { take, restore } = useComposerStore.getState();
  const sent = take(composerKey);
  return { failed: () => restore(composerKey, sent) };
}

/** The page the person is at, and the chat beside it: another tab in Code is no other place. */
const placeOf = ({ state: { location } }: AnyRouter) =>
  `${location.pathname} ${(location.search as CodeSearch).chat ?? ""}`;

/** Opens the chat a composer started. If it doesn't open after all, the composer writes for itself again. */
async function openStarted(router: AnyRouter, composerKey: string, open: () => Promise<void>) {
  const place = placeOf(router);
  await open();
  const { boxes, showBox } = useComposerStore.getState();
  if (placeOf(router) === place && composerKey in boxes) showBox(composerKey);
}

/**
 * As `takeToSend`, for a message that starts a chat. `started` says whether the
 * person is still where they sent it, to be taken to the chat; what they wrote since
 * goes along. Gone elsewhere, they aren't pulled back, and it stays where it is: so it is
 * with a message that goes `unseen`, from a box that doesn't show any more.
 */
function takeToStart(router: AnyRouter, composerKey: string, unseen: boolean) {
  const place = placeOf(router);
  const started = (chat: Session): boolean => {
    const { handOn, clearComposer } = useComposerStore.getState();
    const stays = !unseen && placeOf(router) === place;
    if (stays) handOn(composerKey, chat.id);
    else if (!isWritten(composerKey)) clearComposer(composerKey);
    return stays;
  };
  return { ...takeToSend(composerKey), started };
}

/** How the agent of a chat not started yet will work, and what the person changes of it. */
function useAgentWay(composerKey: string, start: AgentWay = defaultAgentWay) {
  const picked = useComposerStore((state) => state.ways[composerKey]);
  const setWay = useComposerStore((state) => state.setWay);
  return {
    picked,
    choice: { ...start, ...picked },
    onChange: (change: Partial<AgentWay>) => setWay(composerKey, change),
  };
}

const noChips: readonly ContextChip[] = [];
const noMentions: readonly PlacedMention[] = [];

/** What a message box holds, as it would be sent, and whether that is a message. */
export function useMessageIn(
  composerKey: string,
  { opensFiles, acrossProjects }: { opensFiles: boolean; acrossProjects: boolean },
) {
  const text = useComposerStore((state) => state.words[composerKey] ?? "");
  const mentions = useComposerStore((state) => state.mentions[composerKey] ?? noMentions);
  const chips = useComposerStore((state) => state.chips[composerKey] ?? noChips);
  const message = contextMessage(chips, text, mentions);
  // Picked for a chat that opens files, before this one was.
  const toLeaveOut = !opensFiles && chips.some(isOnDisk);
  useEffect(() => {
    if (toLeaveOut) leaveFilesOut(composerKey, acrossProjects);
  }, [toLeaveOut, composerKey, acrossProjects]);
  return { text, chips, message, isWhole: saysSomething(message) && !toLeaveOut };
}

/** Sends a message to a chat. */
export function useSendMessage(sessionId: string) {
  const send = useMutation({
    ...orpc.session.send.mutationOptions(),
    onMutate: () => takeToSend(sessionId),
    onError: (error, _message, composer) => {
      composer?.failed();
      sayWithReason(t("chats.failed.send"), error);
    },
  });
  return {
    isSending: send.isPending,
    send: (message: ComposerMessage) => send.mutate({ sessionId, ...message }),
  };
}

/** How much a chat's agent reasons, from the next message on. */
export function useReasoning(session: Session | undefined) {
  const set = useMutation({
    ...orpc.session.setReasoning.mutationOptions(),
    onError: (error) => sayWithReason(t("chats.failed.reasoning"), error),
  });
  return {
    // What was picked shows at once.
    reasoning: set.isPending ? set.variables.reasoning : (session?.reasoning ?? null),
    pick: (sessionId: string, reasoning: Reasoning | null) => set.mutate({ sessionId, reasoning }),
  };
}

/** What a chat is started from: its box, unless that doesn't show any more, and what shows the chat instead of its page. */
interface StartedFrom {
  composerKey: string;
  unseen?: boolean;
  onStarted?: ((session: Session) => void) | undefined;
}

/** Starts a chat in a Project, or with null across all of them. */
export function useStartChat(
  projectId: string | null,
  { composerKey, unseen = false, onStarted }: StartedFrom,
) {
  const { choice, onChange } = useAgentWay(composerKey);
  const router = useRouter();
  const queryClient = useQueryClient();
  const create = useMutation({
    ...orpc.session.create.mutationOptions(),
    onMutate: () => takeToStart(router, composerKey, unseen),
    onSuccess: (session, _message, composer) => {
      // The chat's page finds its Session in the list.
      addMade(queryClient, sessionsQuery, session);
      if (!composer.started(session)) return;
      if (onStarted) onStarted(session);
      else void openStarted(router, composerKey, () => router.navigate(chatLink(session)));
    },
    onError: (error, _message, composer) => {
      composer?.failed();
      sayWithReason(t("chats.failed.start"), error);
    },
  });
  return {
    choice,
    onChange,
    isSending: create.isPending,
    send: (message: ComposerMessage) =>
      create.mutate({
        projectId,
        ...message,
        permissionMode: projectId === null ? defaultAgentWay.permissionMode : choice.permissionMode,
        ...(choice.model ? { model: choice.model } : {}),
        ...(choice.reasoning ? { reasoning: choice.reasoning } : {}),
      }),
  };
}

/** Starts another chat in a Workspace, which becomes its current one. */
export function useStartInWorkspace(
  workspaceId: string,
  { composerKey, unseen = false, onStarted }: StartedFrom,
) {
  const workspace = useWorkspace(workspaceId);
  const { picked, choice, onChange } = useAgentWay(composerKey, {
    model: workspace?.model ?? defaultAgentWay.model,
    reasoning: workspace?.reasoning ?? defaultAgentWay.reasoning,
    permissionMode: workspace?.permissionMode ?? defaultAgentWay.permissionMode,
  });
  const router = useRouter();
  const queryClient = useQueryClient();
  const start = useMutation({
    ...orpc.workspace.startSession.mutationOptions(),
    onMutate: () => takeToStart(router, composerKey, unseen),
    onSuccess: (session, _message, composer) => {
      // The chat's page finds its Session in the list.
      addMade(queryClient, sessionsQuery, session);
      if (!composer.started(session)) return;
      // The Workspace's page shows its current chat, which this one is now.
      if (onStarted) onStarted(session);
      else if (workspace) {
        const link = workspaceLink(workspace);
        void openStarted(router, composerKey, () => router.navigate(link));
      }
    },
    onError: (error, _message, composer) => {
      composer?.failed();
      sayWithReason(t("chats.failed.start"), error);
    },
  });
  return {
    choice,
    onChange,
    isSending: start.isPending,
    // Only what the person picked: the rest is the Workspace's own.
    send: (message: ComposerMessage) => start.mutate({ workspaceId, ...message, ...picked }),
  };
}
