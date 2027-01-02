// The Views of a Database in a Page's text (database-block.tsx), one at a time under their
// tabs. The rows are the Database's, and all else is this block's own. It is the View that a
// Database's own page draws, and says nothing of whose rows these are but on the way there:
// a heading over it is the Page's to have.

import { maxViewName, maxViewsInBlock, pageTitle, type Page, type ViewPatch } from "@loom/contract";
import {
  freeViewName,
  layoutName,
  layoutSet,
  newView,
  shownAtFirst,
  viewInALine,
  viewsOf,
} from "@loom/databases";
import { t } from "@loom/language";
import {
  blockOfViews,
  setViewBlock,
  viewIn,
  viewsOfBlock,
  type ViewAttrs,
  type ViewInBlock,
} from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { Link, useRouter } from "@tanstack/react-router";
import type { Node } from "@tiptap/pm/model";
import { useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import { Maximize2 } from "lucide-react";
import { use, useDeferredValue, useState } from "react";
import { useDatabase, useToday, type OpenDatabase } from "../databases/database-query.ts";
import { OnlyToRead, SetupStays } from "../databases/only-to-read.ts";
import { OnPaper, useShownRows } from "../databases/shown-rows.ts";
import { inFrontOf } from "../databases/use-drag-order.tsx";
import { patchOf, type ViewChange } from "../databases/view-changes.ts";
import { ViewFrame, type InPage } from "../databases/view-frame.tsx";
import { useViewTabs } from "../databases/view-pills.tsx";
import { pageLink } from "../shell/links.ts";
import { useAfter } from "../use-after.ts";
import {
  changeBlock,
  DatabaseBlock,
  DatabaseName,
  Said,
  useBlockPlace,
  useWhyNoRows,
} from "./database-block.tsx";
import { isShutAway } from "./folds.ts";
import { EachTab } from "./may-draw.tsx";
import { usePages } from "./pages-query.ts";
import { TextOf } from "./text-of.ts";

/** What stands beside the rows of any of these, by which page.css makes the gap of columns. */
function rowsBesideIn(views: readonly ViewInBlock[]): "list" | "rows" | undefined {
  if (views.some(({ layout }) => layout === "list")) return "list";
  return views.some(({ layout }) => layout === "table" || layout === "feed") ? "rows" : undefined;
}

export function ViewBlockView(block: ReactNodeViewProps) {
  const { editor, node, getPos } = block;
  const views = viewIn(node)!;
  const drawn = useDrawn(block);
  return (
    <DatabaseBlock
      block={block}
      what="view"
      // Of any of its tabs, so that the columns stay as they are when it turns to another.
      rowsBeside={rowsBesideIn(viewsOfBlock(views))}
      inWords={(database) => <InWords database={database} block={views} />}
    >
      {(database) =>
        drawn && <Shown editor={editor} getPos={getPos} database={database} block={views} />
      }
    </DatabaseBlock>
  );
}

/**
 * False at first for a View in a section that is shut. All that shows is on the screen before
 * it is drawn, which it is all the same: Find looks in it, and the section opens at once.
 */
function useDrawn({ editor, getPos }: InText): boolean {
  const later = useDeferredValue(true, false);
  const shows = useEditorState({
    editor,
    selector: ({ editor: { state } }) => {
      const at = getPos();
      return at === undefined || !isShutAway(state, at);
    },
  });
  return shows || later;
}

/** What a View is called on its tab. */
const nameOnTab = ({ name, layout }: ViewInBlock): string => name ?? layoutName(layout);

/** What it is called and how it is set up, without its rows. */
function InWords({ database, block }: { database: Page; block: ViewAttrs }) {
  const setup = useDatabase(database.id)?.setup;
  const views = viewsOfBlock(block);
  return (
    <div className="flex flex-col items-start gap-0.5">
      <DatabaseName database={database} />
      {setup &&
        views.map((view, index) => (
          <Said key={index}>
            {views.length === 1
              ? viewInALine(setup, view)
              : t("pages.inText.viewNamed", {
                  name: nameOnTab(view),
                  view: viewInALine(setup, view),
                })}
          </Said>
        ))}
    </div>
  );
}

/** What a name is cut to that may get a number behind it. */
const longestTaken = maxViewName - 4;

type InText = Pick<ReactNodeViewProps, "editor" | "getPos">;

function Shown({
  editor,
  getPos,
  database: page,
  block,
}: InText & { database: Page; block: ViewAttrs }) {
  const database = useDatabase(page.id);
  const today = useToday();
  const slow = useAfter(true, 200);
  const pageId = use(TextOf)!;
  const here = usePages()?.find(({ id }) => id === pageId);
  const { editable, usable, items } = useBlockPlace({ editor, getPos });
  const nth = useEditorState({
    editor,
    selector: ({ editor: { state } }) => {
      const at = getPos();
      return at === undefined ? 0 : blocksBefore(state.doc, at, page.id);
    },
  });
  if (!database || !today || !here) {
    return (
      <div aria-busy className="min-h-24">
        {slow && <Said>{t("pages.inText.loadingRows")}</Said>}
      </div>
    );
  }
  return (
    <OnlyToRead value={!usable}>
      <SetupStays value={!editable}>
        <EachTab names={viewsOfBlock(block).map(nameOnTab)}>
          {(tab) => (
            <Views
              editor={editor}
              getPos={getPos}
              page={page}
              database={database}
              block={block}
              today={today}
              editable={editable}
              usable={usable}
              here={here}
              items={items}
              nth={nth}
              only={tab}
            />
          )}
        </EachTab>
      </SetupStays>
    </OnlyToRead>
  );
}

/** Each of its Views goes by its place among them, the first one being "0". */
function Views({
  editor,
  getPos,
  page,
  database,
  block,
  today,
  editable,
  usable,
  here,
  items,
  nth,
  only,
}: InText & {
  /** The Database's. */
  page: Page;
  database: OpenDatabase;
  block: ViewAttrs;
  today: string;
  /** Whether it can be set up. */
  editable: boolean;
  /** Whether its rows can be changed. */
  usable: boolean;
  /** The Page it stands in. */
  here: Page;
  items: InPage["items"];
  /** How many blocks of this Database stand above it. */
  nth: number;
  /** The one of its Views to show, where that isn't the one the person turned to. */
  only: number | null;
}) {
  const { setup } = database;
  const mayAdd = useWhyNoRows(page) === null;
  // Which one of those of this Database it is: this window remembers by it what shows.
  const id = `${here.id} ${page.id} ${nth}${usable ? "" : " read"}`;
  const turnTo = useShownRows((state) => state.turnTo);
  // On paper is what shows on the screen.
  const onPaper = use(OnPaper);
  const turnedTo = useShownRows((state) => state.tab[onPaper ? id.replace(/ read$/, "") : id]) ?? 0;
  /** What is folded or picked in each where nothing is kept, for as long as it shows. */
  const [asRead, setAsRead] = useState<Readonly<Record<number, ViewPatch>>>({});
  const views = viewsOfBlock(block);
  // The one that showed may be gone since.
  const at = only ?? (turnedTo < views.length ? turnedTo : 0);
  const settings = views[at]!;
  const title = pageTitle(page);
  const wayTo = useWayTo(page);

  /** Another list of its Views, from what the text has now: someone else may have set one up meanwhile. */
  const setViews = (next: (now: ViewInBlock[]) => ViewInBlock[]) =>
    changeBlock({ editor, getPos }, (tr, { from }) => {
      const [first, ...others] = next(viewsOfBlock(viewIn(tr.doc.nodeAt(from)!)!));
      if (first) setViewBlock(tr, from, blockOfViews([first, ...others], nameOnTab));
    });
  const change = (to: ViewChange) =>
    setViews((now) =>
      now.map((each, index) => (index === at ? { ...each, ...patchOf(each, to) } : each)),
    );
  /** One more after the others; its place, or null where there is no more room. */
  const add = (asked: Parameters<typeof newView>[0]): string | null => {
    if (views.length >= maxViewsInBlock) return null;
    const name = freeViewName(asked.name.slice(0, longestTaken), {
      views: views.map((each) => ({ name: nameOnTab(each) })),
    });
    const { id: _id, position: _at, ...view } = newView({ ...asked, name }, 0, "");
    setViews((now) => [...now, view]);
    return String(views.length);
  };

  const tabs = useViewTabs({
    views: views.map((each, index) => ({ id: String(index), name: nameOnTab(each) })),
    shown: String(at),
    show: (tab) => turnTo(id, Number(tab)),
    label: t("pages.inText.viewsOf", { title }),
    add: async (layout) =>
      add({ name: layoutName(layout), shown: shownAtFirst(setup), ...layoutSet(setup, layout) }),
    copies: {
      label: t("pages.inText.copyFrom", { title }),
      views: viewsOf(setup),
      add: async ({ id: _id, position: _at, ...from }) => add(from),
    },
    rename: (tab, name) =>
      setViews((now) =>
        now.map((each, index) => (index === Number(tab) ? { ...each, name } : each)),
      ),
    place: (tab, before) => {
      const order = inFrontOf(
        views.map((_, index) => String(index)),
        tab,
        before,
      );
      // First, so that the one that shows is known by its new place once the text has it.
      turnTo(id, order.indexOf(String(at)));
      setViews((now) => order.flatMap((each) => now[Number(each)] ?? []));
    },
    remove: (tab) => {
      turnTo(id, Math.max(0, at - 1));
      setViews((now) => now.filter((_, index) => index !== Number(tab)));
    },
    keepsOne: null,
  });

  const view = {
    ...settings,
    ...(editable ? {} : asRead[at]),
    id: at === 0 ? id : `${id} ${at}`,
    // By it a screen reader tells the blocks of one Database apart.
    name: title + (nth > 0 ? ` ${nth + 1}` : "") + (only ? `: ${nameOnTab(settings)}` : ""),
    position: 0,
  };
  return (
    <ViewFrame
      page={page}
      database={database}
      view={view}
      change={
        editable
          ? change
          : (to) => setAsRead((now) => ({ ...now, [at]: { ...now[at], ...patchOf(view, to) } }))
      }
      today={today}
      mayAdd={mayAdd && usable}
      {...(!only && { tabs })}
      inPage={{
        page: here,
        open: wayTo,
        said: !editable && <Said>{viewInALine(setup, view)}</Said>,
        items: [
          {
            label: t(
              block.hidesControls ? "pages.inText.showControls" : "pages.inText.hideControls",
            ),
            separated: true,
            run: () =>
              changeBlock({ editor, getPos }, (tr, { from }) =>
                setViewBlock(tr, from, { hidesControls: !block.hidesControls }),
              ),
          },
          ...items,
        ],
        hidesControls: block.hidesControls,
      }}
    />
  );
}

/** The way to the Database, which names it: a button, and a line of a menu. */
function useWayTo(page: Page): InPage["open"] {
  const router = useRouter();
  const to = pageLink(page);
  const label = t("pages.inText.openDatabase", { title: pageTitle(page) });
  return {
    button: (
      <Button asChild variant="ghost" size="icon-sm">
        <Link {...to} draggable={false} aria-label={label} title={label}>
          <Maximize2 />
        </Link>
      </Button>
    ),
    item: { label, run: () => void router.navigate(to) },
  };
}

/** How many blocks with Views of this Database stand above this one. */
function blocksBefore(doc: Node, at: number, database: string): number {
  let count = 0;
  doc.nodesBetween(0, at, (node, pos) => {
    if (pos < at && viewIn(node)?.database === database) count += 1;
    return !node.isTextblock;
  });
  return count;
}
