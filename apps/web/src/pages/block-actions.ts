// What can be done to the blocks that are held, once: the grip's menu draws it as a
// menu (block-menu.tsx) and a phone as rows in the keyboard's place (phone-bar.tsx).
// One thing more to do is one more here. What only a phone needs, such as Indent, which
// Tab does elsewhere, stands there.

import {
  cardColours,
  isPdf,
  type CardColour,
  type NamedLook,
  type OptionColour,
} from "@loom/contract";
import { optionColourName } from "@loom/databases";
import { t } from "@loom/language";
import {
  attachmentOf,
  cardColourOf,
  embeddedAs,
  embedHeights,
  embedIn,
  lookOf,
  mostColumns,
  pictureWidths,
  widestBeside,
  widthsLike,
  widthsOf,
  withWidth,
  type FileAttrs,
} from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";
import {
  Captions,
  Columns2,
  Copy,
  Database,
  Download,
  ExternalLink,
  EyeOff,
  FileOutput,
  Link,
  Minus,
  MoveDown,
  MoveLeft,
  MoveRight,
  MoveUp,
  PaintBucket,
  Plus,
  RefreshCw,
  RefreshCwOff,
  Rows2,
  Ruler,
  Sparkles,
  Square,
  SquareX,
  Trash2,
  Type,
  UnfoldVertical,
  type LucideIcon,
} from "lucide-react";
import { use } from "react";
import { useIsHere } from "../attachments/attachment-query.ts";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import type { Chord } from "../keyboard/chords.ts";
import { moveKeys, moveLineKeys } from "../keyboard/text-keys.ts";
import { useAskAbout } from "./ask-claude.tsx";
import { besideAbove, moveBeside, topmost } from "./beside.ts";
import { act, grip, grippedIn } from "./block-editing.ts";
import { glideBlocks } from "./block-motion.ts";
import { kindOf, nameOfKind, pageKind, turnsInto, type KindNow } from "./block-kinds.ts";
import {
  addColumn,
  boxed,
  cardAround,
  around,
  canMove,
  duplicate,
  giveLook,
  held,
  moveBy,
  remove,
  stackColumns,
  styledAround,
  turnInto,
  unboxed,
  type Held,
} from "./blocks.ts";
import { glideWidths } from "./columns-view.ts";
import { areBeside, columnOf } from "./drawn-blocks.ts";
import { StyleAround } from "./page-look.tsx";
import { hasRoom } from "./side-landing.ts";
import { CopyPartLinkContext } from "./part-links.ts";
import { useIsShown, useShownWebsites } from "./shown-websites.ts";
import { SendingBlocksContext, type SendingBlocks } from "./sending-blocks.ts";
import { copySynced, stopSyncing, sync, syncedAround } from "./synced-editing.ts";
import {
  canMoveLine,
  cellIn,
  changeTable,
  linesIn,
  moveLine,
  placeInTable,
  selectedLine,
  type Line,
  type TableChange,
} from "./table-editing.ts";
import { addTab } from "./tab-editing.ts";
import { glideTableLine } from "./table-motion.ts";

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
  goesTo?: "chat" | "caption" | "dialog";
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
  /** A colour in the place of its sign. */
  swatch?: OptionColour | "quiet";
  isNow: boolean;
  /** Why it can't be picked now. */
  withheld?: string | null;
  /** Does nothing for the one it is. */
  run: () => void;
}

export type BlockAction = DoingAction | LeadingAction | PickingAction;

export interface BlockActions {
  /** What only a table, tabs, a picture or a file has. */
  own: BlockAction[];
  /** Of the columns the blocks are in, or are. */
  columns: (DoingAction | PickingAction)[];
  /** One of the looks the Page has for its blocks. Null where it has none. */
  look: PickingAction | null;
  /** Puts them in a card, or changes the one they are in, or are. */
  card: (DoingAction | PickingAction)[];
  /** Null for what has no lines, such as a table. */
  turnInto: PickingAction | null;
  duplicate: DoingAction;
  /** To this block, or to the first of several. Null where the text is only shown. */
  copyLink: DoingAction | null;
  /** Has them stand in other Pages too, or ends that. */
  synced: DoingAction[];
  /** To another Page. Null where the text is only shown. */
  moveTo: DoingAction | null;
  moves: DoingAction[];
  /** Null where no chat can be. */
  ask: DoingAction | null;
  remove: DoingAction;
}

type Press = "click" | "tap";

/** Of the block the grip holds, or else those that are marked or selected in. */
export function useBlockActions(
  editor: Editor,
  /** How a cell is gone into. */
  press: Press,
): BlockActions | null {
  const { state, view } = editor;
  const askAbout = useAskAbout(editor);
  const sending = use(SendingBlocksContext);
  const copyLink = use(CopyPartLinkContext);
  const { looks = [] } = use(StyleAround) ?? {};
  const blocks = held(state, grippedIn(state)?.at);
  const first = blocks && state.doc.nodeAt(blocks.from)!;
  const only = first?.nodeSize === (blocks && blocks.to - blocks.from) ? first : null;
  const ofOthers = [
    ...useFileActions(view, blocks?.from ?? 0, only),
    ...useWebsiteActions(view, blocks?.from ?? 0, only),
    ...(only?.type.name === "tabs"
      ? [{ name: t("pages.tabs.add"), sign: Plus, run: () => addTab(view, blocks!.from) }]
      : []),
  ];
  if (!blocks) return null;
  const kind = kindOf(state, blocks);
  return {
    own:
      only?.type.name === "table"
        ? [
            ...tableActions(state, view, blocks.from, press),
            ...(sending
              ? [
                  {
                    name: t("pages.block.toDatabase"),
                    sign: Database,
                    withheld: sending.whyNoPage(),
                    run: () => sending.toDatabase(view, blocks),
                  },
                ]
              : []),
          ]
        : ofOthers,
    columns: columnActions(state, view, blocks.from),
    look: lookAction(state, view, blocks, looks),
    card: cardActions(state, view, blocks),
    turnInto: kind && {
      name: t("pages.block.turnInto"),
      sign: Type,
      choices: kindChoices(view, kind, sending),
    },
    duplicate: { name: t("pages.block.duplicate"), sign: Copy, run: () => act(view, duplicate) },
    copyLink: copyLink && {
      name: t("shell.copyLink"),
      sign: Link,
      run: () => copyLink(view, blocks.from),
    },
    synced: sending ? syncedActions(state, view, blocks) : [],
    moveTo: sending && {
      name: t("shell.moveTo"),
      sign: FileOutput,
      goesTo: "dialog",
      run: () => sending.askWhere(view, blocks),
    },
    moves: [
      move(state, view, blocks, -1),
      move(state, view, blocks, 1),
      ...besideActions(state, view, blocks),
    ],
    ask: askAbout && {
      name: t("pages.ask.claude"),
      sign: Sparkles,
      goesTo: "chat",
      run: () => askAbout(blocks),
    },
    // Undo brings it back, so it is no more than another action.
    remove: { name: t("shell.delete"), sign: Trash2, run: () => act(view, remove) },
  };
}

/** Where the text is only shown there are none, as with `moveTo`. */
function syncedActions({ doc }: EditorState, view: EditorView, blocks: Held): DoingAction[] {
  const at = syncedAround(doc, blocks);
  const copy = { name: t("pages.synced.copy"), sign: RefreshCw };
  if (at === null) return [{ ...copy, run: () => sync(view) }];
  return [
    { ...copy, run: () => copySynced(view, at) },
    { name: t("pages.synced.stop"), sign: RefreshCwOff, run: () => stopSyncing(view, at) },
  ];
}

/** The look they have, which their Page may have no more, is there to be taken away. */
function lookAction(
  { doc }: EditorState,
  view: EditorView,
  blocks: Held,
  looks: readonly NamedLook[],
): PickingAction | null {
  const box = styledAround(doc, blocks);
  const now = box === null ? null : lookOf(doc.nodeAt(box));
  if (now === null && looks.length === 0) return null;
  const names = new Set([...looks.map(({ name }) => name), ...(now === null ? [] : [now])]);
  return {
    name: t("pages.block.look"),
    sign: PaintBucket,
    choices: [null, ...names].map((look) => ({
      name: look ?? t("pages.block.noLook"),
      isNow: look === now,
      run: () => {
        if (look !== now) act(view, (tr, each) => giveLook(tr, each, look));
      },
    })),
  };
}

function cardActions({ doc }: EditorState, view: EditorView, blocks: Held): BlockActions["card"] {
  const at = cardAround(doc, blocks);
  if (at === null) {
    return [
      {
        name: t("pages.card.putIn"),
        sign: Square,
        run: () => act(view, (tr, each) => void boxed(tr, each, "card")),
      },
    ];
  }
  const now = cardColourOf(doc.nodeAt(at));
  return [
    {
      name: t("pages.card.color"),
      sign: PaintBucket,
      choices: [null, ...cardColours].map((colour) => ({
        name: nameOfCardColour(colour),
        ...(colour === null ? { sign: Square } : { swatch: colour === "gray" ? "quiet" : colour }),
        isNow: colour === now,
        run: () => {
          if (colour !== now) act(view, (tr) => tr.setNodeAttribute(at, "colour", colour));
        },
      })),
    },
    {
      name: t("pages.card.remove"),
      sign: SquareX,
      run: () => act(view, (tr) => unboxed(tr, at)),
    },
  ];
}

const nameOfCardColour = (colour: CardColour | null): string => {
  if (colour === null) return t("databases.setup.noColor");
  return colour === "gray" ? t("pages.card.gray") : optionColourName(colour);
};

/** What the blocks can be turned into, with the kind they are: another one, or a Page of their own. */
export const kindChoices = (
  view: EditorView,
  { now }: KindNow,
  sending: SendingBlocks | null,
): (Choice & Named & { id: string })[] => [
  ...turnsInto.map((kind) => ({
    id: kind.id,
    name: nameOfKind(kind),
    sign: kind.sign,
    isNow: kind.id === now?.id,
    run: () => {
      if (kind.id !== now?.id) act(view, (tr, each) => turnInto(tr, each, kind));
    },
  })),
  ...(sending
    ? [
        {
          id: pageKind.id,
          name: nameOfKind(pageKind),
          sign: pageKind.sign,
          isNow: false,
          withheld: sending.whyNoPage(),
          run: () => {
            const blocks = held(view.state, grippedIn(view.state)?.at);
            if (blocks) sending.toNewPage(view, blocks);
          },
        },
      ]
    : []),
];

const move = (state: EditorState, view: EditorView, blocks: Held, by: -1 | 1): DoingAction => ({
  name: by < 0 ? t("shell.moveUp") : t("shell.moveDown"),
  sign: by < 0 ? MoveUp : MoveDown,
  // With a whole row selected they move that.
  ...(selectedLine(state)?.line === "row" ? {} : { keys: by < 0 ? moveKeys.up : moveKeys.down }),
  withheld: canMove(state.doc, blocks, by) ? null : by < 0 ? t("shell.atTop") : t("shell.atBottom"),
  run: () => glideBlocks(view, () => act(view, (tr, each) => moveBy(tr, each, by))),
});

/** What a drag to a block's side does. None where columns have no room, or the blocks are in some. */
function besideActions({ doc }: EditorState, view: EditorView, blocks: Held): DoingAction[] {
  const beside = besideAbove(doc, blocks);
  if (beside === "in columns") return [];
  const action = { name: t("pages.block.besideAbove"), sign: Columns2 };
  if (beside === "none above") {
    return hasRoom(view, topmost(doc, blocks), 2)
      ? [{ ...action, withheld: t("shell.atTop"), run: () => {} }]
      : [];
  }
  const columns = beside.index + 1;
  if (columns <= mostColumns && !hasRoom(view, beside.at, columns)) return [];
  return [
    {
      ...action,
      withheld: columns > mostColumns ? t("pages.block.columnRoom", { most: mostColumns }) : null,
      run: () => glideBlocks(view, () => act(view, (tr, each) => moveBeside(tr, each, beside))),
    },
  ];
}

const tableChanges = (): (Named & { change: TableChange })[] => [
  { change: "add-row", name: t("pages.block.addRow"), sign: Plus },
  { change: "add-column", name: t("pages.block.addColumnAfter"), sign: Plus },
  { change: "remove-row", name: t("pages.block.removeRow"), sign: Minus },
  { change: "remove-column", name: t("pages.block.removeColumn"), sign: Minus },
];

const tableMoves = (): (Named & { line: Line; by: -1 | 1; atEnd: string })[] => [
  {
    line: "row",
    by: -1,
    name: t("pages.block.moveRowUp"),
    sign: MoveUp,
    atEnd: t("pages.block.firstRow"),
  },
  {
    line: "row",
    by: 1,
    name: t("pages.block.moveRowDown"),
    sign: MoveDown,
    atEnd: t("pages.block.lastRow"),
  },
  {
    line: "column",
    by: -1,
    name: t("pages.block.moveColumnLeft"),
    sign: MoveLeft,
    atEnd: t("pages.block.firstColumn"),
  },
  {
    line: "column",
    by: 1,
    name: t("pages.block.moveColumnRight"),
    sign: MoveRight,
    atEnd: t("pages.block.lastColumn"),
  },
];

/** They are about the cell the caret is in, which is marked meanwhile. */
function tableActions(
  state: EditorState,
  view: EditorView,
  table: number,
  press: Press,
): DoingAction[] {
  const cell = cellIn(state, table);
  const noCell = cell === null ? t(`pages.block.${press}Cell`) : null;
  const node = state.doc.nodeAt(table)!;
  const place = cell === null ? null : placeInTable(node, table, cell);
  const selected = selectedLine(state)?.line;
  return [
    ...tableChanges().map(({ change, name, sign }) => ({
      name,
      sign,
      withheld: noCell,
      run: () => act(view, (tr) => changeTable(tr, table, cell!, change)),
    })),
    ...tableMoves().map(({ line, by, name, sign, atEnd }) => {
      const from = place?.[line] ?? 0;
      const isAtEnd = by < 0 ? from === 0 : from === linesIn(node, line) - 1;
      const isHeld = !canMoveLine(node, line, from, from + by);
      return {
        name,
        sign,
        ...(line === selected ? { keys: moveLineKeys[line][by < 0 ? "back" : "on"] } : {}),
        withheld: noCell ?? (isAtEnd ? atEnd : isHeld ? t("pages.block.mergedCells") : null),
        run: () =>
          glideTableLine(view, { at: table, line, index: from }, from + by, () =>
            act(view, (tr) => moveLine(tr, table, line, from, from + by)),
          ),
      };
    }),
  ];
}

/** The widths a column can be given by name, in the parts of `widthsOf`. */
const namedWidths = [
  ["quarter", 3],
  ["third", 4],
  ["half", 6],
  ["twoThirds", 8],
  ["threeQuarters", 9],
] as const;

/** How wide the column around `at` is, which its edge is dragged to as well. */
function widthAction(
  { doc }: EditorState,
  view: EditorView,
  columns: number,
  at: number,
): PickingAction {
  const index = doc.resolve(columnOf(doc, at)!).index();
  const widths = widthsOf(doc.nodeAt(columns)!);
  return {
    name: t("pages.block.columnWidth"),
    sign: Ruler,
    choices: namedWidths
      .filter(([, width]) => width <= widestBeside(widths.length - 1))
      .map(([name, width]) => {
        const isNow = widths[index] === width;
        return {
          name: t(`pages.block.columnWidths.${name}`),
          isNow,
          run: () => {
            if (isNow) return;
            const own = widthsLike(withWidth(widths, index, width));
            glideWidths(view.nodeDOM(columns) as HTMLElement, () =>
              act(view, (tr) => tr.setNodeAttribute(columns, "widths", own)),
            );
          },
        };
      }),
  };
}

/** About all the columns around `at`, or those that start there. */
function columnActions(state: EditorState, view: EditorView, at: number): BlockActions["columns"] {
  const { doc } = state;
  const isThem = doc.nodeAt(at)?.type.name === "columns";
  const columns = isThem ? at : around(doc, at, "columns");
  if (columns === null) return [];
  return [
    {
      name: t("pages.block.addColumn"),
      sign: Columns2,
      withheld:
        doc.nodeAt(columns)!.childCount < mostColumns
          ? null
          : t("pages.block.columnRoom", { most: mostColumns }),
      run: () => act(view, (tr) => addColumn(tr, columns)),
    },
    // Where they stand one under the other each is as wide as the text.
    ...(!isThem && areBeside(view, columns) ? [widthAction(state, view, columns, at)] : []),
    {
      name: t("pages.block.stack"),
      sign: Rows2,
      run: () => act(view, (tr) => stackColumns(tr, columns)),
    },
  ];
}

/** What can be done to a website in the text; nothing for any other block. */
function useWebsiteActions(view: EditorView, at: number, block: Node | null): BlockAction[] {
  const website = embedIn(block);
  const isShown = useIsShown(website?.address);
  if (!website) return [];
  const { address } = website;
  const heights: BlockAction = {
    name: t("pages.embed.height"),
    sign: UnfoldVertical,
    choices: embedHeights.map((height) => ({
      name: t(`pages.embed.heights.${height}`),
      isNow: height === website.height,
      run: () => {
        if (height !== website.height) act(view, (tr) => tr.setNodeAttribute(at, "height", height));
      },
    })),
  };
  return [
    // A video has its own shape, and so has a player of sound.
    ...(embeddedAs(address).shape === "page" ? [heights] : []),
    {
      name: t("common.open"),
      sign: ExternalLink,
      link: { href: address, target: "_blank", rel: "noopener noreferrer" },
    },
    ...(isShown
      ? [
          {
            name: t("pages.embed.hide"),
            sign: EyeOff,
            run: () => useShownWebsites.getState().hide(address),
          },
        ]
      : []),
  ];
}

/** What can be done to a picture or a file by itself; nothing for any other block. */
function useFileActions(view: EditorView, at: number, block: Node | null): BlockAction[] {
  const server = use(AttachmentServerContext);
  const file: FileAttrs | null = block && attachmentOf(block);
  const isHere = useIsHere(file?.id ?? null);
  if (!block || !file) return [];
  const { id, name } = file;
  const ofPicture: BlockAction[] = [
    {
      name: t("pages.picture.width"),
      sign: Ruler,
      choices: pictureWidths.map((width) => {
        const isNow = width === block.attrs["shown"];
        return {
          name: t(`pages.picture.${width}`),
          isNow,
          run: () => {
            if (!isNow) act(view, (tr) => tr.setNodeAttribute(at, "shown", width));
          },
        };
      }),
    },
    {
      name: block.attrs["caption"]
        ? t("pages.picture.changeCaption")
        : t("pages.picture.addCaption"),
      sign: Captions,
      goesTo: "caption",
      run: () => grip(view, { at, by: "caption" }),
    },
  ];
  const open: BlockAction = {
    name: t("common.open"),
    sign: ExternalLink,
    link: { href: server.url(id, name), target: "_blank", rel: "noopener" },
  };
  const download = { name: t("pages.attached.download"), sign: Download };
  return [
    ...(block.type.name === "picture" ? ofPicture : []),
    ...(isHere && isPdf(name) ? [open] : []),
    isHere
      ? { ...download, link: { href: server.url(id, name, { save: true }), download: name } }
      : {
          ...download,
          withheld: t("pages.attached.notHere", { name }),
          run: () => {},
        },
  ];
}
