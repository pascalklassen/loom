// Claude's Restore: brings back what was. A Page out of the Trash, a Page as one of its
// Versions says, or the Pages as they were before its own last turn. The first two are
// changes of the turn they are done in and undone with it; the last is an Undo like the
// person's, with its Redo in the chat (docs/adr/0008-pages-live-in-looms-database.md).

import {
  counted,
  pageIdFrom,
  pageTitle,
  type LeftAlone,
  type LoomToolInput,
  type RestoreAsks,
} from "@loom/contract";
import { loomTool, ToolRefusal, type AgentTool, type ToolAnswer } from "../agents/agent-tool.ts";
import type { Restoring } from "../pages/restoring.ts";
import type { TurnUndo } from "../undo/turn-undo.ts";
import { asContent, linkTo, linkToPage, oneLine } from "./content.ts";
import { answered, named, part, type Done, type SessionTools } from "./session-tools.ts";

/** What brings things back, for the Session that asks. */
export interface WaysBack {
  sessionId: string;
  /** The turn it is in. */
  turn: () => string;
  restoring: Pick<Restoring, "restore">;
  undo: Pick<TurnUndo, "last" | "take" | "restoredIn">;
  /** Does all of a call or nothing. */
  atOnce: <T>(work: () => T) => T;
}

type Asked = NonNullable<LoomToolInput<"restore">["pages"]>[number];

export function restoreTool(tools: SessionTools, ways: WaysBack): AgentTool {
  return loomTool("restore", {
    description:
      'Brings back what was. With `pages`, each comes out of the Trash, with what went there with it, to where it was; or with a `version` it says again what it said then: its title, its text, its look and its values, or how a Database is set up. All of them or none. find with `list: "trash"` says what is in the Trash, and read with `versions` which Versions a Page has. With `lastTurn` you take back your own changes when they were wrong or the person wants them gone; what anyone changed since stays, and the answer names it. Use it rather than writing a text again from memory. What the person deleted themselves, only they can restore.',
    readOnly: false,
    run: ({ pages, lastTurn }) => {
      if ((pages === undefined) === (lastTurn === undefined)) {
        throw new ToolRefusal("Give either `pages` or `lastTurn`.");
      }
      return pages ? broughtBack(tools, ways, pages) : takenBack(tools, ways);
    },
  });
}

function broughtBack(tools: SessionTools, ways: WaysBack, asked: readonly Asked[]): ToolAnswer {
  const { sight } = tools;
  const done = ways.atOnce(() => {
    /** What came back with one before it. */
    const back = new Set<string>();
    return asked.flatMap((each, index) =>
      part(`Page ${index + 1} of these`, () =>
        each.version === undefined
          ? outOfTrash(tools, ways, each.page, back)
          : [toVersion(tools, ways, { ...each, version: each.version })],
      ),
    );
  });
  return answered("Done. Read a Page again before you change its text.", done, sight.pages());
}

/** A Page with all that went into the Trash with it; nothing for one that is back already by this call. */
function outOfTrash(
  { sight, trash, pages, places, by }: SessionTools,
  { sessionId, turn, undo }: WaysBack,
  address: string,
  back: Set<string>,
): Done[] {
  const id = pageIdFrom(address);
  if (id !== null && back.has(id)) return [];
  const entry = sight.deleted(trash.list()).find((each) => each.pages.some((its) => its.id === id));
  if (!entry) {
    if (id !== null && !sight.seeing()(id)) {
      throw new ToolRefusal(
        `This chat sees nothing like that in the Trash: find with \`list: "trash"\` says what is there. What the person deleted themselves, only they can restore.`,
      );
    }
    // Refuses what is no address.
    const page = sight.page(address);
    throw new ToolRefusal(
      `${named(page)} isn't in the Trash. To go back to what it said before, give a \`version\`.`,
    );
  }
  const top = entry.pages[0]!;
  if (entry.kind === "page" && top.id !== id) {
    throw new ToolRefusal(
      `That Page went into the Trash with the one it is in, and comes back only with it: ${asContent(linkToPage(top))}`,
    );
  }
  const before = new Set(pages.list().map((page) => page.id));
  const wasOwn = trash.entryOf(top.id)?.turn === turn();
  trash.restore(entry.id, by());
  const now = pages.list();
  // What held it comes back too where it was in the Trash itself.
  const came = now.filter((page) => !before.has(page.id));
  // What this turn deleted itself is as it was before the turn.
  if (!wasOwn)
    undo.restoredIn(
      came.map((page) => page.id),
      { sessionId, turn: turn() },
    );
  for (const page of came) back.add(page.id);
  const ids = new Set(came.map((page) => page.id));
  const seen = sight.pages();
  return came
    .filter(({ parentId }) => parentId === null || !ids.has(parentId))
    .map((page) => {
      const along = came.filter((each) => each.id !== page.id && isIn(came, each, page.id)).length;
      return {
        page,
        change: { type: "restored", along },
        about: `: out of the Trash${along > 0 ? `, with ${counted(along, "Page")} in it` : ""}, in ${places().of(page, seen)}`,
      };
    });
}

const isIn = (
  pages: readonly { id: string; parentId: string | null }[],
  { parentId }: { parentId: string | null },
  holder: string,
): boolean => {
  if (parentId === null || parentId === holder) return parentId === holder;
  const above = pages.find(({ id }) => id === parentId);
  return above !== undefined && isIn(pages, above, holder);
};

function toVersion(
  { sight, pages, by }: SessionTools,
  { restoring }: WaysBack,
  { page: address, version }: Asked & { version: number },
): Done {
  const page = sight.pageToChange(address);
  if (page.locked) {
    throw new ToolRefusal("The person locked that Page, so only they can change it.");
  }
  const there = pages.versions(page.id).find(({ id }) => id === version);
  if (!there) {
    throw new ToolRefusal(
      `It has no Version ${version}. read with \`versions: true\` lists those it has.`,
    );
  }
  const { asks, left, restored } = restoring.restore({ pageId: page.id, versionId: version }, by());
  if (asks.length > 0) {
    throw new ToolRefusal(
      `Going back would empty values that no longer fit. Only the person can allow that, in the Page's history.\n${asContent(asks.map(lossInWords).join("\n"))}`,
    );
  }
  const stays = left.length > 0 ? `, but not ${left.map(leftInWords).join(", ")}` : "";
  return {
    page: pages.find(page.id) ?? page,
    change: { type: "restored", along: 0, at: there.at },
    about: restored ? `: as in Version ${version}${stays}` : ": it says that already",
  };
}

const lossInWords = ({ property, misfits, values }: RestoreAsks): string =>
  `- ${oneLine(property)}: ${misfits} of ${counted(values, "value")}`;

/** "the value of Due": what stays as it is, by the contract's own names for it. */
function leftInWords(left: LeftAlone): string {
  const { what, ...names } = left;
  const of = Object.values(names).map((name) => `“${oneLine(String(name))}”`);
  return [`the ${what}`, ...of].join(" ");
}

/** Undoes the last turn of the Session's own that is still there. */
function takenBack(tools: SessionTools, { sessionId, turn, undo }: WaysBack): ToolAnswer {
  const { sight, trash } = tools;
  const last = undo.last(sessionId, turn());
  if (!last) {
    throw new ToolRefusal(
      "You changed no Pages before this message, as far as it can be taken back: everything older than 30 days stays.",
    );
  }
  const mayChange = new Map(
    [...sight.changeable(), ...sight.deleted(trash.list()).flatMap(({ pages }) => pages)].map(
      (page) => [page.id, page],
    ),
  );
  const own = last.pageIds.filter((id) => mayChange.has(id));
  const locked = own.map((id) => mayChange.get(id)!).find((page) => page.locked);
  if (locked) {
    throw new ToolRefusal(
      `Nothing was changed. The person locked one of these Pages, so only they can undo that turn, in this chat: ${asContent(linkToPage(locked))}`,
    );
  }
  if (own.length === 0) {
    throw new ToolRefusal("This chat may no longer change the Pages it changed last.");
  }
  const undone = undo.take(
    { sessionId, turn: last.turn, pageIds: own, again: false },
    { by: { kind: "session", sessionId }, client: null },
  );
  const lines = undone.map(({ id, title, left }) => {
    const isGone = trash.entryOf(id) !== undefined;
    const how = isGone ? "in the Trash" : "as it was before";
    const but =
      left.length > 0
        ? `, but for what was changed since: ${left.map(leftInWords).join(", ")}`
        : "";
    return `- ${linkTo({ kind: "page", id }, pageTitle({ title }))}: ${how}${but}`;
  });
  return {
    text: `Undone, what you changed the last time before this message. The person can redo it in the chat. Read a Page again before you change it.\n${asContent(lines.join("\n"))}`,
    pages: undone.map(({ id, title }) => ({ id, title: pageTitle({ title }) })),
  };
}
