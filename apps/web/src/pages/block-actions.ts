// What can be done to the blocks that are held, once: the grip's menu draws it as a
// menu (block-menu.tsx) and a phone as rows in the keyboard's place (phone-bar.tsx).
// One thing more to do is one more here. What only a phone needs, such as Indent, which
// Tab does elsewhere, stands there.

import { isPdf } from "@loom/contract";
import {
  attachmentOf,
  mostColumns,
  pictureWidths,
  type FileAttrs,
  type PictureWidth,
} from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";
import {
  Captions,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  Minus,
  MoveDown,
  MoveUp,
  Plus,
  Rows2,
  Ruler,
  Sparkles,
  Trash2,
  Type,
  type LucideIcon,
} from "lucide-react";
import { use } from "react";
import { useIsHere } from "../attachments/attachment-query.ts";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import type { Chord } from "../keyboard/chords.ts";
import { moveKeys } from "../keyboard/text-keys.ts";
import { useAskAbout } from "./ask-claude.tsx";
import { act, grip, grippedIn } from "./block-editing.ts";
import { kindOf, turnsInto, type KindNow } from "./block-kinds.ts";
import {
  addColumn,
  around,
  canMove,
  duplicate,
  held,
  moveBy,
  remove,
  stackColumns,
  turnInto,
  type Held,
} from "./blocks.ts";
import { cellIn, changeTable, type TableChange } from "./table-editing.ts";

interface Named {
  name: string;
  sign: LucideIcon;
}

/** Does something here. */
export interface DoingAction extends Named {
  run: () => void;
  /** Why it can't be done now. */
  withheld?: string | null;
  keys?: Chord;
  /** Where the person goes on after it, if not where they were. */
  goesTo?: "chat" | "caption";
}

/** Opens or saves something. */
export interface LeadingAction extends Named {
  link: { href: string; target?: string; rel?: string; download?: string };
}

/** Has one of several picked. */
export interface PickingAction extends Named {
  choices: Choice[];
}

export interface Choice {
  name: string;
  /** Without one, its action's serves where each row has a sign. */
  sign?: LucideIcon;
  isNow: boolean;
  /** Does nothing for the one it is. */
  run: () => void;
}

export type BlockAction = DoingAction | LeadingAction | PickingAction;

export interface BlockActions {
  /** What only a table, a picture or a file has. */
  own: BlockAction[];
  /** Of the columns the blocks are in, or are. */
  columns: DoingAction[];
  /** Null for what has no lines, such as a table. */
  turnInto: PickingAction | null;
  duplicate: DoingAction;
  moves: DoingAction[];
  /** Null where no chat can be. */
  ask: DoingAction | null;
  remove: DoingAction;
}

/** Of the block the grip holds, or else those that are marked or selected in. */
export function useBlockActions(
  editor: Editor,
  /** How a cell is gone into. */
  press: "Click" | "Tap",
): BlockActions | null {
  const { state, view } = editor;
  const askAbout = useAskAbout(editor);
  const blocks = held(state, grippedIn(state)?.at);
  const first = blocks && state.doc.nodeAt(blocks.from)!;
  const only = first?.nodeSize === (blocks && blocks.to - blocks.from) ? first : null;
  const ofFile = useFileActions(view, blocks?.from ?? 0, only);
  if (!blocks) return null;
  const kind = kindOf(state, blocks);
  return {
    own: only?.type.name === "table" ? tableActions(state, view, blocks.from, press) : ofFile,
    columns: columnActions(state, view, blocks.from),
    turnInto: kind && {
      name: "Turn into",
      sign: Type,
      choices: kindChoices(view, kind),
    },
    duplicate: { name: "Duplicate", sign: Copy, run: () => act(view, duplicate) },
    moves: [move(state, view, blocks, -1), move(state, view, blocks, 1)],
    ask: askAbout && {
      name: "Ask Claude",
      sign: Sparkles,
      goesTo: "chat",
      run: () => askAbout(blocks),
    },
    // Undo brings it back, so it is no more than another action.
    remove: { name: "Delete", sign: Trash2, run: () => act(view, remove) },
  };
}

/** The kinds the blocks can be turned into, with the one they are. */
export const kindChoices = (
  view: EditorView,
  { now }: KindNow,
): (Choice & Named & { id: string })[] =>
  turnsInto.map((kind) => ({
    id: kind.id,
    name: kind.name,
    sign: kind.sign,
    isNow: kind.id === now?.id,
    run: () => {
      if (kind.id !== now?.id) act(view, (tr, each) => turnInto(tr, each, kind));
    },
  }));

const move = (state: EditorState, view: EditorView, blocks: Held, by: -1 | 1): DoingAction => ({
  name: by < 0 ? "Move up" : "Move down",
  sign: by < 0 ? MoveUp : MoveDown,
  keys: by < 0 ? moveKeys.up : moveKeys.down,
  withheld: canMove(state.doc, blocks, by)
    ? null
    : by < 0
      ? "It's at the top."
      : "It's at the bottom.",
  run: () => act(view, (tr, each) => moveBy(tr, each, by)),
});

const tableChanges: (Named & { change: TableChange })[] = [
  { change: "add-row", name: "Add a row below", sign: Plus },
  { change: "add-column", name: "Add a column after", sign: Plus },
  { change: "remove-row", name: "Remove this row", sign: Minus },
  { change: "remove-column", name: "Remove this column", sign: Minus },
];

/** They are about the cell the caret is in, which is marked meanwhile. */
function tableActions(
  state: EditorState,
  view: EditorView,
  table: number,
  press: string,
): DoingAction[] {
  const cell = cellIn(state, table);
  return tableChanges.map(({ change, name, sign }) => ({
    name,
    sign,
    withheld: cell === null ? `${press} into a cell first.` : null,
    run: () => act(view, (tr) => changeTable(tr, table, cell!, change)),
  }));
}

/** About all the columns around `at`, or those that start there. */
function columnActions(state: EditorState, view: EditorView, at: number): DoingAction[] {
  const { doc } = state;
  const isThem = doc.nodeAt(at)?.type.name === "columns";
  const columns = isThem ? at : around(doc, at, "columns");
  if (columns === null) return [];
  return [
    {
      name: "Add a column",
      sign: Columns2,
      withheld:
        doc.nodeAt(columns)!.childCount < mostColumns ? null : `There is room for ${mostColumns}.`,
      run: () => act(view, (tr) => addColumn(tr, columns)),
    },
    {
      name: "Stack the columns",
      sign: Rows2,
      run: () => act(view, (tr) => stackColumns(tr, columns)),
    },
  ];
}

const widthNames: Record<PictureWidth, string> = {
  small: "Small",
  medium: "Medium",
  full: "Full",
};

/** What can be done to a picture or a file by itself; nothing for any other block. */
function useFileActions(view: EditorView, at: number, block: Node | null): BlockAction[] {
  const server = use(AttachmentServerContext);
  const file: FileAttrs | null = block && attachmentOf(block);
  const isHere = useIsHere(file?.id ?? null);
  if (!block || !file) return [];
  const { id, name } = file;
  const ofPicture: BlockAction[] = [
    {
      name: "Width",
      sign: Ruler,
      choices: pictureWidths.map((width) => {
        const isNow = width === block.attrs["shown"];
        return {
          name: widthNames[width],
          isNow,
          run: () => {
            if (!isNow) act(view, (tr) => tr.setNodeAttribute(at, "shown", width));
          },
        };
      }),
    },
    {
      name: block.attrs["caption"] ? "Change the caption" : "Add a caption",
      sign: Captions,
      goesTo: "caption",
      run: () => grip(view, { at, by: "caption" }),
    },
  ];
  const open: BlockAction = {
    name: "Open",
    sign: ExternalLink,
    link: { href: server.url(id, name), target: "_blank", rel: "noopener" },
  };
  const download = { name: "Download", sign: Download };
  return [
    ...(block.type.name === "picture" ? ofPicture : []),
    ...(isHere && isPdf(name) ? [open] : []),
    isHere
      ? { ...download, link: { href: server.url(id, name, { save: true }), download: name } }
      : {
          ...download,
          withheld: `Loom doesn't have ${name} yet, or no longer has it.`,
          run: () => {},
        },
  ];
}
