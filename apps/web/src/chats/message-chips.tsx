// What goes with a message besides its words, on the box it is written in: a chip for each,
// and the way to pick files. In a file of their own, without the chat or the editor behind
// them, since the page a phone keeps (quick-note/phone) shows them too.

import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { FileDiff, FileText, Image as ImageIcon, Paperclip, TextSelect, X } from "lucide-react";
import { use, useRef } from "react";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { tryAgain, useSending } from "../attachments/sending.ts";
import { useTakesLong } from "../attachments/takes-long.ts";
import { failedWords, unsentWords } from "../pages/attachment-words.ts";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePages } from "../pages/pages-query.ts";
import { useComposerStore } from "./composer-store.ts";
import { attachmentsOf, chipKey, chipLabel, chipPlace, type ContextChip } from "./context-chips.ts";
import { takeOff, useAddFiles, type OnceThere } from "./message-files.ts";

const chipIcons: Record<Exclude<ContextChip["kind"], "page">, typeof FileText> = {
  file: FileText,
  lines: TextSelect,
  diff: FileDiff,
  image: ImageIcon,
  attachment: Paperclip,
  outside: Paperclip,
  words: TextSelect,
};

/** The chips of a composer, each removable before sending, and what its message still waits for. */
export function ChipList({
  composerKey,
  chips,
  onceThere,
  label = "Context",
  className,
}: {
  composerKey: string;
  chips: readonly ContextChip[];
  /** Of a message that can be sent before its files are there. */
  onceThere?: OnceThere;
  label?: string;
  className?: string;
}) {
  const adding = useComposerStore((state) => state.adding[composerKey]) ?? [];
  const waitsFor = onceThere?.waitsFor ?? null;
  if (chips.length === 0 && adding.length === 0) return null;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {chips.length > 0 && (
        <ul aria-label={label} className="flex flex-wrap gap-1">
          {chips.map((chip) => (
            <Chip key={chipKey(chip)} composerKey={composerKey} chip={chip} />
          ))}
        </ul>
      )}
      {attachmentsOf(chips).map(({ id, name }) => (
        <NotSent key={id} id={id} name={name} />
      ))}
      {(waitsFor !== null || adding.length > 0) && (
        <p role="status" className="text-2xs wrap-anywhere text-muted-foreground">
          {waitsFor === null
            ? `Adding ${adding.map(({ name }) => name).join(", ")}…`
            : waitsFor === ""
              ? "Sends as soon as it can."
              : `Sends once Loom has ${waitsFor}.`}
        </p>
      )}
    </div>
  );
}

/** Under the chips, of one that isn't sent by itself: why, and the way to send it all the same. */
function NotSent({ id, name }: { id: string; name: string }) {
  const server = use(AttachmentServerContext);
  const trouble = useSending(({ files }) => files[id]?.trouble);
  if (!trouble) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-1.5 text-2xs">
      <span className="wrap-anywhere text-muted-foreground">
        {name}: {failedWords[trouble]}
      </span>
      <Button
        type="button"
        variant="outline"
        size="xs"
        aria-label={`Try again to send ${name}`}
        onClick={() => tryAgain(server, id)}
      >
        Try again
      </Button>
    </div>
  );
}

function Chip({ composerKey, chip }: { composerKey: string; chip: ContextChip }) {
  const label = chipLabel(chip);
  return (
    <li
      title={chipPlace(chip)}
      className="flex max-w-full items-center gap-1 rounded-md bg-chip py-0.5 pr-0.5 pl-1.5 text-2xs text-foreground"
    >
      <ChipSign chip={chip} />
      <span className="truncate">{label}</span>
      {chip.kind === "attachment" && <HowFar id={chip.id} />}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={`Remove ${label}`}
        onClick={() => takeOff(composerKey, chip)}
      >
        <X />
      </Button>
    </li>
  );
}

/** How much of a file has arrived, once that takes longer than a moment. */
function HowFar({ id }: { id: string }) {
  const sending = useSending(({ files }) => files[id]);
  const takesLong = useTakesLong(sending !== undefined && !sending.waits);
  if (!sending || sending.trouble || !(sending.waits || takesLong)) return null;
  const share = sending.file.size === 0 ? 1 : sending.sent / sending.file.size;
  return (
    <span className="shrink-0 text-muted-foreground tabular-nums">
      {sending.waits ? unsentWords : `${Math.round(share * 100)}%`}
    </span>
  );
}

function ChipSign({ chip }: { chip: ContextChip }) {
  if (chip.kind === "page") return <PageSign id={chip.id} />;
  const isPicture = chip.kind === "attachment" && chip.width !== undefined;
  const Icon = isPicture ? ImageIcon : chipIcons[chip.kind];
  return <Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" />;
}

function PageSign({ id }: { id: string }) {
  const pages = usePages();
  return (
    <span className="flex shrink-0 text-muted-foreground [&>svg]:size-3">
      <PageIcon icon={pages?.find((page) => page.id === id)?.icon ?? null} />
    </span>
  );
}

/**
 * Files from the person's computer, picked rather than dropped: the keyboard's
 * way to what dropping a file does.
 */
export function AttachFiles({
  composerKey,
  opensFiles = true,
}: {
  composerKey: string;
  /** Whether the chat's agent opens files on this computer. */
  opensFiles?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const addFiles = useAddFiles(composerKey, opensFiles);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Attach files"
        title="Attach files"
        onClick={() => input.current?.click()}
      >
        <Paperclip />
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          addFiles(files);
        }}
      />
    </>
  );
}
