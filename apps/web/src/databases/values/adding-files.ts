// Files from this device on their way into a row's value: picked, pasted or dropped. Each is
// made ready first and stands there then, while it is sent (attachments/sending.ts).

import { fileHeld, heldFile, type Page, type Property } from "@loom/contract";
import { fittingValue, listIn } from "@loom/databases";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { use, useEffect, useState, type ClipboardEvent, type DragEvent } from "react";
import { AttachmentServerContext } from "../../attachments/attachment-server.ts";
import { NotAddedError, prepareFile } from "../../attachments/prepare-file.ts";
import { blockComes, blockGoes, sendAttachment } from "../../attachments/sending.ts";
import { valueNow } from "../database-query.ts";
import { valueSpot } from "./from-value-to-value.ts";
import type { ValueProps } from "./row-value.tsx";

/** What a file is sent for, in the place of a Page's id: its Page may show it in its text too. */
const placeOf = (row: Page, property: Property) => `value:${valueSpot(row.id, property.id)}`;

export function useFilesOf({ row, property, value, keep, inSetup }: ValueProps) {
  const server = use(AttachmentServerContext);
  const queryClient = useQueryClient();
  /** The names of those being made ready. */
  const [adding, setAdding] = useState<readonly string[]>([]);
  const place = placeOf(row, property);
  const now = () => listIn(inSetup ? inSetup.now() : valueNow(queryClient, row, property));

  // One that was taken out before it was sent may be back by an Undo.
  useEffect(() => {
    for (const { id, name } of listIn(value).flatMap((each) => fileHeld(each) ?? [])) {
      blockComes(server, id, { pageId: place, name });
    }
  }, [server, value, place]);

  const add = async (files: readonly File[]) => {
    if (files.length === 0) return;
    const names = files.map(({ name }) => name);
    setAdding((others) => [...others, ...names]);
    const ready: string[] = [];
    for (const file of files) {
      try {
        const { attrs, file: made } = await prepareFile(file);
        sendAttachment(server, attrs.id, made, { pageId: place, name: attrs.name });
        ready.push(heldFile(attrs));
      } catch (error) {
        if (!(error instanceof NotAddedError)) console.error(error);
        toast.error(
          error instanceof NotAddedError
            ? error.message
            : t("pages.attached.addFailed", { name: file.name }),
        );
      }
    }
    setAdding((all) => all.slice(names.length));
    if (ready.length === 0) return;
    // In one go, which is one step of Undo. What is there already isn't added again.
    const all = fittingValue(property, [...now(), ...ready]);
    if (all) keep(all);
  };

  const takeOut = (id: string) => {
    const left = now().filter((each) => fileHeld(each)?.id !== id);
    keep(left.length > 0 ? left : null);
    blockGoes(id, place);
  };

  return { adding, add, takeOut };
}

const hasFiles = ({ types }: DataTransfer) => types.includes("Files");

/** What takes files that are dropped on it or pasted in it, and whether some are over it. */
export function useTakesFiles(add: (files: readonly File[]) => Promise<void>) {
  const [isOver, setIsOver] = useState(false);
  useEffect(() => stayInLoom(), []);
  const take = (event: DragEvent | ClipboardEvent, files: FileList) => {
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    void add([...files]);
  };
  return {
    isOver,
    takes: {
      onDragOver: (event: DragEvent) => {
        if (!hasFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
        setIsOver(true);
      },
      onDragLeave: () => setIsOver(false),
      onDrop: (event: DragEvent) => {
        setIsOver(false);
        take(event, event.dataTransfer.files);
      },
      onPaste: (event: ClipboardEvent) => take(event, event.clipboardData.files),
    },
  };
}

/** How many values that take files are drawn now. */
let taking = 0;
/** A file dropped beside such a value does nothing, where the browser would leave Loom to show it. */
function stayInLoom(): () => void {
  taking += 1;
  if (taking === 1) for (const type of dragging) window.addEventListener(type, leaveAlone);
  return () => {
    taking -= 1;
    if (taking === 0) for (const type of dragging) window.removeEventListener(type, leaveAlone);
  };
}
const dragging = ["dragover", "drop"] as const;
function leaveAlone(event: globalThis.DragEvent): void {
  if (event.defaultPrevented || !event.dataTransfer || !hasFiles(event.dataTransfer)) return;
  event.preventDefault();
  if (event.type === "dragover") event.dataTransfer.dropEffect = "none";
}
