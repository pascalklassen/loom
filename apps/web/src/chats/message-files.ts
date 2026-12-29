// Pictures and files of the person's on their way into a message: picked, dropped on the
// composer, or pasted into it. They come in as a Page's do: each is made ready first,
// which a large photo takes a moment for, then stands on the composer as a chip and is
// sent to Loom while the person writes on (attachments/sending.ts). The message goes
// once they are there.

import { maxMessageAttachments } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { use, useEffect, useState } from "react";
import {
  AttachmentServerContext,
  type AttachmentServer,
} from "../attachments/attachment-server.ts";
import { NotAddedError, prepareFile } from "../attachments/prepare-file.ts";
import { sendAttachment, stopSending, useSending } from "../attachments/sending.ts";
import { host } from "../host.ts";
import { useComposerStore } from "./composer-store.ts";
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
          `${file.name} wasn't added: a message takes ${maxMessageAttachments} files.`,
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
        sayRefused(error instanceof NotAddedError ? error.message : `Couldn't add ${file.name}.`);
      }
    }
    store.doneAdding(file);
  }
}

/** Takes a chip off a composer. A file that no message has any more is sent no further. */
export function takeOff(key: string, chip: ContextChip): void {
  useComposerStore.getState().removeChip(key, chip);
  if (chip.kind !== "attachment") return;
  const isHeld = Object.values(useComposerStore.getState().chips).some((chips) =>
    attachmentsOf(chips).some(({ id }) => id === chip.id),
  );
  if (!isHeld) stopSending(chip.id);
}

/** Takes off what only a repository has, for a chat whose agent opens no files. */
export function leaveFilesOut(key: string, acrossProjects: boolean): void {
  const why = acrossProjects
    ? "a chat across all Projects opens no files"
    : "this Project has no repository";
  for (const chip of heldBy(key).filter(isOnDisk)) {
    sayRefused(`${chipLabel(chip)} is left out: ${why}`);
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
  /** What a message that was sent waits for, in words, or null. */
  waitsFor: string | null;
}

/** Sends a composer's message once all its files are there. `send` is called with what it holds then. */
export function useOnceThere(key: string, send: () => void): OnceThere {
  const onTheirWay = useOnTheirWay(key);
  // Not for the chat that shows next in the same place.
  const [waitsAs, setWaitsAs] = useState<string | null>(null);
  const waits = waitsAs === key;
  const goes = waits && onTheirWay === "";
  useEffect(() => {
    if (!goes) return;
    setWaitsAs(null);
    send();
  }, [goes, send]);
  return {
    send: () => (onTheirWay === "" ? send() : setWaitsAs(key)),
    hold: () => setWaitsAs(null),
    waitsFor: waits && onTheirWay !== "" ? onTheirWay : null,
  };
}
