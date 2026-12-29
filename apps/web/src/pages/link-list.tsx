// The list that "@" opens under the caret (link-editing.ts): the Pages with the typed
// words in their name, a few Workspaces, chats and files with them, and last a new Page
// inside this one.

import { allProjects, nameOfFile, pageTitle, workspaceStateFacts, type Page } from "@loom/contract";
import { Withheld } from "@loom/ui/components/withheld";
import { useEditorState, type Editor } from "@tiptap/react";
import { Plus } from "lucide-react";
import type { RefObject } from "react";
import { FolderPath } from "../files/folder-path.tsx";
import { checkoutOf, useFileTree } from "../files/files-query.ts";
import { workspaceStateLabel } from "../workspaces/workspace-summary.ts";
import { CaretList, FootList, type ListToPick } from "./caret-list.tsx";
import { checkoutOfPage, useLinkable } from "./linked.ts";
import { linkChoices, type LinkChoice, type PagesAround } from "./linked-pages.ts";
import {
  leaveLinkList,
  linkingIn,
  linkListId,
  linkOptionId,
  pickLink,
  pointAtLink,
} from "./link-editing.ts";
import { LinkSign } from "./page-link-view.tsx";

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
  const linkable = useLinkable();
  const place = linking && checkoutOfPage(pageId, linkable);
  const files = useFileTree(place && checkoutOf(place)).data;
  if (!linking) return null;
  const choices = linkChoices(linkable, files?.paths, pageId, linking.words);
  const here = linkable.pages?.find(({ id }) => id === pageId)?.projectId;
  /** Of another Project it says which, or that it is across all of them. */
  const projectOf = ({ projectId }: InProject) => {
    if (projectId === null) return allProjects;
    if (projectId === here) return undefined;
    return linkable.projects?.find(({ id }) => id === projectId)?.name;
  };
  const list: ListToPick = {
    at: Math.min(linking.at, choices.length - 1),
    id: linkListId,
    label: "Link to",
    options: choices.map((choice) => {
      const id = linkOptionId(choice);
      if (choice.kind !== "new") return { id, content: <Existing {...choice} in={projectOf} /> };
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

type InProject = { projectId: string | null };

/** What is there already: its sign, its name, and at the end what tells it from others. */
function Existing({
  in: projectOf,
  ...choice
}: Exclude<LinkChoice, { kind: "new" }> & {
  in: (thing: InProject) => string | undefined;
}) {
  const row = (name: string, aside: string | undefined, sign?: Pick<Page, "icon" | "database">) => (
    <>
      <LinkSign kind={choice.kind} {...sign} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {aside && <Aside>{aside}</Aside>}
    </>
  );
  switch (choice.kind) {
    case "page":
      return row(pageTitle(choice.page), projectOf(choice.page), choice.page);
    case "workspace": {
      const { workspace } = choice;
      const { ended } = workspaceStateFacts[workspace.state];
      const project = projectOf(workspace);
      const state = ended ? workspaceStateLabel(workspace) : undefined;
      if (!project || !state) return row(workspace.title, project ?? state);
      return (
        <>
          <LinkSign kind="workspace" />
          <span className="min-w-0 flex-1 truncate">{workspace.title}</span>
          {/* How it ended stays whole beside a long Project's name. */}
          <span className="flex max-w-32 shrink-0 text-2xs whitespace-pre text-muted-foreground">
            <span className="truncate">{project}</span>
            <span className="shrink-0"> · {state}</span>
          </span>
        </>
      );
    }
    case "chat":
      return row(choice.chat.title, projectOf(choice.chat));
    case "file": {
      const { path } = choice;
      return (
        <>
          <LinkSign kind="file" />
          <span className="min-w-0 shrink truncate">{nameOfFile(path)}</span>
          <FolderPath
            path={path.slice(0, Math.max(path.lastIndexOf("/"), 0))}
            className="ml-auto max-w-28 min-w-0 text-2xs"
          />
        </>
      );
    }
  }
}

function Aside({ children }: { children: string }) {
  return (
    <span className="max-w-28 shrink-0 truncate text-2xs text-muted-foreground">{children}</span>
  );
}
