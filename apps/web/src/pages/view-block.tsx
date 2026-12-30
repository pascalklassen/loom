// A View of a Database in a Page's text (database-block.tsx). Its rows are the Database's,
// and all else is this block's own. Under its name it is the View that a Database's own page
// draws.

import { pageTitle, type Page, type ViewPatch } from "@loom/contract";
import { viewInALine, withColumn } from "@loom/databases";
import { t } from "@loom/language";
import { viewIn, type ViewAttrs } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import { use, useState } from "react";
import { useDatabase, useToday } from "../databases/database-query.ts";
import { OnlyToRead } from "../databases/only-to-read.ts";
import type { ViewChange } from "../databases/view-changes.ts";
import { ViewFrame } from "../databases/view-frame.tsx";
import { useAfter } from "../use-after.ts";
import {
  changeBlock,
  DatabaseBlock,
  DatabaseName,
  Said,
  useBlockPlace,
  useWhyNoRows,
} from "./database-block.tsx";
import { usePages } from "./pages-query.ts";
import { TextOf } from "./text-of.ts";

export function ViewBlockView(block: ReactNodeViewProps) {
  const { editor, node, getPos } = block;
  const view = viewIn(node)!;
  return (
    <DatabaseBlock
      block={block}
      what="view"
      inWords={(database) => <InWords database={database} view={view} />}
    >
      {(database) => <Shown editor={editor} getPos={getPos} database={database} view={view} />}
    </DatabaseBlock>
  );
}

/** What it is called and how it is set up, without its rows. */
function InWords({ database, view }: { database: Page; view: ViewAttrs }) {
  const setup = useDatabase(database.id)?.setup;
  return (
    <div className="flex flex-col items-start gap-0.5">
      <DatabaseName database={database} />
      {setup && <Said>{viewInALine(setup, view)}</Said>}
    </div>
  );
}

function Shown({
  editor,
  getPos,
  database: page,
  view: { database: _id, ...settings },
}: Pick<ReactNodeViewProps, "editor" | "getPos"> & { database: Page; view: ViewAttrs }) {
  const database = useDatabase(page.id);
  const today = useToday();
  const slow = useAfter(true, 200);
  const pageId = use(TextOf)!;
  const here = usePages()?.find(({ id }) => id === pageId);
  const mayAdd = useWhyNoRows(page) === null;
  const { editable, items } = useBlockPlace({ editor, getPos });
  const nth = useEditorState({
    editor,
    selector: ({ editor: { state } }) => {
      const at = getPos();
      return at === undefined ? 0 : viewsBefore(state.doc, at, page.id);
    },
  });
  /** What is folded or picked where nothing is kept, for as long as it shows. */
  const [asRead, setAsRead] = useState<ViewPatch>({});
  if (!database || !today || !here) {
    return (
      <div aria-busy className="flex flex-col gap-1">
        <DatabaseName database={page} />
        <div className="h-16">{slow && <Said>{t("pages.inText.loadingRows")}</Said>}</div>
      </div>
    );
  }

  /** A setting each, so that what somebody else sets meanwhile stays. */
  const change = (to: ViewChange) =>
    changeBlock({ editor, getPos }, (tr, { from }) => {
      const patch = patchOf(viewIn(tr.doc.nodeAt(from)!)!, to);
      for (const [name, value] of Object.entries(patch)) tr.setNodeAttribute(from, name, value);
    });
  const view = {
    ...settings,
    ...(editable ? {} : asRead),
    // Which one of those of this Database it is: this window remembers by it what shows.
    id: `${pageId} ${page.id} ${nth}${editable ? "" : " read"}`,
    // By it a screen reader tells those of one Database apart.
    name: pageTitle(page) + (nth > 0 ? ` ${nth + 1}` : ""),
    position: 0,
  };
  return (
    <OnlyToRead value={!editable}>
      <ViewFrame
        page={page}
        database={database}
        view={view}
        change={editable ? change : (to) => setAsRead((now) => ({ ...now, ...patchOf(view, to) }))}
        today={today}
        mayAdd={mayAdd && editable}
        inPage={{
          page: here,
          name: (
            <div className="flex min-w-0 flex-col items-start">
              <DatabaseName database={page} />
              {!editable && <Said>{viewInALine(database.setup, view)}</Said>}
            </div>
          ),
          items,
        }}
      />
    </OnlyToRead>
  );
}

/** The settings a change gives: of a View's columns, which change one at a time, those that are others then. */
function patchOf(
  now: Pick<ViewAttrs, "shown" | "widths" | "totals">,
  { column, ...patch }: ViewChange,
): ViewPatch {
  if (!column) return patch;
  const { shown, widths, totals } = withColumn(now, column);
  return {
    ...patch,
    ...(shown === now.shown ? {} : { shown }),
    ...(widths === now.widths ? {} : { widths }),
    ...(totals === now.totals ? {} : { totals }),
  };
}

/** How many Views of this Database stand above this one. */
function viewsBefore(doc: Node, at: number, database: string): number {
  let count = 0;
  doc.nodesBetween(0, at, (node, pos) => {
    if (pos < at && viewIn(node)?.database === database) count += 1;
    return !node.isTextblock;
  });
  return count;
}
