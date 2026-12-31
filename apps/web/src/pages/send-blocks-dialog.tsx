// "Move to…" for blocks: every Page they can go to the end of, with a search. Without one
// it has the Pages changed last, this Project's first; a row of a Database shows once it
// is searched for, or Tasks would be all there is.

import type { Page } from "@loom/contract";
import { t } from "@loom/language";
import { CommandDialog } from "@loom/ui/components/command";
import { useEditorState, type Editor } from "@tiptap/react";
import { use, useState } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { thingOf } from "../shell/things.tsx";
import { step, useKnown, type Known } from "../shell/trail.ts";
import { grip, grippedIn } from "./block-editing.ts";
import { pagesToLink } from "./linked-pages.ts";
import { withoutRows } from "./pages-query.ts";
import { PlaceList, type ListedPlace } from "./place-list.tsx";
import { SendingBlocksContext } from "./sending-blocks.ts";

/** More are found by typing on. */
const most = 50;

export function SendBlocksDialog({ editor, pageId }: { editor: Editor; pageId: string }) {
  const { view } = editor;
  const isOpen = useEditorState({
    editor,
    selector: (now) => grippedIn(now.editor.state)?.by === "where",
  });
  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={() => grip(view, null)}
      title={t("pages.sent.where")}
      description={t("pages.sent.help")}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        view.focus();
      }}
    >
      <Places editor={editor} pageId={pageId} />
    </CommandDialog>
  );
}

function Places({ editor, pageId }: { editor: Editor; pageId: string }) {
  const sending = use(SendingBlocksContext)!;
  const [search, setSearch] = useState("");
  const known: Known = { ...useKnown(), projects: useProjects() ?? [] };
  return (
    <PlaceList
      prompt={t("pages.sent.where")}
      label={t("pages.sent.search")}
      nothing={t("pages.sent.none")}
      places={placesFor(known, pageId, search)}
      search={search}
      onSearch={setSearch}
      onPick={({ page }) => sending.toPage(editor.view, page)}
    />
  );
}

/** Not the Page they are in, nor what has no text, is locked or is closed. */
function placesFor(known: Known, pageId: string, search: string): (ListedPlace & { page: Page })[] {
  const { pages } = known;
  const here = pages.find(({ id }) => id === pageId);
  const takesText = (search.trim() === "" ? withoutRows(pages) : pages).filter(
    ({ database, locked }) => !database && !locked,
  );
  return pagesToLink(takesText, search, {
    projectId: here?.projectId,
    except: pageId,
    template: here?.template,
    most,
  }).flatMap((page) => {
    const key = step.page(page.id);
    const thing = thingOf(key, known);
    return thing && !thing.closed
      ? [{ key, page, title: thing.title, icon: thing.icon, aside: thing.within.join(" › ") }]
      : [];
  });
}
