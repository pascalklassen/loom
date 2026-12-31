// The list of blocks that "/" and "+" open under the caret (block-editing.ts), and the
// two after it that a View of a Database starts from (view-choices.ts).

import { pageTitle, type Project, type Page } from "@loom/contract";
import { layoutName } from "@loom/databases";
import { t } from "@loom/language";
import { siteOf } from "@loom/pages";
import { Withheld } from "@loom/ui/components/withheld";
import { useQuery } from "@tanstack/react-query";
import { useEditorState, type Editor } from "@tiptap/react";
import { Globe, Plus } from "lucide-react";
import { use, type ReactNode, type RefObject } from "react";
import { AskButton } from "../blocks/custom-block.tsx";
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
  type AroundBlocks,
} from "./block-editing.ts";
import { nameOfKind } from "./block-kinds.ts";
import { Aside, CaretList, FootList, type CaretOption, type ListToPick } from "./caret-list.tsx";
import { AskClaude } from "./page-chat.ts";
import { PageIcon } from "./page-icon.tsx";
import { usePages } from "./pages-query.ts";
import { viewChoices, websiteTyped } from "./view-choices.ts";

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
  around: AroundBlocks;
  /** What a View starts from stands over a phone's bar, where "+" leads to it too. */
  atFoot: boolean;
}) {
  const ask = use(AskClaude);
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
          : t(asks[step.is]),
    options: (choices ?? []).map((choice) =>
      optionOf(choice, { projects, here, noPage: around.pages.whyNoPage() }),
    ),
    onPoint: (at) => pointAt(editor.view, at),
    onPick: (at) => pick(editor.view, choices![at]!, around),
  };
  const website = step?.is === "website" ? websiteTyped(words) : null;
  const noBlocks =
    step?.is === "blocks" && !pages.some(({ block, projectId }) => block && projectId === here);
  const nothing = noBlocks ? (
    <div className="flex flex-col items-start gap-2 px-2 py-1">
      <p role="status" className="text-muted-foreground">
        {t("pages.add.noBlocks")}
      </p>
      {ask && (
        <AskButton
          ask={() => {
            closeList(editor.view);
            ask();
          }}
        />
      )}
    </div>
  ) : (
    <p
      role="status"
      aria-busy={choices === null || undefined}
      className="px-2 py-1 text-muted-foreground"
    >
      {choices === null
        ? t("pages.add.loadingViews")
        : website?.address === null
          ? t(`pages.embed.${website.why}`)
          : t("pages.add.nothing")}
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

const asks = {
  databases: "pages.add.pickDatabase",
  blocks: "pages.add.pickBlock",
  website: "pages.embed.ask",
} as const;

const titleIn = (pages: readonly Page[], id: string): string => {
  const page = pages.find((each) => each.id === id);
  return page ? pageTitle(page) : t("pages.aDatabase");
};

function optionOf(
  choice: AddChoice,
  {
    projects,
    here,
    noPage,
  }: {
    projects: readonly Project[];
    here: string | null | undefined;
    /** Why no Page can be made here now, or null. */
    noPage: string | null;
  },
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
  const withheld = (sign: ReactNode, name: string, why: string): CaretOption => ({
    id,
    content: (
      <>
        {sign}
        <Withheld why={why}>{name}</Withheld>
      </>
    ),
  });
  switch (choice.kind) {
    case "block": {
      const { block } = choice;
      const sign = <block.sign aria-hidden />;
      return "makes" in block && noPage !== null
        ? { ...withheld(sign, nameOfKind(block), noPage), disabled: true }
        : named(sign, nameOfKind(block));
    }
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
    case "website":
      return named(<Globe aria-hidden />, t("pages.embed.show", { site: siteOf(choice.address) }));
    case "view": {
      const { name, layout } = choice.view;
      const what = layoutName(layout);
      return named(<LayoutSign layout={layout} />, name, name === what ? undefined : what);
    }
    case "new-database": {
      const { title, withheld: why } = choice;
      const name = title ? t("pages.add.newDatabase", { title }) : t("shell.newDatabase");
      const isNew = { separated: true, disabled: why !== null };
      if (why === null)
        return { ...named(<Plus aria-hidden />, name, t("pages.add.inThisPage")), ...isNew };
      return { ...withheld(<Plus aria-hidden />, name, why), ...isNew };
    }
  }
}
