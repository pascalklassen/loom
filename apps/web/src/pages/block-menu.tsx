// What a block's menu holds: the kinds it can be turned into, and what else can be
// done to it. One thing more to do is one more item here.

import { isPdf } from "@loom/contract";
import { attachmentOf, pictureWidths, type FileAttrs, type PictureWidth } from "@loom/pages";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Kbd } from "@loom/ui/components/kbd";
import { Withheld } from "@loom/ui/components/withheld";
import type { Editor } from "@tiptap/react";
import {
  Captions,
  Check,
  Copy,
  Download,
  ExternalLink,
  Minus,
  MoveDown,
  MoveUp,
  Plus,
  Ruler,
  Sparkles,
  Trash2,
  Type,
  type LucideIcon,
} from "lucide-react";
import { use, type ReactNode } from "react";
import { useAttachment } from "../attachments/attachment-query.ts";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { useAskAbout } from "./ask-claude.tsx";
import { act, grip, grippedIn } from "./block-editing.ts";
import { turnsInto } from "./block-kinds.ts";
import { canMove, duplicate, hasLines, held, kindsIn, moveBy, remove, turnInto } from "./blocks.ts";
import { cellIn, changeTable, type TableChange } from "./table-editing.ts";

export function BlockMenuItems({ editor }: { editor: Editor }) {
  const { state, view } = editor;
  const askAbout = useAskAbout(editor);
  const blocks = held(state, grippedIn(state)?.at);
  if (!blocks) return null;
  const platform = detectPlatform();
  const first = state.doc.nodeAt(blocks.from)!;
  const isOne = first.nodeSize === blocks.to - blocks.from;
  const isTable = first.type.name === "table" && isOne;
  const file = isOne ? attachmentOf(first) : null;
  const withText = kindsIn(state.doc, blocks).filter(({ block }) => hasLines(block));
  return (
    <>
      {isTable && <TableItems editor={editor} table={blocks.from} />}
      {file && <AttachmentItems editor={editor} at={blocks.from} file={file} />}
      {withText.length > 0 && (
        <>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Type />
              Turn into
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-48">
              {turnsInto.map((kind) => {
                const now = withText.every(({ block, list }) => kind.is(block, list));
                return (
                  <DropdownMenuItem
                    key={kind.id}
                    onSelect={() => {
                      if (!now) act(view, (tr, each) => turnInto(tr, each, kind.make));
                    }}
                  >
                    <kind.sign />
                    {kind.name}
                    {now && <Check aria-label="Now" className="ml-auto" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuItem onSelect={() => act(view, duplicate)}>
        <Copy />
        Duplicate
      </DropdownMenuItem>
      <Move
        sign={<MoveUp />}
        name="Move up"
        keys={formatChord("Alt+ArrowUp", platform)}
        withheld={canMove(state.doc, blocks, -1) ? null : "It's at the top."}
        run={() => act(view, (tr, each) => moveBy(tr, each, -1))}
      />
      <Move
        sign={<MoveDown />}
        name="Move down"
        keys={formatChord("Alt+ArrowDown", platform)}
        withheld={canMove(state.doc, blocks, 1) ? null : "It's at the bottom."}
        run={() => act(view, (tr, each) => moveBy(tr, each, 1))}
      />
      {askAbout && (
        <DropdownMenuItem onSelect={() => askAbout(blocks)}>
          <Sparkles />
          Ask Claude
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={() => act(view, remove)}>
        <Trash2 />
        Delete
      </DropdownMenuItem>
    </>
  );
}

export const tableItems: { change: TableChange; name: string; sign: LucideIcon }[] = [
  { change: "add-row", name: "Add a row below", sign: Plus },
  { change: "add-column", name: "Add a column after", sign: Plus },
  { change: "remove-row", name: "Remove this row", sign: Minus },
  { change: "remove-column", name: "Remove this column", sign: Minus },
];

/** They are about the cell the caret is in, which is marked while the menu is open. */
function TableItems({ editor: { state, view }, table }: { editor: Editor; table: number }) {
  const cell = cellIn(state, table);
  return (
    <>
      {tableItems.map(({ change, name, sign: Sign }) => (
        <DropdownMenuItem
          key={change}
          disabled={cell === null}
          onSelect={() => act(view, (tr) => changeTable(tr, table, cell!, change))}
        >
          <Sign />
          {cell === null ? <Withheld why="Click into a cell first.">{name}</Withheld> : name}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
    </>
  );
}

export const widthNames: Record<PictureWidth, string> = {
  small: "Small",
  medium: "Medium",
  full: "Full",
};

/** What can be done to a picture or a file by itself. */
function AttachmentItems({
  editor: { state, view },
  at,
  file: { id, name },
}: {
  editor: Editor;
  at: number;
  file: FileAttrs;
}) {
  const server = use(AttachmentServerContext);
  const isHere = useAttachment(id, name).state === "here";
  const { type, attrs } = state.doc.nodeAt(at)!;
  const isPicture = type.name === "picture";
  return (
    <>
      {isPicture && (
        <>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Ruler />
              Width
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {pictureWidths.map((width) => (
                <DropdownMenuItem
                  key={width}
                  onSelect={() => {
                    if (width === attrs["shown"]) return;
                    act(view, (tr) => tr.setNodeAttribute(at, "shown", width));
                  }}
                >
                  {widthNames[width]}
                  {width === attrs["shown"] && <Check aria-label="Now" className="ml-auto" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onSelect={() => grip(view, { at, by: "caption" })}>
            <Captions />
            {attrs["caption"] ? "Change the caption" : "Add a caption"}
          </DropdownMenuItem>
        </>
      )}
      {isHere && isPdf(name) && (
        <DropdownMenuItem asChild>
          <a href={server.url(id, name)} target="_blank" rel="noopener">
            <ExternalLink />
            Open
          </a>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem asChild={isHere} disabled={!isHere}>
        {isHere ? (
          <a href={server.url(id, name, { save: true })} download={name}>
            <Download />
            Download
          </a>
        ) : (
          <>
            <Download />
            <Withheld why={`Loom doesn't have ${name} yet, or any more.`}>Download</Withheld>
          </>
        )}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  );
}

function Move({
  sign,
  name,
  keys,
  withheld,
  run,
}: {
  sign: ReactNode;
  name: string;
  keys: string;
  /** Why it can't go there. */
  withheld: string | null;
  run: () => void;
}) {
  return (
    <DropdownMenuItem disabled={withheld !== null} onSelect={run}>
      {sign}
      {withheld ? <Withheld why={withheld}>{name}</Withheld> : name}
      <span className="ml-auto flex pl-4 touch:hidden">
        <Kbd>{keys}</Kbd>
      </span>
    </DropdownMenuItem>
  );
}
