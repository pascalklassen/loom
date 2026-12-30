// Pictures and files of the person's on their way into a message: picked, dropped on the
// composer, or pasted into it. They come in as a Page's do: each is made ready first,
// which a large photo takes a moment for, then stands on the composer as a chip and is
// sent to Loom while the person writes on (attachments/sending.ts). The message goes
// once they are there.

import { maxMessageAttachments } from "@loom/contract";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { use, useEffect, useEffectEvent } from "react";
import {
  AttachmentServerContext,
  type AttachmentServer,
} from "../attachments/attachment-server.ts";
import { NotAddedError, prepareFile } from "../attachments/prepare-file.ts";
import { sendAttachment, stopSending, useSending } from "../attachments/sending.ts";
import { host } from "../host.ts";
import { quickNoteKey, useComposerStore, type SendsTo } from "./composer-store.ts";
import { attachmentsOf, chipLabel, isOnDisk, type ContextChip } from "./context-chips.ts";

/** At the top, since the message box the file was for is where the others show. */
const sayRefused = (why: string) => toast.error(why, { position: "top-right" });

/** The files in what is pasted or dropped. */
export const filesIn = (data: DataTransfer): File[] => [...data.files];

const heldBy = (key: string): readonly ContextChip[] =>
  useComposerStore.getState().chips[key] ?? [];

/** Adds files to a composer. `opensFiles` says whether its chat's agent opens any on this computer. */
export function useAddFiles(key: string, opensFiles: boolean): (files: readonly File[]) => void {
  const server = use(AttachmentServerContext);
  return (files) => void addInTurn(server, key, files, opensFiles);
}

async function addInTurn(
  server: AttachmentServer,
  key: string,
  files: readonly File[],
  opensFiles: boolean,
): Promise<void> {
  const store = useComposerStore.getState();
  store.startAdding(key, files);
  for (const file of files) {
    const add = (chip: ContextChip) => {
      // What was being written may have gone on to the chat that has started meanwhile.
      const now = store.doneAdding(file);
      if (now !== undefined) store.addChips(now, [chip]);
    };
    try {
      if (attachmentsOf(heldBy(key)).length >= maxMessageAttachments) {
        throw new NotAddedError(
          t(`chats.context.${key === quickNoteKey ? "quickNoteFull" : "messageFull"}`, {
            name: file.name,
            most: maxMessageAttachments,
          }),
        );
      }
      const { attrs, file: ready } = await prepareFile(file);
      sendAttachment(server, attrs.id, ready);
      add({ kind: "attachment", ...attrs });
    } catch (error) {
      const path = opensFiles ? host.pathForFile(file) : null;
      if (path) add({ kind: "outside", name: file.name, path });
      else {
        if (!(error instanceof NotAddedError)) console.error(error);
        sayRefused(
          error instanceof NotAddedError
            ? error.message
            : t("chats.context.addFailed", { name: file.name }),
        );
      }
    }
    store.doneAdding(file);
  }
}

/** Takes a chip off a composer. A file that no message has any more is sent no further. */
export function takeOff(key: string, chip: ContextChip): void {
  const { removeChip, words, notLater } = useComposerStore.getState();
  removeChip(key, chip);
  // Nothing is left to send, so what comes next doesn't go by itself.
  if (!words[key]?.trim() && heldBy(key).length === 0) notLater(key);
  if (chip.kind !== "attachment") return;
  const isHeld = Object.values(useComposerStore.getState().chips).some((chips) =>
    attachmentsOf(chips).some(({ id }) => id === chip.id),
  );
  if (!isHeld) stopSending(chip.id);
}

/** Takes off what only a repository has, for a chat whose agent opens no files. */
export function leaveFilesOut(key: string, acrossProjects: boolean): void {
  const why = acrossProjects ? "leftOutAcross" : "leftOutHere";
  for (const chip of heldBy(key).filter(isOnDisk)) {
    sayRefused(t(`chats.context.${why}`, { name: chipLabel(chip) }));
    takeOff(key, chip);
  }
}

/** The names of a composer's files that Loom doesn't have yet. */
function useOnTheirWay(key: string): string {
  const adding = useComposerStore((state) => state.adding[key]);
  const chips = useComposerStore((state) => state.chips[key]);
  // As one text, which only changes when one more is there, and not at each part of one.
  const sending = useSending(({ files }) =>
    attachmentsOf(chips ?? [])
      .filter(({ id }) => files[id])
      .map(({ name }) => name)
      .join(", "),
  );
  return [...(adding ?? []).map(({ name }) => name), ...(sending ? [sending] : [])].join(", ");
}

export interface OnceThere {
  /** Sends now, or as soon as the files are there. */
  send: () => void;
  /** Not by itself any more: the person goes on writing. */
  hold: () => void;
  /** What a message that was sent waits for, in words, or null; "" when its files are there and something else is in its way. */
  waitsFor: string | null;
}

/**
 * Sends a composer's message once all its files are there and nothing else is in its
 * way (`canSend`). That it waits is kept with its words (composer-store.ts), so it goes
 * also when the person has gone elsewhere: `to` says where.
 */
export function useOnceThere(
  key: string,
  { to, canSend, send }: { to: SendsTo | null; canSend: boolean; send: () => void },
): OnceThere {
  const onTheirWay = useOnTheirWay(key);
  const waits = useComposerStore((state) => state.sendsLater[key] !== undefined);
  const { sendLater, notLater } = useComposerStore.getState();
  const goes = waits && onTheirWay === "" && canSend;
  const go = useEffectEvent(() => {
    if (notLater(key)) send();
  });
  useEffect(() => {
    if (goes) go();
  }, [goes]);
  // Another Project may be picked for it meanwhile.
  const where = JSON.stringify(to);
  useEffect(() => {
    if (waits) sendLater(key, JSON.parse(where) as SendsTo | null);
  }, [waits, key, where, sendLater]);
  return {
    send: () => (onTheirWay === "" ? send() : sendLater(key, to)),
    hold: () => void notLater(key),
    waitsFor: waits && !goes ? onTheirWay : null,
  };
}
