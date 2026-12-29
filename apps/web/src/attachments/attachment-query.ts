// How it stands with an Attachment, for what shows it: here, on its way from this
// device, not sent, never arrived, or missing.

import type { AttachmentState } from "@loom/contract";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { use } from "react";
import { AttachmentServerContext, type AttachmentServer } from "./attachment-server.ts";
import { useSending, type SendingTrouble } from "./sending.ts";

/** What is asked for at the same time goes as one question. */
const asked = new WeakMap<AttachmentServer, { ids: string[]; answer: Promise<States> }>();
type States = ReadonlyMap<string, AttachmentState>;

function stateOf(server: AttachmentServer, id: string): Promise<AttachmentState> {
  let batch = asked.get(server);
  if (!batch) {
    const ids: string[] = [];
    const answer = new Promise((resolve) => setTimeout(resolve)).then(async (): Promise<States> => {
      asked.delete(server);
      const states = await server.states([...new Set(ids)]);
      return new Map(states.map(({ id: of, state }) => [of, state]));
    });
    asked.set(server, (batch = { ids, answer }));
  }
  batch.ids.push(id);
  return batch.answer.then((states) => states.get(id) ?? "missing");
}

const attachmentQuery = (server: AttachmentServer, id: string) =>
  queryOptions({
    queryKey: ["attachment", id],
    queryFn: () => stateOf(server, id),
    // Opening a Page is when a damaged one is noticed, and put back.
    staleTime: 0,
    // It may be on its way from another device.
    refetchInterval: ({ state }) => (state.data === "unsent" ? 5000 : false),
  });

export interface ShownAttachment {
  state: "here" | "sending" | "unsent" | "failed" | "missing";
  /** Where it is shown from; null when it can't be. */
  url: string | null;
  /** How much of it has arrived, from 0 to 1. */
  share: number;
  /** Why it `failed`: it isn't sent until the person tries again. */
  trouble?: SendingTrouble;
}

export function useAttachment(id: string, name: string): ShownAttachment {
  const server = use(AttachmentServerContext);
  const sending = useSending(({ files }) => files[id]);
  const { data } = useQuery({ ...attachmentQuery(server, id), enabled: !sending });
  if (sending) {
    const share = sending.file.size === 0 ? 1 : sending.sent / sending.file.size;
    const { url, waits, trouble } = sending;
    if (trouble) return { state: "failed", url, share, trouble };
    return { state: waits ? "unsent" : "sending", url, share };
  }
  // Until the server has answered it is taken to be there, as nearly every one is.
  const state = data ?? "here";
  return { state, url: state === "here" ? server.url(id, name) : null, share: 0 };
}

/** Whether the server has it, for what opens or saves it. */
export function useIsHere(id: string | null): boolean {
  const server = use(AttachmentServerContext);
  const isSending = useSending(({ files }) => id !== null && files[id] !== undefined);
  const { data } = useQuery({
    ...attachmentQuery(server, id ?? ""),
    enabled: id !== null && !isSending,
  });
  return !isSending && (data ?? "here") === "here";
}
