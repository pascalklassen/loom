// The list of Pages that "@" opens under the caret (link-editing.ts): those with the
// typed words in their name, and last a new one inside this Page.

import { pageTitle } from "@loom/contract";
import { Withheld } from "@loom/ui/components/withheld";
import { useQuery } from "@tanstack/react-query";
import { useEditorState, type Editor } from "@tiptap/react";
import { Plus } from "lucide-react";
import type { RefObject } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { CaretList, FootList, type ListToPick } from "./caret-list.tsx";
import { linkChoices, type PagesAround } from "./linked-pages.ts";
import {
  leaveLinkList,
  linkingIn,
  linkListId,
  linkOptionId,
  pickLink,
  pointAtLink,
} from "./link-editing.ts";
import { PageIcon } from "./page-icon.tsx";
import { usePages } from "./pages-query.ts";

export function LinkList({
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
  around: PagesAround;
  /** It stands over a phone's bar. */
  atFoot: boolean;
}) {
  const linking = useEditorState({ editor, selector: (now) => linkingIn(now.editor.state) });
  const pages = usePages() ?? [];
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const projects = useProjects() ?? [];
  if (!linking) return null;
  const choices = linkChoices({ pages, workspaces }, pageId, linking.words);
  const here = pages.find(({ id }) => id === pageId)?.projectId;
  const list: ListToPick = {
    at: Math.min(linking.at, choices.length - 1),
    id: linkListId,
    label: "Link a Page",
    options: choices.map((choice) => {
      const id = linkOptionId(choice);
      if (choice.kind === "page") {
        const { page } = choice;
        const project = projects.find((each) => each.id === page.projectId);
        return {
          id,
          content: (
            <>
              <PageIcon icon={page.icon} />
              <span className="min-w-0 flex-1 truncate">{pageTitle(page)}</span>
              {/* Of another Project it says which. */}
              {project && project.id !== here && <Aside>{project.name}</Aside>}
            </>
          ),
        };
      }
      const { title, withheld } = choice;
      const name = title ? `New Page “${title}”` : "New Page";
      return {
        id,
        separated: true,
        disabled: withheld !== null,
        content: (
          <>
            <Plus aria-hidden />
            {withheld ? (
              <Withheld why={withheld}>{name}</Withheld>
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <Aside>in this Page</Aside>
              </>
            )}
          </>
        ),
      };
    }),
    onPoint: (at) => pointAtLink(editor.view, at),
    onPick: (at) => pickLink(editor.view, choices[at]!, around),
  };
  return atFoot ? (
    <FootList {...list} onClose={() => leaveLinkList(editor.view)} />
  ) : (
    <CaretList {...list} editor={editor} frame={frame} from={linking.from} />
  );
}

function Aside({ children }: { children: string }) {
  return (
    <span className="max-w-28 shrink-0 truncate text-2xs text-muted-foreground">{children}</span>
  );
}
