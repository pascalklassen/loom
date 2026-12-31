// The list of blocks that "/" and "+" open under the caret (block-editing.ts), and the
// two after it that a View of a Database starts from (view-choices.ts).

import { pageTitle, type Project, type Page } from "@loom/contract";
import { layoutName } from "@loom/databases";
import { t } from "@loom/language";
import { Withheld } from "@loom/ui/components/withheld";
import { useQuery } from "@tanstack/react-query";
import { useEditorState, type Editor } from "@tiptap/react";
import { Plus } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { databaseQuery } from "../databases/database-query.ts";
import { LayoutSign } from "../databases/layout-signs.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import {
  addingIn,
  addListId,
  addOptionId,
  blockChoices,
  closeList,
  pick,
  pointAt,
  type AddChoice,
} from "./block-editing.ts";
import { nameOfKind } from "./block-kinds.ts";
import { Aside, CaretList, FootList, type CaretOption, type ListToPick } from "./caret-list.tsx";
import { PageIcon } from "./page-icon.tsx";
import { usePages } from "./pages-query.ts";
import { viewChoices, type DatabasesAround } from "./view-choices.ts";

export function AddList({
  editor,
  frame,
  pageId,
  around,
  atFoot,
}: {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
  /** The Page that is written in. */
  pageId: string;
  around: DatabasesAround;
  /** What a View starts from stands over a phone's bar, where "+" leads to it too. */
  atFoot: boolean;
}) {
  const adding = useEditorState({ editor, selector: (now) => addingIn(now.editor.state) });
  const step = adding?.step ?? null;
  const pages = usePages() ?? [];
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const projects = useProjects() ?? [];
  const of = step?.is === "views" ? step.of : null;
  // The one who picked the Database asks for it.
  const setup = useQuery({ ...databaseQuery(of ?? ""), enabled: false }).data?.setup;
  if (!adding) return null;
  const { words } = adding;
  const choices = step
    ? viewChoices({ pages, workspaces, setup }, { pageId, step, words })
    : blockChoices(words);
  const here = pages.find(({ id }) => id === pageId)?.projectId;
  const list: ListToPick = {
    at: Math.min(adding.at, (choices?.length ?? 1) - 1),
    id: addListId,
    label:
      step === null
        ? t("pages.add.block")
        : step.is === "views"
          ? t("pages.add.startFromView", { title: titleIn(pages, step.of) })
          : t(step.is === "blocks" ? "pages.add.pickBlock" : "pages.add.pickDatabase"),
    options: (choices ?? []).map((choice) => optionOf(choice, { projects, here })),
    onPoint: (at) => pointAt(editor.view, at),
    onPick: (at) => pick(editor.view, choices![at]!, around),
  };
  const nothing = (
    <p
      role="status"
      aria-busy={choices === null || undefined}
      className="px-2 py-1 text-muted-foreground"
    >
      {t(
        choices === null
          ? "pages.add.loadingViews"
          : step?.is === "blocks" && words.trim() === ""
            ? "pages.add.noBlocks"
            : "pages.add.nothing",
      )}
    </p>
  );
  const note = choices?.length ? null : nothing;
  return step && atFoot ? (
    <FootList {...list} onClose={() => closeList(editor.view)}>
      {note}
    </FootList>
  ) : (
    <CaretList {...list} editor={editor} frame={frame} from={adding.from}>
      {note}
    </CaretList>
  );
}

const titleIn = (pages: readonly Page[], id: string): string => {
  const page = pages.find((each) => each.id === id);
  return page ? pageTitle(page) : t("pages.aDatabase");
};

function optionOf(
  choice: AddChoice,
  { projects, here }: { projects: readonly Project[]; here: string | null | undefined },
): CaretOption {
  const id = addOptionId(choice);
  const named = (sign: ReactNode, name: string, aside?: string): CaretOption => ({
    id,
    content: (
      <>
        {sign}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {aside && <Aside>{aside}</Aside>}
      </>
    ),
  });
  switch (choice.kind) {
    case "block":
      return named(<choice.block.sign aria-hidden />, nameOfKind(choice.block));
    case "database": {
      const { page } = choice;
      const project = projects.find((each) => each.id === page.projectId);
      return named(
        <PageIcon icon={page.icon} database />,
        pageTitle(page),
        // Of another Project it says which.
        project && project.id !== here ? project.name : undefined,
      );
    }
    case "custom-block":
      return named(<PageIcon icon={choice.page.icon} block />, pageTitle(choice.page));
    case "view": {
      const { name, layout } = choice.view;
      const what = layoutName(layout);
      return named(<LayoutSign layout={layout} />, name, name === what ? undefined : what);
    }
    case "new-database": {
      const { title, withheld } = choice;
      const name = title ? t("pages.add.newDatabase", { title }) : t("shell.newDatabase");
      const isNew = { separated: true, disabled: withheld !== null };
      if (withheld === null)
        return { ...named(<Plus aria-hidden />, name, t("pages.add.inThisPage")), ...isNew };
      return {
        id,
        ...isNew,
        content: (
          <>
            <Plus aria-hidden />
            <Withheld why={withheld}>{name}</Withheld>
          </>
        ),
      };
    }
  }
}
